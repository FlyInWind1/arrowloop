// Package apply executes a plan and records the result.
//
// A deletion is a move into the side's own trash unless the job is configured
// without one. The state row for a path is written the moment that path is
// settled, so a run that dies halfway leaves a state that is incomplete but
// never wrong.
package apply

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/fserrors"
	"github.com/rclone/rclone/fs/hash"
	"github.com/rclone/rclone/fs/operations"

	"github.com/junkerderprovinz/arrowloop/internal/detach"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/lockprobe"
	"github.com/junkerderprovinz/arrowloop/internal/mediastore"
	"github.com/junkerderprovinz/arrowloop/internal/pathid"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
	"github.com/junkerderprovinz/arrowloop/internal/trash"
)

// Progress is told what a run is doing while it does it. Implementations are
// called from several workers at once. A nil Progress means nobody is watching.
type Progress interface {
	Starting(total int)
	// Did gets each finished step with the note its line carries; see
	// Entry.Note. A conflict is told as it begins, before the count moves.
	Did(kind, path, side, note string, done, total int)
}

// Logger is a Progress that also takes every line of the run's list as it is
// written, skips and observations included, so the list can be shown while
// the run goes. The lines arrive in the order Result.Entries holds them.
type Logger interface {
	Logged(e Entry)
}

// Ends holds the two filesystems a job runs against.
type Ends struct {
	Left  fs.Fs
	Right fs.Fs

	// Unsure is set where nothing told whether the two are one folder under
	// two names.
	Unsure bool
}

// Close logs out of both sides. A pooled login to an FTP server stays open for
// a minute otherwise, and counts against the few the server allows.
func (e Ends) Close(ctx context.Context) {
	for _, f := range []fs.Fs{e.Left, e.Right} {
		if f == nil {
			continue
		}
		if shut := f.Features().Shutdown; shut != nil {
			_ = shut(ctx)
		}
	}
}

func (e Ends) side(s plan.Side) fs.Fs {
	if s == plan.Left {
		return e.Left
	}
	return e.Right
}

// gone names a side on this machine whose folder has disappeared. It is
// asked after a step failed: a drive pulled out in the middle of a run fails
// every step after it, and the run stops rather than try each one.
func (e Ends) gone() error {
	for _, s := range []plan.Side{plan.Left, plan.Right} {
		root, local := LocalPath(e.side(s), "")
		if !local {
			continue
		}
		if _, err := os.Stat(root); errors.Is(err, os.ErrNotExist) {
			return &plan.GoneError{Side: s, Root: root}
		}
	}
	return nil
}

// Result counts what a run actually did.
type Result struct {
	Copied      int
	Moved       int
	Trashed     int
	Conflicts   int
	Undecided   int // those of Conflicts that kept both versions
	DirsMade    int
	DirsRemoved int
	Skipped     []plan.Skip

	// Entries is what the run did, path by path, in the order it finished each
	// piece of work, so the log can say which file failed and how a conflict
	// was decided.
	Entries []Entry
}

// Entry is one finished piece of work.
type Entry struct {
	Kind string
	Side string
	Path string
	// Note is an error's own words, or which way a conflict went. On a copy
	// it is NoteReplaced when a file was overwritten, on a move the name the
	// file had before, or NoteRelocated when it left for the other side, and
	// on a trash NoteBin when it went into the bin. A folder left alone
	// because a side could not read it is a skip with that side and
	// NoteUnreadable or NoteVanished. A file the source lost before it could
	// be copied is an entry of kind NoteVanished on the source side. Empty
	// otherwise.
	Note string
	// Size is how big the file was, in bytes. Zero for a folder, a skip and an
	// error, where it does not apply.
	Size int64
	// Code and Vars are a skip's reason for an interface to word in its
	// reader's language. Note keeps the English sentence.
	Code string
	Vars map[string]string
}

// The notes an ordinary piece of work can carry; see Entry.Note.
const (
	NoteReplaced  = "replaced"
	NoteRelocated = "relocated"
	NoteBin       = "bin"

	// The codes of the reasons plan gives for these folders, so an
	// interface can word the note in the reader's language.
	NoteUnreadable = "unreadable"
	NoteVanished   = "vanished"
)

// KindChanging is the kind of the line about a file that was written to while
// it was copied, in too few runs in a row yet to count as left. Its side is the
// one it was written on.
const KindChanging = "changing"

// DisagreementError means an operation reported success and the two sides still
// do not hold the same file. It is fatal for the run, unlike an ordinary
// transfer failure, because it says the engine's picture of the world is wrong
// rather than that one file was busy.
type DisagreementError struct {
	Path    string
	Details string
}

func (e *DisagreementError) Error() string {
	return fmt.Sprintf("refusing to record %q as agreed: %s", e.Path, e.Details)
}

// vanishedError means the source lost a file between the scan and the copy,
// as a rotated log or a Git branch deleted meanwhile. There is nothing left to
// copy and nothing for the next run to find, so the run notes it and moves on
// without counting it against the run.
type vanishedError struct {
	Path string
	Side plan.Side
}

func (e *vanishedError) Error() string {
	return fmt.Sprintf("%q disappeared from the %s side before it could be copied", e.Path, e.Side)
}

// inFluxError means a file was being written while it was copied: rclone saw
// it change underneath the read, or it reads differently from the copy once
// the copy is done. No row is written, so the next run compares again. It is
// not a DisagreementError, whose unwrapping would stop the run: a file that
// changed while it was sent says something about the file, not about the
// engine's picture of the tree.
type inFluxError struct {
	Path    string
	Details string
	// Facts are the values Details is made of; see afterCopy and whileRead.
	Facts []string
	// Sent says the copy itself finished, so its step is already counted.
	Sent bool
	// Left and Right are both sides as read after the copy, the destination's
	// being what the copy left there.
	Left, Right state.Sent
}

func (e *inFluxError) Error() string {
	return fmt.Sprintf("%q changed while it was being copied: %s", e.Path, e.Details)
}

// fluxPatience is how many runs in a row may meet a file in flux before it is
// reported. A log that grows during one run is settled by the next; one that
// is written to on every run would otherwise never be heard of.
const fluxPatience = 3

// UnverifiedError means the two sides looked equal and the engine could not
// prove it, on a job that asked for proof. It does not stop the run: the file
// is across and only its state row is withheld, so the next run compares again.
type UnverifiedError struct {
	Path string
	Side plan.Side
	// Err is what the backend said when asked for a checksum, which tells "this
	// backend has no checksums" from "this file could not be read".
	Err error
}

func (e *UnverifiedError) Error() string {
	return fmt.Sprintf("not recording %q as agreed: the %s side could not produce a checksum: %v", e.Path, e.Side, e.Err)
}

func (e *UnverifiedError) Unwrap() error { return e.Err }

// Verify says how much proof a run demands before it writes down that two sides
// hold the same file. The zero value compares checksums where both sides can
// produce them and falls back to size and modification time where they cannot.
type Verify struct {
	// RequireChecksum refuses to record an agreement that rests on size and
	// modification time alone. It is off by default because some backends
	// cannot hash at all, such as SFTP without a remote shell, and a job across
	// one would then reconsider every file on every run.
	RequireChecksum bool
}

// tally collects what a run did. Several workers report into it at once, so
// every field goes through the mutex.
type tally struct {
	mu    sync.Mutex
	res   Result
	fatal error
	db    *state.DB

	progress Progress
	logger   Logger
	total    int
	done     int

	link  link
	apart apart
}

// step reports one finished piece of work.
func (t *tally) step(kind, path, side string) {
	t.note(kind, path, side, "")
}

// passed moves the progress past a file that needed no work, or whose line is
// already written. It leaves no line in the run's list, which says what the run
// did to files.
func (t *tally) passed(path string) {
	t.mu.Lock()
	t.done++
	done, total, watcher := t.done, t.total, t.progress
	t.mu.Unlock()
	if watcher != nil {
		watcher.Did("record", path, "", "", done, total)
	}
}

// sized is note for a piece of work that moved a known number of bytes.
func (t *tally) sized(kind, path, side, note string, size int64) {
	t.mu.Lock()
	t.done++
	t.record(Entry{Kind: kind, Side: side, Path: path, Note: note, Size: size})
	done, total, watcher := t.done, t.total, t.progress
	t.mu.Unlock()
	if watcher != nil {
		watcher.Did(kind, path, side, note, done, total)
	}
}

// spelled is an action's file as a side that holds it spells it. The path is
// the key both sides are matched on, folded to lower case wherever a side
// ignores case, and the log is read by people.
func spelled(act plan.Action) string {
	if act.LeftNow != nil {
		return act.LeftNow.Path
	}
	if act.RightNow != nil {
		return act.RightNow.Path
	}
	return act.Path
}

// sizeOf is the size of whichever side an action is acting on, or zero when
// there is nothing there to measure.
func sizeOf(e *scan.Entry) int64 {
	if e == nil {
		return 0
	}
	return e.Size
}

// note is step with something to say about this piece of work: the words of an
// error, or which way a conflict went. The entry and the count are taken under
// one lock, so the numbers a watcher sees add up.
func (t *tally) note(kind, path, side, note string) {
	t.mu.Lock()
	t.done++
	t.record(Entry{Kind: kind, Side: side, Path: path, Note: note})
	done, total, watcher := t.done, t.total, t.progress
	t.mu.Unlock()
	if watcher != nil {
		watcher.Did(kind, path, side, note, done, total)
	}
}

