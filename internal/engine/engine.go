// Package engine is the one path a sync run takes, shared by the command line
// and the tests so they cannot drift apart.
package engine

import (
	"context"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/accounting"
	"github.com/rclone/rclone/fs/hash"
	"github.com/rclone/rclone/fs/rc"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/filter"
	"github.com/junkerderprovinz/arrowloop/internal/pathid"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// Options is everything a run needs beyond the two ends and the record.
type Options struct {
	Compare plan.Options
	Exclude *filter.Set

	// EmptyDirs asks the job to carry directories that hold no files, at the
	// cost of a second listing pass and record.
	EmptyDirs bool

	// Metadata asks for permissions, ownership and extended attributes to be
	// carried along with the bytes, where both sides can do it.
	Metadata bool

	// Links keeps symlinks as symlinks on local and SFTP sides. rclone lists
	// each one as a small file named after the link plus ".rclonelink" that
	// holds the target, so the engine compares and copies it like any file.
	// It reaches the backends through the context, so a side has to be
	// opened under Configure for it to apply.
	Links bool

	// ForceFoldCase overrides what the two sides show about case sensitivity,
	// for tests.
	ForceFoldCase *bool

	// ForceEmptyDirs overrides the capability check, for tests.
	ForceEmptyDirs *bool
}

// StartAccounting turns on rclone's bandwidth limiting, once per process.
// rclone's binary does this from its flag parser; without it there is no token
// bucket and a limit is silently ignored. The limit is process-wide because
// the token bucket is.
//
// bwLimit takes rclone's syntax, such as "1M" or a timetable like
// "08:00,512k 19:00,off". An empty string leaves it unlimited.
func StartAccounting(ctx context.Context, bwLimit string) error {
	ci := fs.GetConfig(ctx)
	if bwLimit != "" {
		if err := ci.BwLimit.Set(bwLimit); err != nil {
			return fmt.Errorf("bandwidth limit %q: %w", bwLimit, err)
		}
	}
	accounting.Start(ctx)
	bwState.Lock()
	// accounting.Start only starts the timetable ticker when the timetable has
	// more than one entry at startup, so ApplyBwLimit may have to start it.
	bwState.ticking = len(ci.BwLimit) > 1
	bwState.started = true
	bwState.Unlock()
	return nil
}

// bwState remembers what StartAccounting did. accounting.Start is not safe to
// call twice, as each call starts another ticker goroutine.
var bwState struct {
	sync.Mutex
	started bool
	ticking bool
}

// ValidateBwLimit reports whether rclone would accept a limit, without applying
// it, so a bad limit is refused when saved rather than at the next start.
func ValidateBwLimit(bwLimit string) error {
	if bwLimit == "" {
		return nil
	}
	var t fs.BwTimetable
	if err := t.Set(bwLimit); err != nil {
		return fmt.Errorf("bandwidth limit %q: %w", bwLimit, err)
	}
	return nil
}

// ApplyBwLimit changes the limit on a running process. A plain limit, or the
// current slot of a timetable, applies from the next transferred block; later
// slots are followed by the ticker, which is started here if the process
// booted without a timetable.
func ApplyBwLimit(ctx context.Context, bwLimit string) error {
	if err := ValidateBwLimit(bwLimit); err != nil {
		return err
	}
	ci := fs.GetConfig(ctx)
	var t fs.BwTimetable
	if bwLimit != "" {
		if err := t.Set(bwLimit); err != nil {
			return fmt.Errorf("bandwidth limit %q: %w", bwLimit, err)
		}
	}
	ci.BwLimit = t

	bwState.Lock()
	defer bwState.Unlock()
	if !bwState.started {
		// StartAccounting will read the value just written.
		return nil
	}
	accounting.TokenBucket.SetBwLimit(t.LimitAt(time.Now()).Bandwidth)
	if len(t) > 1 && !bwState.ticking {
		accounting.TokenBucket.StartTokenTicker(ctx)
		bwState.ticking = true
	}
	return nil
}

// LiveBwLimit sets the limit of the running process and leaves the saved one
// alone, or only reports the limit in force when rate is nil. It is rclone's
// core/bwlimit, so it takes one limit or an upload:download pair, and a
// timetable in the settings moves the limit on at its next slot.
func LiveBwLimit(ctx context.Context, rate *string) (rc.Params, error) {
	in := rc.Params{}
	if rate != nil {
		in["rate"] = *rate
	}
	return rc.Calls.Get("core/bwlimit").Fn(ctx, in)
}

// Configure returns a context carrying this job's rclone settings. fs.AddConfig
// copies the config into the context, so concurrent jobs do not change each
// other's settings.
func Configure(ctx context.Context, opt Options) context.Context {
	ctx, ci := fs.AddConfig(ctx)
	if opt.Compare.Transfers > 0 {
		ci.Transfers = opt.Compare.Transfers
		ci.Checkers = opt.Compare.Transfers
	}
	ci.Metadata = opt.Metadata
	ci.Links = opt.Links
	return ctx
}

// agreeHash returns a checksum type both ends can produce, so a hash stored
// on one run can be compared with one read on the next. It falls back to MD5
// when the ends share none, which keeps the old size-and-time behaviour.
func agreeHash(ctx context.Context, ends apply.Ends) context.Context {
	var t hash.Type
	if ends.Left != nil && ends.Right != nil {
		t = ends.Left.Hashes().Overlap(ends.Right.Hashes()).GetOne()
	}
	if t == hash.None {
		t = hash.MD5
	}
	return scan.WithHash(ctx, t)
}

// Prepare lists both sides and works out what needs to happen. It changes
// nothing, so its result is safe to show to a user and to measure the safety
// brakes against.
func Prepare(ctx context.Context, ends apply.Ends, db *state.DB, opt Options) (*plan.Plan, plan.Options, error) {
	ctx = agreeHash(ctx, ends)
	compare := opt.Compare
	fold, err := recordedFoldCase(ctx, ends, db, opt)
	if err != nil {
		return nil, compare, err
	}
	withDirs := opt.EmptyDirs && canHoldEmptyDirs(ends, opt)
	l, err := listSides(ctx, ends, db, opt, fold, withDirs)
	if err != nil {
		return nil, compare, err
	}
	// The sides are asked once they are listed, so a server that never answers
	// has ended the run by then.
	if found := listedFoldCase(ctx, ends, l.left, l.right, fold, opt); found != fold {
		fold = found
		if l, err = listSides(ctx, ends, db, opt, fold, withDirs); err != nil {
			return nil, compare, err
		}
	}
	compare.FoldCase = fold
	left, right, visible := l.left, l.right, l.visible

	excluded := scan.LeaveOutExcluded(compare.FoldCase, left, right)
	for key, entry := range visible {
		if excluded(entry.LeftPath) || excluded(entry.RightPath) {
			delete(visible, key)
		}
	}
	sealed, err := passOverSealed(left, right, visible, compare.FoldCase)
	if err != nil {
		return nil, compare, err
	}
	unread, within := leaveUnread(left, right, visible, compare.FoldCase)

	if err := somethingToWorkWith(ctx, ends, left, right, visible); err != nil {
		return nil, compare, err
	}

	p, err := plan.Build(ctx, left, right, visible, compare)
	if err != nil {
		return nil, compare, err
	}

	if withDirs {
		prevDirs, err := db.AllDirs(ctx)
		if err != nil {
			return nil, compare, err
		}
		visibleDirs := make(map[string]state.Dir, len(prevDirs))
		for key, entry := range prevDirs {
			if opt.Exclude.Excluded(entry.LeftPath) || opt.Exclude.Excluded(entry.RightPath) {
				continue
			}
			if excluded(entry.LeftPath) || excluded(entry.RightPath) {
				continue
			}
			if within(entry.LeftPath) || within(entry.RightPath) {
				continue
			}
			visibleDirs[key] = entry
		}
		p.SetDirs(plan.EnforceDirs(plan.BuildDirs(left, right, visibleDirs), compare.Direction, compare.Mode))
	}

	// The unread folders go first, since a report names only the first few.
	p.Skipped = slices.Concat(unread, p.Skipped, l.leftOdd, l.rightOdd)
	p.PassedOver = sealed

	if isNextcloud(ends.Left) || isNextcloud(ends.Right) {
		p.FolderIDs = mergeFolderIDs(left.FolderIDs, right.FolderIDs, compare.FoldCase)
	}

	return p, compare, nil
}

// listed is what the two sides hold and what the record says they agreed on,
// all under the same kind of key.
type listed struct {
	left, right *scan.Listing
	// leftOdd and rightOdd name what a side holds that cannot be synced.
	leftOdd, rightOdd []plan.Skip
	visible           map[string]state.Entry
}

// listSides reads both sides and the record, keyed the way pathid.Key does
// under fold.
func listSides(ctx context.Context, ends apply.Ends, db *state.DB, opt Options, fold, withDirs bool) (*listed, error) {
	if err := db.MatchCase(ctx, fold); err != nil {
		return nil, err
	}
	// The record is filtered exactly as the sides are, or a newly excluded
	// path would read as a deletion.
	shown := func(e state.Entry) bool {
		return !opt.Exclude.Excluded(e.LeftPath) && !opt.Exclude.Excluded(e.RightPath)
	}
	visible, err := db.Matching(ctx, shown)
	if err != nil {
		return nil, err
	}
	// A destination a copy left while its source changed is measured against
	// what the copy left there, not against the agreement before it.
	inFlux, err := db.SentInFlux(ctx)
	if err != nil {
		return nil, err
	}
	for key, entry := range inFlux {
		if shown(entry) {
			visible[key] = entry
		} else {
			delete(visible, key)
		}
	}

	leftInc := isNextcloud(ends.Left)
	rightInc := isNextcloud(ends.Right)
	var prevFolders map[string]state.FolderID
	if leftInc || rightInc {
		prevFolders, err = db.AllFolderIDs(ctx)
		if err != nil {
			return nil, err
		}
	}

	l := &listed{visible: visible}
	scanOpt := scan.Options{FoldCase: fold, Exclude: opt.Exclude, Dirs: withDirs}
	if leftInc {
		scanOpt.Incremental = incrementalFor(plan.Left, prevFolders, visible, opt.Exclude)
	}
	if l.left, l.leftOdd, err = readSide(ctx, plan.Left, ends.Left, scanOpt, len(visible)); err != nil {
		return nil, err
	}
	// The left scan has consumed its context; give the right its own.
	scanOpt.Incremental = scan.Incremental{}
	if rightInc {
		scanOpt.Incremental = incrementalFor(plan.Right, prevFolders, visible, opt.Exclude)
	}
	if err := away(plan.Left, ends.Left, l.left, len(visible)); err != nil {
		return nil, err
	}
	// On a first run there is no record to measure against, and the left side
	// is the best guess at what the right one holds.
	expect := len(visible)
	if expect == 0 {
		expect = len(l.left.Files)
	}
	if l.right, l.rightOdd, err = readSide(ctx, plan.Right, ends.Right, scanOpt, expect); err != nil {
		return nil, err
	}
	if err := away(plan.Right, ends.Right, l.right, len(visible)); err != nil {
		return nil, err
	}
	return l, nil
}

// isNextcloud reports whether a side is a WebDAV remote configured for
// Nextcloud. Only its collection etags cascade to ancestors, so it is the only
// backend whose unchanged-directory etag can safely skip a subtree. Other
// WebDAV vendors share the backend type but are listed in full.
func isNextcloud(f fs.Fs) bool {
	nc, ok := f.(interface{ IsNextcloud() bool })
	return ok && nc.IsNextcloud()
}

// incrementalFor builds the scan context for one side. PrevEtags are keyed by
// the backend's relative path, which is what scan compares against Directory
// entries; the database stores left and right etags in one row keyed by the
// matching key, so the right etag comes from the same row. Seeds are the last
// run's file rows, replayed with this side's own spelling and checksum.
func incrementalFor(side plan.Side, prev map[string]state.FolderID, visible map[string]state.Entry, exclude *filter.Set) scan.Incremental {
	inc := scan.Incremental{Enabled: true, PrevEtags: map[string]scan.PrevFolder{}, Seeds: map[string]scan.StateRow{}}
	for folderKey, row := range prev {
		etag, sig := row.RightID, row.RulesSig
		if side == plan.Left {
			etag = row.LeftID
		}
		inc.PrevEtags[folderKey] = scan.PrevFolder{Etag: etag, RulesSig: sig}
	}
	for k, entry := range visible {
		if side == plan.Left {
			inc.Seeds[k] = scan.StateRow{
				Key: k, Path: path.Clean(entry.LeftPath), Size: entry.LeftSize,
				Mod: entry.LeftMod, Hash: entry.LeftHash,
			}
		} else {
			inc.Seeds[k] = scan.StateRow{
				Key: k, Path: path.Clean(entry.RightPath), Size: entry.RightSize,
				Mod: entry.RightMod, Hash: entry.RightHash,
			}
		}
	}
	inc.RulesSig = func(dir string) string { return exclude.RulesSig(dir) }
	return inc
}

// mergeFolderIDs combines the two sides' directory observations into one row
// per directory, keyed by the matching key so the two spellings line up. A
// directory seen on only one side still gets a row, with the other etag empty
// so that side is listed in full next run. An empty signature or etag is kept
// as-is: scan treats an empty etag as "never skip".
func mergeFolderIDs(left, right map[string]scan.PrevFolder, fold bool) []state.FolderID {
	keys := map[string]bool{}
	for rel := range left {
		keys[pathid.Key(rel, fold)] = true
	}
	for rel := range right {
		keys[pathid.Key(rel, fold)] = true
	}
	out := make([]state.FolderID, 0, len(keys))
	for k := range keys {
		row := state.FolderID{Path: k}
		for rel, f := range left {
			if pathid.Key(rel, fold) == k {
				row.LeftID, row.RulesSig = f.Etag, f.RulesSig
				break
			}
		}
		for rel, f := range right {
			if pathid.Key(rel, fold) == k {
				row.RightID = f.Etag
				// The rule signature is the same for both sides; take it from
				// whichever side ran incrementally. In a local-against-webdav
				// job only the webdav side has a row here, so the left loop
				// above leaves it empty and this one must fill it.
				if row.RulesSig == "" {
					row.RulesSig = f.RulesSig
				}
				break
			}
		}
		out = append(out, row)
	}
	return out
}

// passOverSealed takes the folders one side will not open, sealed by the
// backend, hidden by the system or kept by Android, out of both listings, so
// nothing is copied into them and nothing on the other side reads as new. If
// the record holds files in a sealed or hidden one, the folder could be read
// before, and passing over it would read those files as deleted. Files the
// record holds in a folder Android keeps were carried while an older Android
// let them be read, and they stay as they are on both sides.
func passOverSealed(left, right *scan.Listing, visible map[string]state.Entry, fold bool) ([]plan.Skip, error) {
	var skips []plan.Skip
	for _, side := range []plan.Side{plan.Left, plan.Right} {
		listing := left
		if side == plan.Right {
			listing = right
		}
		for i, dir := range slices.Concat(listing.Sealed, listing.Hidden, listing.Kept) {
			code := "sealed"
			if i >= len(listing.Sealed) {
				code = "hidden"
			}
			kept := i >= len(listing.Sealed)+len(listing.Hidden)
			key := pathid.Key(dir, fold)
			inside := func(p string) bool { return strings.HasPrefix(pathid.Key(p, fold), key+"/") }
			for k, entry := range visible {
				if !inside(entry.LeftPath) && !inside(entry.RightPath) {
					continue
				}
				if !kept {
					return nil, fmt.Errorf("the %s side no longer lets %s be read, and the record holds files in it", side, dir)
				}
				delete(visible, k)
			}
			for _, l := range []*scan.Listing{left, right} {
				for k, e := range l.Files {
					if inside(e.Path) {
						delete(l.Files, k)
					}
				}
				for k, name := range l.Dirs {
					if k == key || inside(name) {
						delete(l.Dirs, k)
					}
				}
			}
			skips = append(skips, plan.Skip{Path: dir, Reason: plan.Because(code, "side", side.String())})
		}
	}
	return skips, nil
}

// leaveUnread takes each folder a side could not read, and each entry it
// cannot carry, out of both listings and out of the record, so the run neither
// copies into it nor removes anything under it on either side. Its record rows
// stay for the next run that can read it. A folder replaced by a link counts
// too, since a copy into it would land where the link leads. within reports
// whether a path lies in one of those folders.
func leaveUnread(left, right *scan.Listing, visible map[string]state.Entry, fold bool) (skips []plan.Skip, within func(string) bool) {
	var trees []string
	for _, side := range []plan.Side{plan.Left, plan.Right} {
		listing := left
		if side == plan.Right {
			listing = right
		}
		for _, u := range listing.Unsupported {
			trees = append(trees, pathid.Key(u.Path, fold))
		}
		for _, u := range listing.Unreadable {
			trees = append(trees, pathid.Key(u.Path, fold))
			code := "unreadable"
			if u.Gone {
				code = "vanished"
			}
			skips = append(skips, plan.Skip{Path: u.Path, Reason: plan.Because(code, "side", side.String())})
		}
	}
	within = func(p string) bool {
		key := pathid.Key(p, fold)
		for _, tree := range trees {
			if key == tree || strings.HasPrefix(key, tree+"/") {
				return true
			}
		}
		return false
	}
	if len(trees) == 0 {
		return nil, within
	}

	for _, l := range []*scan.Listing{left, right} {
		for k, e := range l.Files {
			if within(e.Path) {
				delete(l.Files, k)
			}
		}
		for k, name := range l.Dirs {
			if within(name) {
				delete(l.Dirs, k)
			}
		}
	}
	// A file the record knows there and the listing leaves out would read as
	// deleted, and the deletion would be carried to the other side.
	for k, e := range visible {
		if within(e.LeftPath) || within(e.RightPath) {
			delete(visible, k)
		}
	}
	return skips, within
}

// readSide lists one side and names what it holds that cannot be synced. A
// listing cannot know its own length, so it reports against expect, the number
// of files the side is thought to hold.
func readSide(ctx context.Context, side plan.Side, f fs.Fs, opt scan.Options, expect int) (*scan.Listing, []plan.Skip, error) {
	if err := answers(ctx, f); err != nil {
		return nil, nil, fmt.Errorf("the %s side could not be reached: %w", side, err)
	}
	listing, err := scan.List(scan.ForSide(ctx, side.String(), expect, true), f, opt)
	if err != nil {
		if root, local := apply.LocalPath(f, ""); local && errors.Is(err, scan.ErrGone) {
			return nil, nil, &plan.GoneError{Side: side, Root: root}
		}
		return nil, nil, fmt.Errorf("the %s side could not be listed: %w", side, err)
	}
	var skips []plan.Skip
	for _, u := range listing.Unsupported {
		skips = append(skips, plan.Skip{
			Path:   u.Path,
			Reason: plan.Because("unsupported", "kind", u.Kind, "side", side.String()),
		})
	}
	return listing, skips, nil
}

// answers gives a side on a server one connect timeout and a quarter to reply
// to a single lookup, since rclone tries a silent server ten times over and
// waits out the connect timeout each time. Any reply, even an error, lets the
// listing go ahead.
func answers(ctx context.Context, f fs.Fs) error {
	if _, local := apply.LocalPath(f, ""); local {
		return nil
	}
	wait := answerWait(ctx)
	probe, cancel := context.WithTimeout(ctx, wait)
	defer cancel()
	done := make(chan error, 1)
	// In a goroutine, since rclone keeps dialling an SFTP server that never
	// answers long past the context's deadline.
	go func() {
		_, err := f.NewObject(probe, scan.MetaDir)
		done <- err
	}()
	select {
	case err := <-done:
		if err == nil {
			return nil
		}
		if f := failure.OfError(err); f != nil && f.Code == failure.Unreachable {
			return err
		}
		return nil
	case <-probe.Done():
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return fmt.Errorf("no answer within %s", wait)
	}
}

func answerWait(ctx context.Context) time.Duration {
	return time.Duration(fs.GetConfig(ctx).ConnectTimeout) * 5 / 4
}

// Open opens one side of a job and has a server answer one lookup, all within
// the time answers gives it, since most backends make their first connection
// while opening and rclone tries a silent server ten times over. It also gives
// up once ctx is done. A side that opens after it gave up is closed again.
func Open(ctx context.Context, path string) (fs.Fs, error) {
	type opened struct {
		f   fs.Fs
		err error
	}
	done := make(chan opened, 1)
	go func() {
		f, err := fs.NewFs(ctx, path)
		if err == nil {
			if err = answers(ctx, f); err != nil {
				apply.Ends{Left: f}.Close(context.WithoutCancel(ctx))
				f = nil
			}
		}
		done <- opened{f, err}
	}()
	wait := answerWait(ctx)
	timer := time.NewTimer(wait)
	defer timer.Stop()
	var err error
	select {
	case o := <-done:
		return o.f, o.err
	case <-timer.C:
		err = fmt.Errorf("no answer within %s", wait)
	case <-ctx.Done():
		err = ctx.Err()
	}
	go func() {
		if o := <-done; o.f != nil {
			apply.Ends{Left: o.f}.Close(context.WithoutCancel(ctx))
		}
	}()
	return nil, err
}

// away refuses a side on this machine whose folder is not there while the
// record knows files, which is a drive that was pulled out. A missing folder
// the record knows nothing of is the target of a new job, and the run makes it.
func away(side plan.Side, f fs.Fs, listing *scan.Listing, known int) error {
	root, local := apply.LocalPath(f, "")
	if !local || !listing.Absent || known == 0 {
		return nil
	}
	return &plan.GoneError{Side: side, Root: root}
}

// canHoldEmptyDirs reports whether both ends have real directories. On a bucket
// backend such as S3 a folder is only a key prefix, so an empty one would be
// created again on every run.
func canHoldEmptyDirs(ends apply.Ends, opt Options) bool {
	if opt.ForceEmptyDirs != nil {
		return *opt.ForceEmptyDirs
	}
	return holdsDirs(ends.Left) && holdsDirs(ends.Right)
}

func holdsDirs(f fs.Fs) bool {
	if f == nil {
		return false
	}
	features := f.Features()
	return features != nil && features.CanHaveEmptyDirectories
}

// Execute carries out a plan that Prepare produced.
func Execute(ctx context.Context, ends apply.Ends, db *state.DB, p *plan.Plan, compare plan.Options) (apply.Result, error) {
	ctx = agreeHash(ctx, ends)
	res, err := apply.Run(ctx, ends, db, p, compare)
	if err == nil {
		commitFolderIDs(ctx, db, p)
	}
	return res, err
}

// ExecuteWatched is Execute with somebody watching the work go by.
func ExecuteWatched(ctx context.Context, ends apply.Ends, db *state.DB, p *plan.Plan, compare plan.Options, watcher apply.Progress) (apply.Result, error) {
	ctx = agreeHash(ctx, ends)
	res, err := apply.RunWatched(ctx, ends, db, p, compare, watcher)
	if err == nil {
		commitFolderIDs(ctx, db, p)
	}
	return res, err
}

// commitFolderIDs persists the etag table a run gathered, only after the run
// succeeded. A failed run leaves last run's table intact, so the next run
// either reuses valid rows or, if none match, lists everything. Losing the
// write is a lost optimisation, never lost data, so it is logged and the run
// still counts as done.
func commitFolderIDs(ctx context.Context, db *state.DB, p *plan.Plan) {
	if p == nil || p.FolderIDs == nil {
		return
	}
	if err := db.ReplaceFolderIDs(ctx, p.FolderIDs); err != nil {
		fs.Errorf(nil, "could not save incremental directory etags: %v", err)
	}
}

// Once prepares and executes in a single call.
func Once(ctx context.Context, ends apply.Ends, db *state.DB, opt Options) (*plan.Plan, apply.Result, error) {
	return OnceWatched(ctx, ends, db, opt, nil)
}

// OnceWatched prepares and executes with somebody watching.
func OnceWatched(ctx context.Context, ends apply.Ends, db *state.DB, opt Options, watcher apply.Progress) (*plan.Plan, apply.Result, error) {
	p, compare, err := Prepare(ctx, ends, db, opt)
	if err != nil {
		return nil, apply.Result{}, err
	}
	res, err := ExecuteWatched(ctx, ends, db, p, compare, watcher)
	return p, res, err
}

// Conflicts lists the conflicts a run kept both versions of that are still
// waiting for somebody to choose.
func Conflicts(ctx context.Context, ends apply.Ends, db *state.DB, opt Options) ([]apply.Open, error) {
	fold, err := recordedFoldCase(ctx, ends, db, opt)
	if err != nil {
		return nil, err
	}
	return apply.OpenConflicts(ctx, ends, db, fold)
}

// Conflict opens the two versions of the open conflict that set the copy
// called name aside.
func Conflict(ctx context.Context, ends apply.Ends, db *state.DB, name string, opt Options) (apply.Open, [2]fs.Object, error) {
	fold, err := recordedFoldCase(ctx, ends, db, opt)
	if err != nil {
		return apply.Open{}, [2]fs.Object{}, err
	}
	return apply.OpenConflict(ctx, ends, db, name, fold)
}

// Decide carries out the choices somebody made on those conflicts.
func Decide(ctx context.Context, ends apply.Ends, db *state.DB, decisions []apply.Decision, opt Options, watcher apply.Progress) (apply.Result, error) {
	compare := opt.Compare
	fold, err := recordedFoldCase(ctx, ends, db, opt)
	if err != nil {
		return apply.Result{}, err
	}
	compare.FoldCase = fold
	return apply.Decide(ctx, ends, db, decisions, compare, watcher)
}

// NothingToSyncError says a job's sides do not exist, usually because of a
// typo, an unmounted share or a detached drive.
type NothingToSyncError struct {
	Missing []string
}

func (e *NothingToSyncError) Error() string {
	return fmt.Sprintf(
		"this job has nothing to work with: %s does not exist; check the path, and that any removable drive is attached or share mounted",
		strings.Join(e.Missing, " and "))
}

// somethingToWorkWith refuses a job whose sides are not there.
//
// A job with a record is left to plan.Build, which refuses an emptied side
// with a better message. When both sides list empty, each is asked whether it
// exists, since a folder holding only symlinks or excluded files lists empty
// too.
func somethingToWorkWith(ctx context.Context, ends apply.Ends, left, right *scan.Listing, visible map[string]state.Entry) error {
	if len(visible) > 0 {
		return nil
	}
	if len(left.Files)+len(left.Dirs)+len(right.Files)+len(right.Dirs) > 0 {
		return nil
	}

	var missing []string
	for _, f := range []fs.Fs{ends.Left, ends.Right} {
		if _, err := f.List(ctx, ""); errors.Is(err, fs.ErrorDirNotFound) {
			missing = append(missing, describe(f))
		}
	}
	if len(missing) == 0 {
		return nil
	}
	return &NothingToSyncError{Missing: missing}
}

// describe names a side the way a person would recognise it.
func describe(f fs.Fs) string { return f.Name() + ":" + f.Root() }