// began writes the line of a step that has still to be carried out and names it
// to the watcher, leaving the count to passed.
func (t *tally) began(kind, path, note string) {
	t.mu.Lock()
	t.record(Entry{Kind: kind, Path: path, Note: note})
	done, total, watcher := t.done, t.total, t.progress
	t.mu.Unlock()
	if watcher != nil {
		watcher.Did(kind, path, "", note, done, total)
	}
}

// observe records something about one file that is not a piece of work, such
// as why a check was weaker than usual. Like skip, it does not go through note,
// which would walk the progress bar past the total countWork worked out.
func (t *tally) observe(kind, path, side, note string) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.record(Entry{Kind: kind, Side: side, Path: path, Note: note})
}

// logged records a line of work that belongs to a step counted elsewhere, so
// progress moves once per step rather than once per file the step touched.
func (t *tally) logged(e Entry) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.record(e)
}

// record appends one line to the run's list. The caller holds the mutex, so
// that a count and its line are always taken together.
func (t *tally) record(e Entry) {
	t.res.Entries = append(t.res.Entries, e)
	if t.logger != nil {
		t.logger.Logged(e)
	}
}

// countWork is what the plan is going to touch, worked out before anything
// moves so the progress total does not grow.
func countWork(p *plan.Plan) int {
	n := len(p.Agreed)
	for _, a := range p.Actions {
		n++
		// A Relocate reports two steps: the copy, and the source going.
		if a.Kind == plan.Relocate && !a.Arrived {
			n++
		}
	}
	for _, d := range p.Dirs {
		if d.Kind != plan.RecordDir && d.DstPath != "" {
			n++
		}
	}
	return n
}

// lengthen adds a step the plan did not know of to the progress total.
func (t *tally) lengthen() {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.total++
}

func (t *tally) count(f func(*Result)) {
	t.mu.Lock()
	defer t.mu.Unlock()
	f(&t.res)
}

// skip records work that did not happen. side is the side a failed step was
// writing to, so the log can say an upload failed; a postponed file passes an
// empty side, since nothing was tried there.
func (t *tally) skip(path, side string, reason plan.Reason) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.res.Skipped = append(t.res.Skipped, plan.Skip{Path: path, Reason: reason})
	// Not through note: a skip is not finished work and must not move the
	// progress bar.
	t.record(Entry{Kind: "skip", Side: side, Path: path, Note: reason.String(), Code: reason.Code, Vars: reason.Vars})
}

func (t *tally) setFatal(err error) {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.fatal == nil {
		t.fatal = err
	}
}

func (t *tally) fatalErr() error {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.fatal
}

// Run executes every action in the plan.
//
// A single action that fails is recorded as a skip and the run carries on,
// which is safe because a state row is only written once both sides were
// re-read and found to match. A disagreement stops the run, because it means
// the engine's picture of the tree is wrong, and so does a side whose folder
// went away. A stopped context ends it at the step it was on, with the
// context's error.
//
// Directories are created before anything is copied into them and removed
// after they are emptied, renames run before copies so a freed name is
// available, and deletions come last so a file is never removed before its
// replacement has landed.
func Run(ctx context.Context, ends Ends, db *state.DB, p *plan.Plan, opt plan.Options) (Result, error) {
	return RunWatched(ctx, ends, db, p, opt, nil)
}

// RunWatched is Run with somebody looking over its shoulder.
func RunWatched(ctx context.Context, ends Ends, db *state.DB, p *plan.Plan, opt plan.Options, watcher Progress) (Result, error) {
	return RunVerified(ctx, ends, db, p, opt, watcher, Verify{})
}

// RunVerified is RunWatched with the strength of the after-the-fact check
// spelled out. It is not part of plan.Options because the planner never uses
// it.
func RunVerified(ctx context.Context, ends Ends, db *state.DB, p *plan.Plan, opt plan.Options, watcher Progress, verify Verify) (Result, error) {
	t := &tally{res: Result{Skipped: append([]plan.Skip(nil), p.Skipped...)}, progress: watcher, db: db}
	t.logger, _ = watcher.(Logger)
	t.link.log = t.logged
	t.link.waits = reconnectWaits(opt.ReconnectFor)
	// The plan's own skips belong in the log, or the run counts them as left
	// for later without naming a single path.
	for _, s := range p.Skipped {
		e := Entry{Kind: "skip", Path: s.Path, Note: s.Reason.String(), Code: s.Reason.Code, Vars: s.Reason.Vars}
		if s.Reason.Code == NoteUnreadable || s.Reason.Code == NoteVanished {
			e.Side, e.Note = s.Reason.Vars["side"], s.Reason.Code
		}
		t.record(e)
	}
	t.total = countWork(p)
	if watcher != nil {
		watcher.Starting(t.total)
	}
	if err := t.roomToSetAside(ctx, ends, settingAside(ctx, p)); err != nil {
		return t.res, err
	}
	runID := time.Now().UTC().Format(runIDLayout)
	rec := recorder{ends: ends, db: db, opt: opt, verify: verify, observe: t.observe}

	for _, d := range p.Dirs {
		if d.Kind == plan.RemoveDir {
			continue
		}
		if err := t.steady(ctx, ends, []plan.Side{d.Dst}, func(ctx context.Context) error { return applyDir(ctx, ends, db, d) }, d.Path); err != nil {
			if ctx.Err() != nil {
				return t.res, ctx.Err()
			}
			if errors.As(err, new(*LostError)) {
				return t.res, err
			}
			if gone := ends.gone(); gone != nil {
				return t.res, gone
			}
			t.skip(d.Path, d.Dst.String(), whyFailed(ends, nil, d.Kind.String(), "stepFailed", err))
			continue
		}
		if d.Kind == plan.MakeDir {
			t.count(func(r *Result) { r.DirsMade++ })
			t.step("mkdir", d.DstPath, d.Dst.String())
		}
	}

	// Renames that share a name keep their original order; the rest run at once.
	moves := ofKind(p.Actions, plan.Move)
	if err := t.forEachGroup(ctx, ends, moveGroups(moves), opt.Transfers, func(ctx context.Context, act plan.Action) error {
		if why, busy := heldOpen(ends, act); busy {
			t.skip(act.Path, "", why)
			return nil
		}
		return one(ctx, ends, rec, act, runID, opt, t)
	}); err != nil {
		return t.res, err
	}

	for _, group := range [][]plan.Kind{{plan.Copy, plan.Relocate, plan.Conflict}, {plan.Delete}} {
		acts := ofKind(p.Actions, group...)
		if err := t.forEach(ctx, ends, acts, opt.Transfers, func(ctx context.Context, act plan.Action) error {
			if why, busy := heldOpen(ends, act); busy {
				return copyHeldOpen(ctx, ends, rec, act, why, runID, opt, t)
			}
			return one(ctx, ends, rec, act, runID, opt, t)
		}); err != nil {
			return t.res, err
		}
	}

	// Files both sides created identically need no transfer, only a record.
	if err := t.settleAgreed(ctx, ends, rec, p.Agreed, opt.Transfers); err != nil {
		return t.res, err
	}

	for _, key := range p.Forget {
		if err := db.Forget(ctx, key); err != nil {
			if ctx.Err() != nil {
				return t.res, ctx.Err()
			}
			t.skip(key, "", whyFailed(ends, nil, "record", "recordFailed", err))
		}
	}

	// Removals last, deepest first, so a parent is only tried once its children
	// are gone.
	for _, d := range p.Dirs {
		if d.Kind != plan.RemoveDir {
			continue
		}
		if err := t.steady(ctx, ends, []plan.Side{d.Dst}, func(ctx context.Context) error { return applyDir(ctx, ends, db, d) }, d.Path); err != nil {
			if ctx.Err() != nil {
				return t.res, ctx.Err()
			}
			if errors.As(err, new(*LostError)) {
				return t.res, err
			}
			if gone := ends.gone(); gone != nil {
				return t.res, gone
			}
			t.skip(d.Path, d.Dst.String(), whyFailed(ends, nil, "removing the folder", "removeDirFailed", err))
			continue
		}
		// Forgetting a folder removes nothing.
		if d.DstPath == "" {
			continue
		}
		t.count(func(r *Result) { r.DirsRemoved++ })
		t.step("rmdir", d.DstPath, d.Dst.String())
	}

	return t.res, t.fatalErr()
}

// forEach runs the actions concurrently, up to workers at a time. A failure on
// one file becomes a skip, unless the run was stopped, which says nothing about
// the file; a disagreement, a side gone away, a connection that stayed lost or
// a failure the backend calls fatal cancels the context and stops the run. A
// lost connection holds every worker until it is back, and the step that lost
// it is made again then, except a conflict's, whose steps rename on both sides.
// The ends are only needed to classify a failure.
func (t *tally) forEach(ctx context.Context, ends Ends, acts []plan.Action, workers int, fn func(context.Context, plan.Action) error) error {
	groups := make([][]plan.Action, len(acts))
	for i, act := range acts {
		groups[i] = []plan.Action{act}
	}
	return t.forEachGroup(ctx, ends, groups, workers, fn)
}

// forEachGroup runs each group in order while groups run concurrently, with the
// same failure handling as forEach.
func (t *tally) forEachGroup(ctx context.Context, ends Ends, groups [][]plan.Action, workers int, fn func(context.Context, plan.Action) error) error {
	if len(groups) == 0 {
		return nil
	}
	if workers < 1 {
		workers = 1
	}
	run := ctx
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()

	ch := make(chan []plan.Action)
	var wg sync.WaitGroup
	for range workers {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for group := range ch {
				for _, act := range group {
					if err := t.link.hold(ctx); err != nil {
						if ctx.Err() == nil {
							t.setFatal(err)
							cancel()
						}
						return
					}
					var err error
					if act.Kind == plan.Conflict {
						err = fn(ctx, act)
					} else {
						err = t.steady(ctx, ends, reaches(act), func(ctx context.Context) error { return fn(ctx, act) }, files(act)...)
					}
					if err != nil {
						var dis *DisagreementError
						var lost *LostError
						if errors.As(err, &dis) || errors.As(err, &lost) || fatal(err) {
							t.setFatal(err)
							cancel()
							return
						}
						if ctx.Err() != nil {
							return
						}
						if gone := ends.gone(); gone != nil {
							t.setFatal(gone)
							cancel()
							return
						}
						if t.leftForNext(ctx, act, err) {
							continue
						}
						t.skip(act.Path, act.Dst.String(), whyFailed(ends, couldHaveLocked(act), act.Kind.String(), "stepFailed", err))
					}
				}
			}
		}()
	}

feed:
	for _, group := range groups {
		select {
		case ch <- group:
		case <-ctx.Done():
			break feed
		}
	}
	close(ch)
	wg.Wait()
	if err := t.fatalErr(); err != nil {
		return err
	}
	return run.Err()
}

// settleAgreed records the pairs both sides already hold alike, up to workers
// at a time, since the fallback re-read is a lookup on both sides and one
// after the other a first run over two remote sides waits hours on round
// trips. Most pairs record straight from the listing's facts; a pair is
// counted outside the retry after a lost connection, so the count stays
// within the total.
func (t *tally) settleAgreed(ctx context.Context, ends Ends, rec recorder, acts []plan.Action, workers int) error {
	if len(acts) == 0 {
		return nil
	}
	run := ctx
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := func(err error) {
		t.setFatal(err)
		cancel()
	}

	fresh := rec.freshen(ctx, acts)
	ch := make(chan plan.Action)
	var wg sync.WaitGroup
	for range min(max(workers, 1), len(acts)) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for act := range ch {
				if err := t.link.hold(ctx); err != nil {
					if ctx.Err() == nil {
						stop(err)
					}
					return
				}
				if ctx.Err() != nil {
					return
				}
				t.passed(spelled(act))
				err := t.steady(ctx, ends, []plan.Side{plan.Left, plan.Right}, func(ctx context.Context) error {
					return rec.settleScanned(ctx, act, fresh)
				}, files(act)...)
				if err == nil || ctx.Err() != nil {
					continue
				}
				var dis *DisagreementError
				if errors.As(err, &dis) || errors.As(err, new(*LostError)) {
					stop(err)
					return
				}
				if gone := ends.gone(); gone != nil {
					stop(gone)
					return
				}
				t.skip(act.Path, "", whyFailed(ends, couldHaveLocked(act), "record", "recordFailed", err))
			}
		}()
	}

feed:
	for _, act := range acts {
		select {
		case ch <- act:
		case <-ctx.Done():
			break feed
		}
	}
	close(ch)
	wg.Wait()
	if err := t.fatalErr(); err != nil {
		return err
	}
	return run.Err()
}

// leftForNext handles the two failures that belong to the file rather than to
// the run, and reports whether err was one of them. A file the source lost is
// noted and dropped. A file in flux is named in the log and not counted as
// left until it has been in flux for fluxPatience runs in a row, and is
// reported from then on.
func (t *tally) leftForNext(ctx context.Context, act plan.Action, err error) bool {
	var gone *vanishedError
	if errors.As(err, &gone) {
		t.note(NoteVanished, spelled(act), gone.Side.String(), "")
		return true
	}
	var flux *inFluxError
	if !errors.As(err, &flux) {
		return false
	}
	var sent *state.Sent
	if flux.Sent {
		sent = &flux.Left
		if act.Dst == plan.Right {
			sent = &flux.Right
		}
		sent.Side = act.Dst.String()
	}
	runs, dbErr := t.db.InFlux(ctx, act.Path, sent)
	if dbErr != nil {
		t.skip(act.Path, "", whyFailed(Ends{}, nil, "record", "recordFailed", dbErr))
		return true
	}
	said := append([]string{"side", act.Src.String(), "runs", strconv.Itoa(runs), "details", flux.Details}, flux.Facts...)
	if runs < fluxPatience {
		if !flux.Sent {
			t.passed(spelled(act))
		}
		r := plan.Because("writtenWhileCopied", said...)
		t.logged(Entry{Kind: KindChanging, Side: act.Src.String(), Path: act.Path, Note: r.String(), Code: r.Code, Vars: r.Vars})
		return true
	}
	t.skip(act.Path, "", plan.Because("inFlux", said...))
	return true
}

// moveGroups keeps renames that touch a common name on the same side in one
// group, in their original order, since two such renames can chase each other
// through that name. Renames in different groups share no name and can run at
// once.
func moveGroups(acts []plan.Action) [][]plan.Action {
	var groups [][]plan.Action
	for _, act := range acts {
		joined := []int{}
		for i, group := range groups {
			if shareName(group, act) {
				joined = append(joined, i)
			}
		}
		if len(joined) == 0 {
			groups = append(groups, []plan.Action{act})
			continue
		}
		merged := append(groups[joined[0]], act)
		for i := len(joined) - 1; i >= 1; i-- {
			merged = append(merged, groups[joined[i]]...)
			groups = append(groups[:joined[i]], groups[joined[i]+1:]...)
		}
		groups[joined[0]] = merged
	}
	return groups
}

func shareName(group []plan.Action, act plan.Action) bool {
	for _, other := range group {
		if other.Dst != act.Dst {
			continue
		}
		for _, a := range []string{act.OldDstPath, act.DstPath} {
			for _, b := range []string{other.OldDstPath, other.DstPath} {
				if a != "" && a == b {
					return true
				}
			}
		}
	}
	return false
}

func ofKind(acts []plan.Action, kinds ...plan.Kind) []plan.Action {
	var out []plan.Action
	for _, a := range acts {
		if contains(kinds, a.Kind) {
			out = append(out, a)
		}
	}
	return out
}

// applyDir creates, removes or merely records one directory. Removal goes
// through Rmdir, which refuses a directory that still holds anything, such as
// a file postponed because it was still being written.
func applyDir(ctx context.Context, ends Ends, db *state.DB, d plan.DirAction) error {
	switch d.Kind {
	case plan.MakeDir:
		if err := ends.side(d.Dst).Mkdir(ctx, d.DstPath); err != nil {
			return err
		}
		return db.PutDir(ctx, state.Dir{Path: d.Path, LeftPath: d.LeftPath, RightPath: d.RightPath, AgreedAt: time.Now().UTC()})
	case plan.RecordDir:
		return db.PutDir(ctx, state.Dir{Path: d.Path, LeftPath: d.LeftPath, RightPath: d.RightPath, AgreedAt: time.Now().UTC()})
	case plan.RemoveDir:
		if d.DstPath == "" {
			return db.ForgetDir(ctx, d.Path)
		}
		if err := ends.side(d.Dst).Rmdir(ctx, d.DstPath); err != nil {
			return err
		}
		return db.ForgetDir(ctx, d.Path)
	}
	return fmt.Errorf("unknown directory action %v", d.Kind)
}

// heldOpen asks whether any file this action has to get at is locked by another
// program, before the action is attempted, so the run can name the remedy
// rather than report a raw Win32 sentence. The destination of a copy is only
// probed after a failure; see couldHaveLocked.
func heldOpen(ends Ends, act plan.Action) (plan.Reason, bool) {
	for _, w := range wantsToTouch(act) {
		if w.held(ends) {
			return plan.Because("heldOpen", "side", w.side.String()), true
		}
	}
	return plan.Reason{}, false
}

// touch is one existing file an action has to read, rename or overwrite, on one
// named side. removes says the action renames or deletes the file, which
// Windows refuses for far more holders than a read.
type touch struct {
	side    plan.Side
	path    string
	removes bool
}

// held asks whether another program holds the file in a way that stops what
// the action does to it.
func (w touch) held(ends Ends) bool {
	full, ok := LocalPath(ends.side(w.side), w.path)
	if !ok {
		return false
	}
	if w.removes {
		return lockprobe.Pinned(full)
	}
	return lockprobe.Busy(full)
}

// refused opens a local file the action reads and returns the error when that
// is not permitted. macOS copies between local folders with copyfile, which
// reports such a file as "errno -1" and so hides why it failed.
func (w touch) refused(ends Ends) error {
	full, ok := LocalPath(ends.side(w.side), w.path)
	if !ok || w.removes {
		return nil
	}
	f, err := os.Open(full)
	if err == nil {
		f.Close()
		return nil
	}
	if errors.Is(err, os.ErrPermission) {
		return err
	}
	return nil
}

// wantsToTouch lists the existing files an action needs to get at, so a lock on
// any of them is found before the action starts. A conflict touches a file on
// each side, and a lock on either would stop it partway through.
func wantsToTouch(act plan.Action) []touch {
	switch act.Kind {
	case plan.Copy, plan.Relocate:
		if act.SrcPath == "" {
			return nil
		}
		// A relocation removes its source once the copy has landed.
		return []touch{{act.Src, act.SrcPath, act.Kind == plan.Relocate}}

	case plan.Move:
		// A rename is applied on the destination side, to the old name.
		if act.OldDstPath == "" {
			return nil
		}
		return []touch{{act.Dst, act.OldDstPath, true}}

	case plan.Delete:
		// A path gone from both sides only has its record cleared.
		if act.DstPath == "" || (act.LeftNow == nil && act.RightNow == nil) {
			return nil
		}
		return []touch{{act.Dst, act.DstPath, true}}

	case plan.Conflict:
		var out []touch
		if act.LeftNow != nil {
			out = append(out, touch{side: plan.Left, path: act.LeftNow.Path})
		}
		if act.RightNow != nil {
			out = append(out, touch{side: plan.Right, path: act.RightNow.Path})
		}
		return out
	}
	return nil
}

// couldHaveLocked lists the files a failed action might have been stopped by:
// wantsToTouch plus the destination, which is only probed once the attempt has
// failed. rclone renames a temporary file onto the destination, and Windows
// refuses that for a held file with a plain access denial, which a permission
// problem also produces, so the file has to be asked directly.
func couldHaveLocked(act plan.Action) []touch {
	out := wantsToTouch(act)
	if act.DstPath == "" {
		return out
	}
	switch act.Kind {
	case plan.Copy, plan.Move, plan.Relocate:
		return append(out, touch{act.Dst, act.DstPath, true})
	}
	return out
}

// whyFailed turns a failed operation into the reason the run writes down: a
// file held open by another program, a checksum the job insisted on and could
// not get, or an ordinary failure in the backend's own words.
//
// A lock shows either in the error number, which misses the rename of a
// temporary file, or by probing the suspects once the operation has failed.
// what names the operation for the sentence, and ordinary is the reason code
// to fall back on.
func whyFailed(ends Ends, suspects []touch, what, ordinary string, err error) plan.Reason {
	var unver *UnverifiedError
	if errors.As(err, &unver) {
		return plan.Because("unverified", "what", what, "side", unver.Side.String())
	}
	var changed *changedError
	if errors.As(err, &changed) {
		return plan.Because("changedDuring", "side", changed.Side.String())
	}
	var through *scan.LinkError
	if errors.As(err, &through) {
		return plan.Because("linkInWay", "folder", through.Folder)
	}
	for _, s := range suspects {
		if s.held(ends) {
			return plan.Because("heldOpenDuring", "what", what, "side", s.side.String(), "error", err.Error())
		}
	}
	if lockprobe.WasBusy(err) {
		// The lock has since been released, as around a document being saved,
		// so no side is known.
		return plan.Because("heldOpenDuring", "what", what, "error", err.Error())
	}
	if cloudOnly(err) {
		return plan.Because("cloudOnly", "what", what, "error", err.Error())
	}
	for _, s := range suspects {
		if denial := s.refused(ends); denial != nil {
			return failed(ordinary, what, denial)
		}
	}
	return failed(ordinary, what, err)
}

// failed is the reason for err under code. The kind of failure goes beside the
// system's words, which Windows gives in the system's language.
func failed(code, what string, err error) plan.Reason {
	if f := failure.OfError(err); f != nil {
		return plan.Because(code, "what", what, "error", err.Error(), "failure", f.Code)
	}
	return plan.Because(code, "what", what, "error", err.Error())
}

// LocalPath maps an rclone object back to a real filesystem path, for the local
// backend only; an empty remote gives the side's own folder. On Windows Root()
// returns the extended-length prefix with forward slashes, "//?/C:/...", and
// filepath.Join cleans it back into the backslash form Win32 accepts.
func LocalPath(f fs.Fs, remote string) (string, bool) {
	if f == nil || f.Name() != "local" {
		return "", false
	}
	return filepath.Join(f.Root(), filepath.FromSlash(remote)), true
}

// worthRepeating asks rclone whether an error is transient. ShouldRetry knows
// timeouts, resets and the HTTP codes that mean later; IsRetryError catches the
// marker a backend puts on an error itself. Neither says yes to a permission
// error or a full disk.
func worthRepeating(err error) bool {
	return fserrors.ShouldRetry(err) || fserrors.IsRetryError(err)
}

// retryPause is the first gap retrying leaves, and each later one is wider.
var retryPause = 2 * time.Second

// retrying runs a transfer up to three times with a widening gap while the
// error is worth repeating, so a network that drops for two seconds does not
// fail the file. A cancelled run stops during the wait. A step made again
// once a lost connection is back tries once, since the link paces those.
func retrying(ctx context.Context, what func() error) error {
	attempts := 3
	if tryingOnce(ctx) {
		attempts = 1
	}
	var err error
	for attempt := 1; ; attempt++ {
		err = what()
		if err == nil || attempt == attempts || !worthRepeating(err) {
			return err
		}
		pause := time.Duration(attempt) * retryPause
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(pause):
		}
	}
}

// copyFile is operations.CopyFile that neither a stop nor a dead connection
// waits out. Once the bytes are across, rclone compares checksums, and an
// SFTP host reads the whole file for its own. A copy left behind ends in
// rclone's partial name or in the real one, and either is what the next run
// finds and compares. A copy whose bytes stop moving is given up as stalled,
// as watched describes.
//
// A job carrying metadata sets each file's owner where the destination lets it.
// rclone leaves out an owner a user other than root may not set, but Flatpak's
// sandbox shows every user and group it does not map as one it then refuses,
// and a drive without owners refuses them too. The file is sent again without
// its owner rather than left behind.
func copyFile(ctx context.Context, dst, src fs.Fs, dstPath, srcPath string) error {
	send := func(ctx context.Context) error {
		return watched(ctx, dst, src, srcPath, func(ctx context.Context) error {
			_, err := detach.Until(ctx, func() (struct{}, error) {
				return struct{}{}, operations.CopyFile(ctx, dst, src, dstPath, srcPath)
			})
			return err
		})
	}
	err := send(ctx)
	if ownerRefused(err) {
		err = send(withoutOwner(ctx))
	}
	if err == nil {
		mediastore.Changed(dst, dstPath)
	}
	return err
}

// ownerRefused reports whether a copy failed because the destination would not
// take the file's owner.
func ownerRefused(err error) bool {
	var pe *os.PathError
	return errors.As(err, &pe) && strings.Contains(pe.Op, "chown")
}

// withoutOwner has rclone leave the owner and group of what it writes as the
// destination makes them, which is what -1 means to chown.
func withoutOwner(ctx context.Context) context.Context {
	ctx, ci := fs.AddConfig(ctx)
	ci.MetadataSet = fs.Metadata{"uid": "-1", "gid": "-1"}
	return ctx
}

// sendFile copies a file onto a destination that held over when it was
// scanned. Over a file of the same size rclone may only set the modification
// time, which OpenCloud accepts and ignores, so the time is read back and the
// content sent when it did not take.
func sendFile(ctx context.Context, dst, src fs.Fs, dstPath, srcPath string, sent, over *scan.Entry) error {
	if over != nil {
		if err := unlockForReplace(dst, dstPath); err != nil {
			return err
		}
	}
	if err := copyFile(ctx, dst, src, dstPath, srcPath); err != nil {
		return err
	}
	if sent == nil || over == nil || sent.Size != over.Size || fs.GetConfig(ctx).IgnoreTimes {
		return nil
	}
	obj, err := dst.NewObject(ctx, dstPath)
	if err != nil {
		return err
	}
	there := plan.Facts{Size: obj.Size(), Mod: obj.ModTime(ctx)}
	if plan.Same(there, plan.Facts{Size: sent.Size, Mod: sent.Mod}, dst.Precision()) {
		return nil
	}
	ctx, ci := fs.AddConfig(ctx)
	ci.IgnoreTimes = true
	return copyFile(ctx, dst, src, dstPath, srcPath)
}

// makeWay clears a copy's name on the destination of the file it held, and
// returns what the copy will still replace. A failure to keep the old content
// stops the copy, since the promise is that it is kept before the new content
// lands.
func makeWay(ctx context.Context, dst fs.Fs, act plan.Action, over *scan.Entry, runID string, opt plan.Options, t *tally) (*scan.Entry, error) {
	done := progressOf(ctx)
	aside := act.Aside && over != nil
	if !done.clear.made(ctx, dst, act.DstPath) {
		if _, err := asScanned(ctx, dst, act.Dst, act.DstPath, over, opt); err != nil {
			return nil, err
		}
		done.clear.tried = true
		if aside {
			if err := trash.Move(ctx, dst, conflictName(over.Path, act.Dst, runID), over.Path); err != nil {
				return nil, err
			}
		} else if err := keepVersion(ctx, dst, act.DstPath, runID); err != nil {
			return nil, err
		}
	}
	if !aside {
		return over, nil
	}
	if !done.asideLogged {
		done.asideLogged = true
		t.logged(Entry{Kind: "move", Side: act.Dst.String(), Path: conflictName(over.Path, act.Dst, runID), Note: over.Path, Size: over.Size})
	}
	return nil, nil
}

func one(ctx context.Context, ends Ends, rec recorder, act plan.Action, runID string, opt plan.Options, t *tally) error {
	switch act.Kind {
	case plan.Copy:
		src, dst := ends.side(act.Src), ends.side(act.Dst)
		from, over := act.RightNow, act.LeftNow
		if act.Dst == plan.Right {
			from, over = act.LeftNow, act.RightNow
		}
		done := progressOf(ctx)
		if !done.landed {
			over, err := makeWay(ctx, dst, act, over, runID, opt, t)
			if err != nil {
				return err
			}
			if err := retrying(ctx, func() error {
				return sendFile(again(ctx, act, opt), dst, src, act.DstPath, act.SrcPath, from, over)
			}); err != nil {
				return sourceTrouble(ctx, src, act, opt, err)
			}
			done.landed = true
			t.count(func(r *Result) { r.Copied++ })
			// The source's size is what was just written.
			t.sized("copy", act.DstPath, act.Dst.String(), replacing(over), sizeOf(from))
		}
		left, right := act.Names()
		return rec.settle(ctx, act.Path, left, right, true)

	case plan.Relocate:
		// A copy, and then the source's own file goes. The removal is only
		// reached after the copy succeeded, which a Copy followed by a Delete
		// in the action list could not guarantee.
		src, dst := ends.side(act.Src), ends.side(act.Dst)
		sent, over := act.RightNow, act.LeftNow
		if act.Dst == plan.Right {
			sent, over = act.LeftNow, act.RightNow
		}
		done := progressOf(ctx)
		if act.Arrived && act.Unproven {
			if !done.compared {
				same, err := arrivedWhole(ctx, src, dst, act, sent, over, opt)
				if err != nil {
					return err
				}
				done.compared, done.differs = true, !same
				if !same {
					t.lengthen()
				}
			}
			if done.differs {
				act.Arrived, act.Aside = false, true
			}
		}
		if act.Arrived {
			if !done.discarded {
				if !done.discard.made(ctx, src, act.SrcPath) {
					if _, err := asScanned(ctx, dst, act.Dst, act.DstPath, over, opt); err != nil {
						return err
					}
					if err := t.twoFolders(ctx, ends, act); err != nil {
						return err
					}
					// Nothing reads the source on the way, so this is the only
					// check that it still holds what the destination holds.
					obj, err := asScanned(ctx, src, act.Src, act.SrcPath, sent, opt)
					if err != nil {
						return err
					}
					done.discard.tried = true
					if err := discard(ctx, src, obj, runID); err != nil {
						return err
					}
				}
				done.discarded = true
				t.count(func(r *Result) { r.Moved++ })
				t.sized("move", act.SrcPath, act.Src.String(), NoteRelocated, sent.Size)
			}
			left, right := act.Names()
			return rec.settle(ctx, act.Path, left, right, true)
		}
		if !done.landed {
			over, err := makeWay(ctx, dst, act, over, runID, opt, t)
			if err != nil {
				return err
			}
			if err := retrying(ctx, func() error {
				return sendFile(again(ctx, act, opt), dst, src, act.DstPath, act.SrcPath, sent, over)
			}); err != nil {
				return sourceTrouble(ctx, src, act, opt, err)
			}
			done.landed = true
			t.count(func(r *Result) { r.Copied++ })
			t.sized("copy", act.DstPath, act.Dst.String(), replacing(over), sizeOf(sent))
		}

		// Into the source side's own bin, like every other removal.
		left, right := act.Names()
		if sent != nil && !done.discarded {
			if !done.discard.made(ctx, src, act.SrcPath) {
				// Settling lets go of a pair a side no longer holds, so the
				// copy has to be seen first.
				if _, err := reread(ctx, dst, act.DstPath); err != nil {
					return fmt.Errorf("re-read %q on the %s: %w", act.DstPath, act.Dst, err)
				}
				if err := rec.settle(ctx, act.Path, left, right, true); err != nil {
					return err
				}
				obj, err := asScanned(ctx, src, act.Src, act.SrcPath, sent, opt)
				if err != nil {
					return err
				}
				done.discard.tried = true
				if err := discard(ctx, src, obj, runID); err != nil {
					return err
				}
			}
			done.discarded = true
			t.count(func(r *Result) { r.Moved++ })
			t.sized("move", act.SrcPath, act.Src.String(), NoteRelocated, sent.Size)
		}
		return rec.settle(ctx, act.Path, left, right, true)

	case plan.Move:
		dst := ends.side(act.Dst)
		// The file stands under its new name only on the side it was renamed
		// on; here it was still under the old one until the move.
		renamed, there := act.RightNow, act.LeftNow
		if act.Dst == plan.Right {
			renamed, there = act.LeftNow, act.RightNow
		}
		done := progressOf(ctx)
		if !done.landed {
			if !done.clear.made(ctx, dst, act.OldDstPath) {
				// MoveFile replaces whatever holds the new name. A side that
				// ignores case finds the file itself there when only the case
				// changes.
				var target fs.Object
				known := false
				obj, err := asScanned(ctx, dst, act.Dst, act.DstPath, there, opt)
				if err != nil && there == nil && strings.EqualFold(act.DstPath, act.OldDstPath) {
					obj, err = asScanned(ctx, dst, act.Dst, act.DstPath, act.OldDstNow, opt)
				}
				if err != nil {
					return err
				}
				if !strings.EqualFold(act.DstPath, act.OldDstPath) {
					target, known = obj, true
				}
				done.clear.tried = true
				tries := 0
				if err := retrying(ctx, func() error {
					tries++
					if known && tries == 1 {
						return trash.MoveKnown(ctx, dst, target, act.DstPath, act.OldDstPath)
					}
					return trash.Move(ctx, dst, act.DstPath, act.OldDstPath)
				}); err != nil {
					return err
				}
			}
			done.landed = true
			t.count(func(r *Result) { r.Moved++ })
			t.sized("move", act.DstPath, act.Dst.String(), act.OldDstPath, sizeOf(renamed))
		}
		if err := rec.db.Forget(ctx, pathid.Key(act.OldDstPath, opt.FoldCase)); err != nil {
			return err
		}
		seen := [2]*scan.Entry{act.LeftNow, act.RightNow}
		seen[act.Dst] = act.OldDstNow
		left, right := act.Names()
		return rec.settleSeen(ctx, act.Path, left, right, seen)

	case plan.Delete:
		// With no file on the destination nothing is destroyed; only the
		// record goes.
		live := act.LeftNow
		if act.Dst == plan.Right {
			live = act.RightNow
		}
		if live == nil {
			if err := rec.db.Forget(ctx, act.Path); err != nil {
				return err
			}
			t.passed(spelled(act))
			return nil
		}
		dst, done := ends.side(act.Dst), progressOf(ctx)
		if !done.clear.made(ctx, dst, live.Path) {
			obj, err := asScanned(ctx, dst, act.Dst, live.Path, live, opt)
			if err != nil {
				return err
			}
			done.clear.tried = true
			if err := discard(ctx, dst, obj, runID); err != nil {
				return err
			}
		}
		t.count(func(r *Result) { r.Trashed++ })
		binned := ""
		if trashKept(ctx) {
			binned = NoteBin
		}
		t.sized("trash", live.Path, act.Dst.String(), binned, live.Size)
		return rec.db.Forget(ctx, act.Path)

	case plan.Conflict:
		t.count(func(r *Result) {
			r.Conflicts++
			if act.Resolve == plan.KeepBoth {
				r.Undecided++
			}
		})
		// Record what was decided, since on a scheduled run nobody chose.
		t.began("conflict", spelled(act), act.Resolve.String())
		if err := resolveConflict(ctx, ends, rec, act, runID, opt); err != nil {
			return err
		}
		t.passed(spelled(act))
		return nil
	}
	return fmt.Errorf("unknown action kind %v", act.Kind)
}

// arrivedWhole reads both files of a pair that only size and time call the same
// and reports whether they are, once both are still what the scan saw.
func arrivedWhole(ctx context.Context, src, dst fs.Fs, act plan.Action, sent, over *scan.Entry, opt plan.Options) (bool, error) {
	there, err := asScanned(ctx, dst, act.Dst, act.DstPath, over, opt)
	if err != nil {
		return false, err
	}
	have, err := asScanned(ctx, src, act.Src, act.SrcPath, sent, opt)
	if err != nil {
		return false, err
	}
	return detach.Until(ctx, func() (bool, error) { return operations.CheckIdenticalDownload(ctx, have, there) })
}

// again makes a copy send the content even where the destination holds a file
// of the same size and time. The two can match on both and still differ where a
// copy left the file behind while its source was written to, and where the job
// goes by something else than the time.
func again(ctx context.Context, act plan.Action, opt plan.Options) context.Context {
	if opt.CompareBy == plan.CompareAuto && (act.Prev == nil || !act.Prev.InFlux) {
		return ctx
	}
	ctx, ci := fs.AddConfig(ctx)
	ci.IgnoreTimes = true
	return ctx
}

// sourceTrouble tells a copy that failed because of its source from one that
// failed for any other reason. Only a source that is really gone counts as
// vanished, so a destination that refused the file stays a failure.
func sourceTrouble(ctx context.Context, src fs.Fs, act plan.Action, opt plan.Options, err error) error {
	now, statErr := src.NewObject(ctx, act.SrcPath)
	if errors.Is(statErr, fs.ErrorObjectNotFound) {
		return &vanishedError{Path: act.SrcPath, Side: act.Src}
	}
	// The local backend says so in words only; see local.go's Update.
	if strings.Contains(err.Error(), "source file is being updated") {
		details, facts := whileRead(err)
		return &inFluxError{Path: act.Path, Details: details, Facts: facts}
	}
	// rclone compares the copy with its source once the bytes are across, and
	// a source written to after its last read no longer matches the copy.
	// Only a source that changed since the scan is in flux: one that did not
	// was corrupted on the way.
	if statErr == nil && strings.Contains(err.Error(), "corrupted on transfer") {
		seen := act.LeftNow
		if act.Src == plan.Right {
			seen = act.RightNow
		}
		if details, facts := sinceScan(ctx, seen, now, opt.Window(0, src)); details != "" {
			return &inFluxError{Path: act.Path, Details: details, Facts: facts}
		}
	}
	return err
}

// changedError means a side no longer holds what the scan found there. Acting
// on the scan would overwrite or throw away a change made while the run was
// going, so the file is left for the next run, which sees the change.
type changedError struct {
	Path string
	Side plan.Side
}

func (e *changedError) Error() string {
	return fmt.Sprintf("%q changed on the %s side since the scan", e.Path, e.Side)
}

// asScanned returns the object a side holds at remote, or a changedError when
// that is not what the scan saw: a different size or time, a file that has
// gone, or one that appeared where the scan found none. A job that goes by the
// content also compares the checksum, where the side keeps one.
func asScanned(ctx context.Context, f fs.Fs, side plan.Side, remote string, seen *scan.Entry, opt plan.Options) (fs.Object, error) {
	obj, err := f.NewObject(ctx, remote)
	if errors.Is(err, fs.ErrorObjectNotFound) {
		if seen == nil {
			return nil, nil
		}
		return nil, &changedError{Path: remote, Side: side}
	}
	if err != nil {
		return nil, err
	}
	if seen == nil {
		return nil, &changedError{Path: remote, Side: side}
	}
	was := plan.Facts{Size: seen.Size, Mod: seen.Mod}
	there := plan.Facts{Size: obj.Size(), Mod: obj.ModTime(ctx)}
	if opt.CompareBy == plan.CompareContent {
		was.Hash = seen.CheapHash(ctx)
		there.Hash, _ = hashOf(ctx, obj, false)
	}
	if !plan.Same(there, was, opt.Window(opt.ModWindow, f)) {
		return nil, &changedError{Path: remote, Side: side}
	}
	return obj, nil
}

// replacing is the note for a copy onto a side that already held the file.
func replacing(there *scan.Entry) string {
	if there == nil {
		return ""
	}
	return NoteReplaced
}

// discard gets rid of an object: into the side's own trash, or outright when
// the job keeps none, in which case the reserved folder is never created.
//
// The trash lives inside the synced tree under a reserved prefix the scanner
// skips, because an S3 bucket or an SFTP export often has no outside. Deletions
// and a conflict's losing version both come through here, so they answer the
// question the same way.
func discard(ctx context.Context, f fs.Fs, obj fs.Object, runID string) error {
	if !trashKept(ctx) {
		err := operations.DeleteFile(ctx, obj)
		if err == nil {
			mediastore.Changed(f, obj.Remote())
		}
		return err
	}
	dst := path.Join(scan.TrashDir, runID, obj.Remote())
	return trash.Move(ctx, f, dst, obj.Remote())
}

// isNextcloud reports whether a side is a WebDAV remote configured for
// Nextcloud. Its server keeps the previous bytes of an overwritten file as a
// version, so a resolved conflict's loser needs no copy in our own trash.
func isNextcloud(f fs.Fs) bool {
	nc, ok := f.(interface{ IsNextcloud() bool })
	return ok && nc.IsNextcloud()
}

// resolveConflict keeps both versions and leaves the two sides identical. The
// newer file keeps the plain name and the older one is kept beside it under a
// name that says where it came from. That can pick the wrong file, but it
// destroys nothing and converges, where refusing to resolve would report the
// same conflict for ever.
func resolveConflict(ctx context.Context, ends Ends, rec recorder, act plan.Action, runID string, opt plan.Options) error {
	steps, err := conflictSteps(ends, act, runID, opt)
	if err != nil {
		return err
	}
	// Kept before the first step, so a version set aside by a run that then
	// broke off is still a conflict somebody can decide.
	losingKey := pathid.Key(steps[0].losingName, opt.FoldCase)
	if losingKey != "" {
		if err := rec.db.SetAside(ctx, losingKey, act.Reason.Code); err != nil {
			return err
		}
	}
	for _, s := range steps {
		if err := s.do(ctx); err != nil {
			return fmt.Errorf("%s: %w", s.what, err)
		}
	}

	last := steps[len(steps)-1]
	if err := rec.settle(ctx, act.Path, last.plainName, last.plainName, false); err != nil {
		return err
	}
	if losingKey == "" {
		// A chosen resolution leaves one file. A row for a file that is not
		// there would read as a deletion on the next run.
		return nil
	}
	return rec.settle(ctx, losingKey, last.losingName, last.losingName, false)
}

// conflictStep is one filesystem operation of a conflict resolution, named so
// that a failure can say which half of the manoeuvre it died in.
type conflictStep struct {
	what string
	do   func(context.Context) error

	plainName  string
	losingName string
}

// conflictSteps builds the resolution as an ordered list, because a run can die
// between any two steps and every prefix has to leave a tree the next run can
// recover from.
//
// The recovery comes from the decision table: a crash after the first step
// leaves "deleted on one side, edited on the other", which restores the file.
// Copying the losing version across before setting it aside would leave the
// plain name contested and cost an extra round to converge.
func conflictSteps(ends Ends, act plan.Action, runID string, opt plan.Options) ([]conflictStep, error) {
	if act.LeftNow == nil || act.RightNow == nil {
		return nil, fmt.Errorf("conflict without both sides present")
	}

	if act.Resolve != plan.KeepBoth {
		return chosenSteps(ends, act, runID, opt)
	}

	winner, loser := plan.Left, plan.Right
	winnerPath, loserPath := act.LeftNow.Path, act.RightNow.Path
	if act.RightNow.Mod.After(act.LeftNow.Mod) {
		winner, loser = plan.Right, plan.Left
		winnerPath, loserPath = act.RightNow.Path, act.LeftNow.Path
	}
	winnerFs, loserFs := ends.side(winner), ends.side(loser)
	losing := conflictName(loserPath, loser, runID)

	step := func(what string, fn func(context.Context) error) conflictStep {
		return conflictStep{what: what, do: fn, plainName: winnerPath, losingName: losing}
	}

	return []conflictStep{
		// 1. Set the losing version aside on its own side. This frees the plain
		//    name, which matters when the two sides spell it differently:
		//    leaving both spellings behind would manufacture a name collision.
		step(fmt.Sprintf("set the %s version aside", loser), func(ctx context.Context) error {
			return trash.Move(ctx, loserFs, losing, loserPath)
		}),
		// 2. Give the other side a copy of it, so neither version lives on one
		//    side only.
		step(fmt.Sprintf("copy the %s version to the %s side", loser, winner), func(ctx context.Context) error {
			return copyFile(ctx, winnerFs, loserFs, losing, losing)
		}),
		// 3. The surviving version fills the plain name on both sides. A file
		//    saved there meanwhile is a third version, for the next run.
		step(fmt.Sprintf("copy the %s version to the %s side", winner, loser), func(ctx context.Context) error {
			if _, err := asScanned(ctx, loserFs, loser, winnerPath, nil, opt); err != nil {
				return err
			}
			return copyFile(ctx, loserFs, winnerFs, winnerPath, winnerPath)
		}),
	}, nil
}

// chosenSteps resolves a conflict the way a person asked for rather than by
// modification time. The losing version goes to the trash, so a click on the
// wrong row can be undone. The order is safe for the same reason as in
// conflictSteps.
func chosenSteps(ends Ends, act plan.Action, runID string, opt plan.Options) ([]conflictStep, error) {
	winner, loser := plan.Left, plan.Right
	if act.Resolve == plan.KeepRight {
		winner, loser = plan.Right, plan.Left
	}
	winnerNow, loserNow := act.LeftNow, act.RightNow
	if winner == plan.Right {
		winnerNow, loserNow = act.RightNow, act.LeftNow
	}
	winnerFs, loserFs := ends.side(winner), ends.side(loser)

	step := func(what string, fn func(context.Context) error) conflictStep {
		// No losing name: nothing is left beside the file, so there is no
		// second record to write.
		return conflictStep{what: what, do: fn, plainName: winnerNow.Path}
	}

	return []conflictStep{
		step(fmt.Sprintf("get rid of the %s version", loser), func(ctx context.Context) error {
			// The person decided about the version they were shown, not
			// about an edit made since.
			obj, err := asScanned(ctx, loserFs, loser, loserNow.Path, loserNow, opt)
			if err != nil {
				return err
			}
			// Nextcloud already versions what a copy overwrites, so binning the
			// loser here would only add a delete and a create to its activity.
			// A loser spelled differently still has to go, or both names stay.
			if isNextcloud(loserFs) && loserNow.Path == winnerNow.Path {
				return nil
			}
			return discard(ctx, loserFs, obj, runID)
		}),
		step(fmt.Sprintf("copy the %s version over", winner), func(ctx context.Context) error {
			if !isNextcloud(loserFs) {
				if _, err := asScanned(ctx, loserFs, loser, winnerNow.Path, nil, opt); err != nil {
					return err
				}
			}
			return copyFile(ctx, loserFs, winnerFs, winnerNow.Path, winnerNow.Path)
		}),
	}, nil
}

// conflictName builds the name the losing version is kept under. The timestamp
// keeps repeated conflicts on one file from overwriting each other.
func conflictName(p string, side plan.Side, runID string) string {
	dir, base := path.Split(p)
	ext := path.Ext(base)
	stem := strings.TrimSuffix(base, ext)
	return path.Join(dir, fmt.Sprintf("%s.conflict-%s-%s%s", stem, side, runID, ext))
}

// recorder writes state rows, and only for paths where both sides really do
// hold the same file.
type recorder struct {
	ends   Ends
	db     *state.DB
	opt    plan.Options
	verify Verify

	// observe gets a line into the run's list without handing the recorder
	// the counters. It may be nil.
	observe func(kind, path, side, note string)
}

func (r recorder) say(kind, path, side, note string) {
	if r.observe != nil {
		r.observe(kind, path, side, note)
	}
}

// settleSeen is settle for a pair the step did not send, given what the scan saw
// on each side (nil leaves a side unchecked). A disagreement where a side no
// longer holds what the scan saw is an edit made during the run, not a fault of
// the engine, so the pair is left for the next run instead of stopping this one.
func (r recorder) settleSeen(ctx context.Context, key, leftPath, rightPath string, seen [2]*scan.Entry) error {
	err := r.agree(ctx, key, leftPath, rightPath, false, seen)
	var dis *DisagreementError
	if !errors.As(err, &dis) {
		return err
	}
	paths := [2]string{leftPath, rightPath}
	for _, side := range []plan.Side{plan.Left, plan.Right} {
		if seen[side] == nil {
			continue
		}
		var changed *changedError
		if _, why := asScanned(ctx, r.ends.side(side), side, paths[side], seen[side], r.opt); errors.As(why, &changed) {
			return changed
		}
	}
	return err
}

// freshSide is one side's facts from a second listing of the folders that
// hold pairs waiting to be recorded. broke maps a folder to its listing
// failure, so a folder the backend refused falls back to the per-file re-read
// instead of reading the refusal as an empty folder.
type freshSide struct {
	facts map[string]map[string]plan.Facts
	broke map[string]error
}

// freshEligible reports whether a pair the scan saw on both sides can be
// recorded against the fresh listing alone. A job that insists on checksums
// does not take any listing's word, so its pairs go back to the re-read.
func (r recorder) freshEligible(act plan.Action) bool {
	return act.LeftNow != nil && act.RightNow != nil && !r.verify.RequireChecksum
}

// freshen lists, per folder, the folders holding pairs the scan saw on both
// sides, so recording can check freshness with one listing per folder instead
// of a lookup per file on both sides. Facts carry size and modification time
// alone: hashes would read every file again, and the scan just compared this
// pair's content, so only what the listing itself holds can have changed.
func (r recorder) freshen(ctx context.Context, acts []plan.Action) [2]*freshSide {
	dirs := [2]map[string]bool{{}, {}}
	for _, act := range acts {
		if !r.freshEligible(act) {
			continue
		}
		left, right := act.Names()
		// A seeded side's directory etag already proved the subtree unchanged
		// at scan time. Re-listing that side here would spend exactly the
		// requests the incremental scan was meant to save; the other side, if
		// it was listed in full, still needs its fresh check. Decided per side
		// so a local-against-Nextcloud job skips only the Nextcloud listing.
		if !act.LeftNow.Seeded {
			dirs[plan.Left][path.Dir(left)] = true
		}
		if !act.RightNow.Seeded {
			dirs[plan.Right][path.Dir(right)] = true
		}
	}
	out := [2]*freshSide{
		{facts: map[string]map[string]plan.Facts{}, broke: map[string]error{}},
		{facts: map[string]map[string]plan.Facts{}, broke: map[string]error{}},
	}
	for _, side := range []plan.Side{plan.Left, plan.Right} {
		f := r.ends.side(side)
		for dir := range dirs[side] {
			entries, err := f.List(ctx, dir)
			if err != nil {
				out[side].broke[dir] = err
				continue
			}
			files := map[string]plan.Facts{}
			for _, entry := range entries {
				obj, ok := entry.(fs.Object)
				if !ok {
					continue
				}
				files[path.Clean(obj.Remote())] = plan.Facts{Size: obj.Size(), Mod: obj.ModTime(ctx)}
			}
			out[side].facts[dir] = files
		}
	}
	return out
}

// freshBroken reports whether a side that must be re-read could not be listed
// or was never listed, so the pair falls back to the per-file re-read. A side
// whose scan row was seeded is exempt: its etag already vouched for the
// subtree, so freshen did not list it and there is nothing to be broken there.
func freshBroken(fresh [2]*freshSide, leftPath, rightPath string, leftSeeded, rightSeeded bool) bool {
	for _, part := range []struct {
		side   *freshSide
		dir    string
		seeded bool
	}{
		{fresh[plan.Left], path.Dir(leftPath), leftSeeded},
		{fresh[plan.Right], path.Dir(rightPath), rightSeeded},
	} {
		if part.seeded {
			continue
		}
		if err, failed := part.side.broke[part.dir]; failed && err != nil {
			return true
		}
		if _, covered := part.side.facts[part.dir]; !covered {
			return true
		}
	}
	return false
}

// settleScanned records a pair the scan already saw on both sides, against a
// fresh listing of its folders (see freshen). The scan decided the pair
// agrees, but its listing was taken before the run went to work, so the sides
// are listed once more, folder by folder, and the row describes what they
// hold now: a pair edited while the run was going is left for the next run,
// and one that lost a side drops its record, as the re-read decides. A folder
// the backend refused, a pair the scan did not see on both sides, and a job
// that insists on checksums go back to the per-file re-read.
func (r recorder) settleScanned(ctx context.Context, act plan.Action, fresh [2]*freshSide) error {
	leftPath, rightPath := act.Names()
	// A pair the scan did not see on both sides has a nil Now and goes straight
	// to the re-read below; only read Seeded once both rows exist.
	if !r.freshEligible(act) {
		return r.settleSeen(ctx, act.Path, leftPath, rightPath, [2]*scan.Entry{act.LeftNow, act.RightNow})
	}
	leftSeeded, rightSeeded := act.LeftNow.Seeded, act.RightNow.Seeded
	if leftSeeded && rightSeeded {
		// Both rows came from the last run under unchanged directory etags, so
		// the state row already holds exactly these facts and AgreedAt must not
		// move: refreshing it would make a file that has not changed look newly
		// agreed. freshen skipped both sides, so there is no fresh data to use.
		// The caller has already counted this pair as passed.
		return nil
	}
	if freshBroken(fresh, leftPath, rightPath, leftSeeded, rightSeeded) {
		return r.settleSeen(ctx, act.Path, leftPath, rightPath, [2]*scan.Entry{act.LeftNow, act.RightNow})
	}
	// A seeded side's facts come from the scan row its etag vouched for; the
	// other side's come from the fresh listing. Either way facts are size and
	// modification time alone — hashes would read the file again.
	lf, leftThere := fresh[plan.Left].facts[path.Dir(leftPath)][leftPath]
	if leftSeeded {
		lf, leftThere = plan.Facts{Size: act.LeftNow.Size, Mod: act.LeftNow.Mod}, true
	}
	rf, rightThere := fresh[plan.Right].facts[path.Dir(rightPath)][rightPath]
	if rightSeeded {
		rf, rightThere = plan.Facts{Size: act.RightNow.Size, Mod: act.RightNow.Mod}, true
	}
	if !leftThere || !rightThere {
		return r.db.Forget(ctx, act.Path)
	}
	window := plan.Across(r.opt.ModWindow, r.ends.Left, r.ends.Right)
	if !plan.Same(plan.Facts{Size: lf.Size, Mod: lf.Mod}, plan.Facts{Size: rf.Size, Mod: rf.Mod}, window) {
		// A side that no longer holds what the scan found there was edited
		// while the run was going, and acting on the scan would overwrite or
		// throw that change away.
		seen := [2]*scan.Entry{act.LeftNow, act.RightNow}
		paths := [2]string{leftPath, rightPath}
		for _, side := range []plan.Side{plan.Left, plan.Right} {
			here := lf
			if side == plan.Right {
				here = rf
			}
			there := plan.Facts{Size: seen[side].Size, Mod: seen[side].Mod}
			if !plan.Same(here, there, max(window, r.ends.side(side).Precision())) {
				return &changedError{Path: paths[side], Side: side}
			}
		}
		// Both sides moved off what the scan saw and still disagree with
		// each other: judge them on the objects themselves.
		return r.settleSeen(ctx, act.Path, leftPath, rightPath, seen)
	}
	return r.db.Put(ctx, state.Entry{
		Path:      act.Path,
		LeftPath:  leftPath,
		RightPath: rightPath,
		LeftSize:  lf.Size,
		LeftMod:   lf.Mod,
		LeftHash:  act.LeftNow.CheapHash(ctx),
		RightSize: rf.Size,
		RightMod:  rf.Mod,
		RightHash: act.RightNow.CheapHash(ctx),
		AgreedAt:  time.Now().UTC(),
	})
}

// settle re-reads a path on both sides and stores it as the new agreement.
//
// Assuming the destination matches the source would be cheaper, but a backend
// that rounds modification times or rewrites a name would then leave a row
// describing something that is not there. The equality check must stay: a row
// for a pair that does not agree would make every later run see no change, so
// the run fails loudly instead.
//
// With a checksum from both sides the check compares content; without one it
// falls back to size and modification time, which is weaker and is reported,
// and a job can refuse it; see Verify.
func (r recorder) settle(ctx context.Context, key, leftPath, rightPath string, sent bool) error {
	return r.agree(ctx, key, leftPath, rightPath, sent, [2]*scan.Entry{})
}

// agree is settle for a pair the scan may have read already, as seen.
func (r recorder) agree(ctx context.Context, key, leftPath, rightPath string, sent bool, seen [2]*scan.Entry) error {
	left, lErr := reread(ctx, r.ends.Left, leftPath)
	right, rErr := reread(ctx, r.ends.Right, rightPath)

	// Only a file that is really not there drops the record. Dropping it
	// because a stat failed would make the next run treat a file it had just
	// copied as new.
	if errors.Is(lErr, fs.ErrorObjectNotFound) || errors.Is(rErr, fs.ErrorObjectNotFound) {
		return r.db.Forget(ctx, key)
	}
	if lErr != nil {
		return fmt.Errorf("re-read %q on the left: %w", leftPath, lErr)
	}
	if rErr != nil {
		return fmt.Errorf("re-read %q on the right: %w", rightPath, rErr)
	}

	// The two may be different files, and a job that goes by the name keeps both.
	if r.opt.CompareBy == plan.CompareName && !sent {
		return r.db.Put(ctx, state.Entry{
			Path:      key,
			LeftPath:  leftPath,
			RightPath: rightPath,
			LeftSize:  left.Size(),
			LeftMod:   left.ModTime(ctx),
			RightSize: right.Size(),
			RightMod:  right.ModTime(ctx),
			NameOnly:  true,
		})
	}

	window := plan.Across(r.opt.ModWindow, r.ends.Left, r.ends.Right)
	if r.opt.CompareBy != plan.CompareAuto {
		window = fs.ModTimeNotSupported
	}
	// A checksum that means reading the whole file is fetched for a file that
	// was just written, when the job insists on one, or when size and time
	// alone disagree; on a pair nothing touched it would read a disk per run.
	full := sent || r.verify.RequireChecksum
	leftSum, leftHashErr := r.sum(ctx, r.ends.Left, left, seen[plan.Left], full)
	rightSum, rightHashErr := r.sum(ctx, r.ends.Right, right, seen[plan.Right], full)
	leftFacts := plan.Facts{Size: left.Size(), Mod: left.ModTime(ctx), Hash: leftSum}
	rightFacts := plan.Facts{Size: right.Size(), Mod: right.ModTime(ctx), Hash: rightSum}
	if !full && !plan.Same(leftFacts, rightFacts, window) {
		leftSum, leftHashErr = hashOf(ctx, left, true)
		rightSum, rightHashErr = hashOf(ctx, right, true)
		leftFacts.Hash, rightFacts.Hash = leftSum, rightSum
	}
	if !plan.Same(leftFacts, rightFacts, window) && !sameBytes(ctx, left, right, leftSum, rightSum) {
		// A file this step just sent that already reads differently was
		// written to while it was copied. The row is withheld all the same.
		if sent {
			details, facts := afterCopy(leftFacts, rightFacts, window)
			return &inFluxError{
				Path: key, Details: details, Facts: facts, Sent: true,
				Left:  state.Sent{LeftPath: leftPath, RightPath: rightPath, Size: leftFacts.Size, Mod: leftFacts.Mod, Hash: leftFacts.Hash},
				Right: state.Sent{LeftPath: leftPath, RightPath: rightPath, Size: rightFacts.Size, Mod: rightFacts.Mod, Hash: rightFacts.Hash},
			}
		}
		// The checksums belong in the message: when they decide, the sizes and
		// times match and would describe a disagreement that looks like
		// agreement.
		details := fmt.Sprintf("left %s, right %s", describeSide(leftPath, leftFacts), describeSide(rightPath, rightFacts))
		return &DisagreementError{Path: key, Details: details}
	}

	// Same agreed either on checksums or on size and time alone.
	if leftSum == "" || rightSum == "" {
		side, why := unhashed(leftSum, leftHashErr, rightHashErr)
		if r.verify.RequireChecksum {
			return &UnverifiedError{Path: key, Side: side, Err: why}
		}
		// A backend without checksums is true of every file in the job and
		// would bury the list; any other checksum failure is worth a line.
		if !errors.Is(why, hash.ErrUnsupported) && !errors.Is(why, errNotRead) {
			r.say("unverified", key, side.String(), fmt.Sprintf(
				"no checksum from the %s side, so this pair was accepted on size and modification time alone: %v", side, why))
		}
	}

	return r.db.Put(ctx, state.Entry{
		Path:      key,
		LeftPath:  leftPath,
		RightPath: rightPath,
		LeftSize:  leftFacts.Size,
		LeftMod:   leftFacts.Mod,
		LeftHash:  leftFacts.Hash,
		RightSize: rightFacts.Size,
		RightMod:  rightFacts.Mod,
		RightHash: rightFacts.Hash,
		AgreedAt:  time.Now().UTC(),
	})
}

// sum is the checksum a pair is recorded with. A job that goes by the size
// records none for a pair it did not send, since the two may differ, and one
// that goes by the content reads a file that has none, unless the scan did.
func (r recorder) sum(ctx context.Context, f fs.Fs, obj fs.Object, seen *scan.Entry, full bool) (string, error) {
	switch {
	case r.opt.CompareBy == plan.CompareSize && !full:
		return "", errNotRead
	case r.opt.CompareBy != plan.CompareContent:
		return hashOf(ctx, obj, full)
	}
	if seen != nil {
		now := plan.Facts{Size: obj.Size(), Mod: obj.ModTime(ctx)}
		if plan.Same(now, plan.Facts{Size: seen.Size, Mod: seen.Mod}, r.opt.Window(r.opt.ModWindow, f)) {
			if sum := seen.Content(ctx); sum != "" {
				return sum, nil
			}
		}
	}
	if sum, err := hashOf(ctx, obj, true); err == nil {
		return sum, nil
	}
	return scan.ReadSum(ctx, obj)
}

// hashOf asks an object for its checksum in the type agreed for the run, and
// returns why it could not have one. The scanner compares that same type
// against the state row; a different algorithm would look changed every run.
func hashOf(ctx context.Context, obj fs.Object, slowToo bool) (string, error) {
	if err := ctx.Err(); err != nil {
		return "", err
	}
	if !slowToo && obj.Fs().Features().SlowHash {
		return "", errNotRead
	}
	t := scan.HashFrom(ctx)
	sum, err := detach.Until(ctx, func() (string, error) { return obj.Hash(ctx, t) })
	if err != nil {
		return "", err
	}
	// An empty answer without an error means the same as unsupported.
	if sum == "" {
		return "", hash.ErrUnsupported
	}
	return sum, nil
}

// sameBytes settles a pair that size and time leave open because a side has no
// checksum, by reading both files as rclone check --download does. A share that
// keeps an old time on a file would otherwise stop every run over times alone.
func sameBytes(ctx context.Context, left, right fs.Object, leftSum, rightSum string) bool {
	if left.Size() != right.Size() || left.Size() < 0 || (leftSum != "" && rightSum != "") {
		return false
	}
	equal, err := operations.CheckIdenticalDownload(ctx, left, right)
	return err == nil && equal
}

// errNotRead stands for a checksum left unread because the backend would have
// to read the whole file for it.
var errNotRead = errors.New("the checksum would mean reading the whole file")

// unhashed names the side that could not produce a checksum, and why. When
// neither side can, the left is named.
func unhashed(leftSum string, leftErr, rightErr error) (plan.Side, error) {
	if leftSum == "" {
		return plan.Left, leftErr
	}
	return plan.Right, rightErr
}

// describeSide is one side of a disagreement in one clause, checksum included.
func describeSide(path string, f plan.Facts) string {
	sum := f.Hash
	if sum == "" {
		sum = "no checksum"
	}
	return fmt.Sprintf("%q is %d bytes at %s, %s", path, f.Size, f.Mod.UTC().Format(time.RFC3339Nano), sum)
}

func contains(kinds []plan.Kind, k plan.Kind) bool {
	for _, want := range kinds {
		if want == k {
			return true
		}
	}
	return false
}

// reread looks a path up again after it has been written. It retries briefly
// because on Windows an indexer or virus scanner can hold a file that was just
// closed. A file that is absent is not retried.
func reread(ctx context.Context, f fs.Fs, path string) (fs.Object, error) {
	var err error
	for attempt := range 3 {
		var obj fs.Object
		obj, err = f.NewObject(ctx, path)
		if err == nil {
			return obj, nil
		}
		if errors.Is(err, fs.ErrorObjectNotFound) || errors.Is(err, fs.ErrorIsDir) {
			return nil, err
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(time.Duration(attempt+1) * 20 * time.Millisecond):
		}
	}
	return nil, err
}
