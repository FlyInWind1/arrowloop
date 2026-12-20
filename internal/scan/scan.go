// Package scan lists one side of a sync job through rclone's Fs interface, so a
// side can be a local folder, an SMB share, an SFTP host or an S3 bucket
// without a branch in the calling code.
package scan

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	iofs "io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rclone/rclone/backend/onedrive/api"
	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/accounting"
	"github.com/rclone/rclone/fs/hash"
	"github.com/rclone/rclone/fs/operations"
	"github.com/rclone/rclone/fs/rc"
	"github.com/rclone/rclone/fs/walk"

	"github.com/junkerderprovinz/arrowloop/internal/detach"
	"github.com/junkerderprovinz/arrowloop/internal/filter"
	"github.com/junkerderprovinz/arrowloop/internal/pathid"
)

// Entry is one file as it exists right now on one side. Path is the backend's
// name for it, byte for byte, and is what operations use; Key is what it is
// matched by (see pathid.Key).
type Entry struct {
	Path string
	Key  string
	Size int64
	Mod  time.Time

	// Seeded marks a row filled in from the last run because its directory's
	// etag had not changed. It has no live object; plan treats it as unchanged
	// and settle must not re-list the directory to confirm it.
	Seeded bool

	obj     fs.Object
	hashed  bool
	hashsum string
	read    bool
	content string
}

// Object exposes the underlying rclone object so the apply stage can copy,
// move or delete it without listing the side a second time.
func (e *Entry) Object() fs.Object { return e.obj }

// Side is a listing of one side, keyed by matching key.
type Side map[string]*Entry

// Collision is two files on one side whose names differ only in ways the other
// side cannot represent, usually letter case. It is reported rather than
// resolved, because copying both to a case-insensitive side would silently
// overwrite one with the other.
type Collision struct {
	Key   string
	Paths []string
}

// Listing is what one side looks like plus anything wrong with it.
type Listing struct {
	Files Side
	// Dirs maps a matching key to the directory's real name on this side. It
	// is only filled when Options.Dirs is set; it exists for empty
	// directories, which the files do not imply.
	Dirs       map[string]string
	Collisions []Collision
	// Excluded lists what the exclude patterns hid: files, and folders the
	// walk did not open.
	Excluded []string
	// Sealed lists the folders the backend shows but never lets an app open,
	// such as OneDrive's Personal Vault. What they hold is unknown, not
	// absent.
	Sealed []string
	// Hidden lists the folders the system shows and then keeps from this
	// process, such as other apps' folders under Android/data and
	// Android/obb on Android 11 and later, even with all-files access.
	Hidden []string
	// Kept lists Android/data and Android/obb at the top of a phone's storage,
	// which are passed over without being opened. Android keeps each app's
	// files there from all the others: internal storage refuses both folders,
	// and a card lists them, with the files directly inside, and then refuses
	// to open what it listed.
	Kept []string
	// Unreadable lists the folders below the root that could not be read.
	// What they hold is unknown, not absent, so a run leaves each one alone
	// on both sides.
	Unreadable []Unreadable
	// Unsupported lists what a local side holds that the engine cannot carry.
	Unsupported []Unsupported
	// Absent says the root itself is not there, which lists as empty.
	Absent bool
	// FolderIDs maps each directory's relative path to the etag seen this run
	// and the rules signature that was in force for it. It is filled only when
	// Options.Incremental is enabled, and the engine persists it after a
	// successful run so the next run can decide what to skip.
	FolderIDs map[string]PrevFolder
}

// Unreadable is a folder below the root that could not be listed.
type Unreadable struct {
	Path string
	// Gone is true for a folder that disappeared between being seen in its
	// parent and being opened, as a temporary folder does, and false for one
	// the side refused to open.
	Gone bool
	Err  error
}

// Options controls how a side is read.
type Options struct {
	// FoldCase must be true when either side is case-insensitive (see
	// pathid.Key).
	FoldCase bool

	// Exclude hides paths from the job. The same set has to be applied to the
	// stored record, or newly excluded files read as deletions.
	Exclude *filter.Set

	// Dirs asks for directories as well as files. It only makes sense when
	// both sides can hold an empty directory, which bucket backends such as S3
	// cannot.
	Dirs bool

	// Incremental reuses last run's file rows for directories whose etag has
	// not changed, so a steady run need not list a large unchanged tree. The
	// zero value (Incremental.Enabled false) lists everything, which is what
	// every backend other than Nextcloud WebDAV must do.
	Incremental Incremental
}

// Incremental carries the previous run's directory etags, rules signature and
// file rows into a scan. Only Enabled is required to start reusing rows: every
// missing piece falls back to a full listing for that directory.
type Incremental struct {
	// Enabled gates the whole path. It is set only for a job whose remote is a
	// Nextcloud WebDAV share, the one backend whose collection etag cascades.
	Enabled bool

	// PrevEtags maps a directory's relative path to state recorded last run.
	// It is keyed by the backend's path, not the matching key, because etag is
	// a property of the directory on this side.
	PrevEtags map[string]PrevFolder

	// Seeds holds last run's file rows, keyed by matching key. A row is
	// replayed into the listing when its directory is skipped.
	Seeds map[string]StateRow

	// RulesSig is the signature of the rules in force this run, for the
	// directory passed in. A directory whose recorded signature differs is
	// rescanned even if its etag is unchanged, so a lifted exclude or a widened
	// include cannot be masked.
	RulesSig func(dir string) string
}

// PrevFolder is one directory's etag and rules signature from the last run.
type PrevFolder struct {
	Etag     string
	RulesSig string
}

// StateRow is one file row from the last run, sufficient to rebuild a scan
// Entry without opening the file. Hash is the side's own checksum; when it is
// empty, size and modification time decide sameness as they do in a full scan.
type StateRow struct {
	Key  string
	Path string
	Size int64
	Mod  time.Time
	Hash string
}

// Names the tool keeps for itself inside a synced tree. They are skipped
// on both sides, or each side's trash would be synced into the other's.
const (
	MetaDir  = ".arrowloop"
	TrashDir = MetaDir + "/trash"

	// legacyMetaDir is the reserved directory of older builds. Trees they
	// synced still hold one, with no row in the state database, so without
	// the reservation its trash would be copied to the other side as new data.
	legacyMetaDir = ".reeveroll"

	// UploadPrefix starts the name a paired device's upload is written under
	// beside its target until it is whole.
	UploadPrefix = ".arrowloop-upload-"
)

// IsReserved reports whether a relative path belongs to the tool rather than
// to the user's data. The reserved folders count at any depth, because a job
// whose folder holds another job's folder would otherwise sync that job's
// trash and old versions, and read its emptied trash as a mass deletion. They
// count in any case, because a side that ignores case opens them by it, and as
// the file rclone keeps a link in, which would become that folder.
func IsReserved(rel string) bool {
	for name := range strings.SplitSeq(strings.ToLower(rel), "/") {
		name = strings.TrimSuffix(name, fs.LinkSuffix)
		if name == MetaDir || name == legacyMetaDir || strings.HasPrefix(name, UploadPrefix) {
			return true
		}
	}
	return false
}

// ErrGone fails the listing of a side whose root disappeared during the walk,
// as when a drive is pulled out or a share drops.
var ErrGone = errors.New("the side went away while it was being read")

// LinkError refuses a change below a folder that is a link to somewhere else.
type LinkError struct{ Folder string }

func (e *LinkError) Error() string {
	return e.Folder + " is a link to another folder, and nothing is changed through a link"
}

// List walks one side and returns every file in it. Hashes are not computed
// here, since size and modification time settle most files; Hash fetches one
// only where it decides something.
func List(ctx context.Context, f fs.Fs, opt Options) (*Listing, error) {
	out := &Listing{Files: make(Side)}
	clashes := map[string][]string{}
	listType := walk.ListObjects
	if opt.Dirs {
		out.Dirs = map[string]string{}
		listType = walk.ListAll
	}

	found := 0
	Report(ctx, Reading{Stage: StageList})
	// The global group and a run's group also count what other work fails
	// meanwhile, so the walk counts its errors in a group of its own.
	group := fmt.Sprintf("scan/%d", scans.Add(1))
	defer dropStats(group)
	ctx = accounting.WithStatsGroup(ctx, group)
	stats := accounting.Stats(ctx)
	if opt.Incremental.Enabled {
		out.FolderIDs = make(map[string]PrevFolder)
	}
	// Index each seed row under every ancestor directory so a skipped subtree
	// can be filled in with one lookup. A file "a/b/c.jpg" is filed under both
	// "a" and "a/b"; skipping either replays it. Empty directories are covered
	// by PrevEtags rather than seeds, since they have no file row.
	seedsUnder := make(map[string][]StateRow)
	for _, row := range opt.Incremental.Seeds {
		for d := path.Dir(row.Path); d != "." && d != ""; d = path.Dir(d) {
			seedsUnder[d] = append(seedsUnder[d], row)
		}
	}
	side := pruned{
		Fs: f, exclude: opt.Exclude, mu: &sync.Mutex{},
		excluded: &out.Excluded, sealed: &out.Sealed, hidden: &out.Hidden,
		kept: &out.Kept, unreadable: &out.Unreadable, unsupported: &out.Unsupported,
		inc: opt.Incremental, files: &out.Files, dirs: &out.Dirs,
		foldCase: opt.FoldCase, folderIDs: &out.FolderIDs, seedsUnder: seedsUnder,
	}
	side.local, _ = localRoot(f)
	err := walk.ListR(ctx, side, "", true, -1, listType, func(entries fs.DirEntries) error {
		defer func() { Report(ctx, Reading{Stage: StageList, Done: found}) }()
		for _, entry := range entries {
			if dir, isDir := entry.(fs.Directory); isDir {
				if !opt.Dirs {
					continue
				}
				rel := path.Clean(dir.Remote())
				if IsReserved(rel) {
					continue
				}
				if opt.Exclude.ExcludesTree(rel) {
					side.hid(rel)
					continue
				}
				// A folder matching a file pattern is not carried empty, but
				// what it holds is still synced.
				if opt.Exclude.Excluded(rel) {
					continue
				}
				side.mu.Lock()
				out.Dirs[pathid.Key(rel, opt.FoldCase)] = rel
				side.mu.Unlock()
				continue
			}
			obj, ok := entry.(fs.Object)
			if !ok {
				continue
			}
			rel := path.Clean(obj.Remote())
			if IsReserved(rel) {
				continue
			}
			if opt.Exclude.Excluded(rel) {
				side.hid(rel)
				continue
			}
			found++
			key := pathid.Key(rel, opt.FoldCase)
			// pruned.List backfills seeded rows from worker goroutines while
			// this callback runs, so both writes to the listing share a lock.
			side.mu.Lock()
			if first, seen := out.Files[key]; seen {
				clashes[key] = append(clashes[key], first.Path, rel)
				side.mu.Unlock()
				continue
			}
			out.Files[key] = &Entry{Path: rel, Key: key, Size: obj.Size(), Mod: obj.ModTime(ctx), obj: obj}
			side.mu.Unlock()
		}
		return nil
	})
	if err != nil {
		// A side that does not exist yet is empty: the target of a new job is
		// often a bucket or directory nobody has created. The guard against
		// an empty side compares with the record, so it still catches a side
		// that used to hold files. The walk reports a missing folder below
		// the root the same way, and that one is a failed listing whose files
		// would read as deleted.
		if !errors.Is(err, fs.ErrorDirNotFound) || exists(ctx, f) {
			return nil, fmt.Errorf("list %s: %w", f.Name(), err)
		}
		out.Absent = true
		Report(ctx, Reading{Stage: StageList, Done: found, Listed: true})
		return out, nil
	}
	// Folders below the root are listed in groups of their own, so what
	// counts here is the root.
	if stats.GetErrors() > 0 {
		return nil, fmt.Errorf("list %s: a folder could not be read: %w", f.Name(), stats.GetLastError())
	}
	// A drive pulled out or a share dropped during the walk makes every
	// folder after it disappear, and a side that is gone is not one with a
	// few folders missing.
	if len(out.Unreadable) > 0 && !exists(ctx, f) {
		return nil, fmt.Errorf("list %s: %w: %w", f.Name(), ErrGone, fs.ErrorDirNotFound)
	}

	for key, paths := range clashes {
		// The first path is appended again on every further clash.
		seen := map[string]bool{}
		var uniq []string
		for _, p := range paths {
			if !seen[p] {
				seen[p] = true
				uniq = append(uniq, p)
			}
		}
		sort.Strings(uniq)
		out.Collisions = append(out.Collisions, Collision{Key: key, Paths: uniq})
		// Keeping one of them would sync an arbitrary winner.
		delete(out.Files, key)
	}
	sort.Slice(out.Collisions, func(i, j int) bool { return out.Collisions[i].Key < out.Collisions[j].Key })
	sort.Strings(out.Sealed)
	sort.Strings(out.Hidden)
	sort.Strings(out.Kept)
	sort.Slice(out.Unreadable, func(i, j int) bool { return out.Unreadable[i].Path < out.Unreadable[j].Path })
	sort.Slice(out.Unsupported, func(i, j int) bool { return out.Unsupported[i].Path < out.Unsupported[j].Path })
	Report(ctx, Reading{Stage: StageList, Done: found, Listed: true})
	return out, nil
}

// scans numbers the stats groups of listings running at the same time.
var scans atomic.Int64

// dropStats removes a listing's stats group, which rclone offers only as a
// remote control call. rclone keeps at most max_stats_groups and drops the
// oldest first, which in a long-running daemon would be a job's own group in
// the middle of its run.
func dropStats(group string) {
	_, _ = rc.Calls.Get("core/stats-delete").Fn(context.Background(), rc.Params{"group": group})
}

// pruned lists a folder the job never looks into as empty, without opening it.
// The local backend opens every folder the walk reaches, and a drive root holds
// several, such as System Volume Information, that the process may not open;
// each would fail the scan. A sealed, hidden or unreadable folder is listed as
// empty too, and noted, as is a folder Android keeps, which is not even opened
// (see keptByAndroid). On a local side every folder listed is also searched
// for the entries the backend leaves out (see noteUnsupported).
type pruned struct {
	fs.Fs
	exclude     *filter.Set
	mu          *sync.Mutex
	excluded    *[]string
	sealed      *[]string
	hidden      *[]string
	kept        *[]string
	unreadable  *[]Unreadable
	unsupported *[]Unsupported
	local       string

	// Incremental scanning. files/dirs/folderIDs point at the listing being
	// built so a skipped subtree can be filled in from last run's rows.
	inc        Incremental
	files      *Side
	dirs       *map[string]string
	folderIDs  *map[string]PrevFolder
	foldCase   bool
	seedsUnder map[string][]StateRow
}

// hid notes a path the exclude patterns hid. Folders are listed while the
// entries already listed are handed over, so it takes the lock.
func (p pruned) hid(rel string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	*p.excluded = append(*p.excluded, rel)
}

// noteFolders records each child directory's etag for the next run and, when
// incremental scanning is on, drops children whose etag and rules signature
// are unchanged. A dropped child is never recursed into (the walker takes its
// recursion list from these entries) and never reaches the file callback; in
// its place the subtree's rows from last run are replayed into the listing.
//
// The entries slice is rebuilt in place, preserving order. Everything is
// guarded by p.mu because the callback writes the same listing from the walk's
// single consumer goroutine while several workers call List concurrently.
func (p pruned) noteFolders(ctx context.Context, parent string, entries fs.DirEntries) fs.DirEntries {
	if !p.inc.Enabled {
		return entries
	}
	kept := entries[:0]
	for _, entry := range entries {
		dir, ok := entry.(fs.Directory)
		if !ok {
			kept = append(kept, entry)
			continue
		}
		rel := path.Clean(dir.Remote())
		if IsReserved(rel) || p.exclude.ExcludesTree(rel) {
			// Reserved and fully excluded trees are pruned in the callback
			// and the walker respectively; keep their entries untouched here.
			kept = append(kept, entry)
			continue
		}
		etag := dir.ID()
		want := p.inc.RulesSig(rel)
		// etag records are keyed by the matching key so the two sides' spellings
		// line up in the database; the subtree index below uses the backend
		// path as returned by this side.
		folderKey := pathid.Key(rel, p.foldCase)
		prev, known := p.inc.PrevEtags[folderKey]

		p.mu.Lock()
		if etag == "" || !known || prev.Etag == "" || prev.Etag != etag || prev.RulesSig != want {
			// No usable id, no record, or something changed: keep the child
			// so the walker lists it, and remember its id for next time.
			(*p.folderIDs)[folderKey] = PrevFolder{Etag: etag, RulesSig: want}
			p.mu.Unlock()
			kept = append(kept, entry)
			continue
		}
		// Unchanged subtree: replay last run's rows under this directory and
		// carry its etag/signature forward so the table keeps every level.
		(*p.folderIDs)[folderKey] = prev
		// Keep the descendants' etag rows too. The whole table is replaced each
		// run, so dropping them here would make a later move under this subtree
		// treat every deep directory as unknown and re-list it all. A parent's
		// etag held ⇒ no file moved in or out below it, so they are still valid.
		for key, child := range p.inc.PrevEtags {
			if strings.HasPrefix(key, folderKey+"/") {
				(*p.folderIDs)[key] = child
			}
		}
		for _, row := range p.seedsUnder[rel] {
			if p.exclude.Excluded(row.Path) {
				continue
			}
			key := pathid.Key(row.Path, p.foldCase)
			if _, exists := (*p.files)[key]; exists {
				continue
			}
			(*p.files)[key] = &Entry{
				Path:    row.Path,
				Key:     key,
				Size:    row.Size,
				Mod:     row.Mod,
				hashed:  true,
				hashsum: row.Hash,
				Seeded:  true,
			}
		}
		p.mu.Unlock()
	}
	return kept
}

func (p pruned) List(ctx context.Context, dir string) (fs.DirEntries, error) {
	if dir == "" {
		entries, err := p.Fs.List(ctx, dir)
		if err == nil {
			p.noteUnsupported(dir, entries)
			entries = p.noteFolders(ctx, dir, entries)
		}
		return entries, err
	}
	if IsReserved(dir) {
		return nil, nil
	}
	if p.exclude.ExcludesTree(dir) {
		p.hid(dir)
		return nil, nil
	}
	if p.local != "" && keptByAndroid(filepath.Join(p.local, filepath.FromSlash(dir))) {
		p.mu.Lock()
		*p.kept = append(*p.kept, dir)
		p.mu.Unlock()
		return nil, nil
	}
	entries, err := listCounted(ctx, p.Fs, dir)
	if err == nil {
		p.noteUnsupported(dir, entries)
		entries = p.noteFolders(ctx, dir, entries)
		return entries, nil
	}
	gone := errors.Is(err, fs.ErrorDirNotFound)
	// The local backend answers fs.ErrorDirNotFound for a folder it cannot
	// find. One it found that then fails to open as missing is hidden by the
	// system, the way Android hides other apps' folders, unless it went away
	// in between.
	hidden := false
	if !gone && p.local != "" && errors.Is(err, iofs.ErrNotExist) {
		info, statErr := os.Stat(filepath.Join(p.local, filepath.FromSlash(dir)))
		hidden = statErr == nil && info.IsDir()
		gone = !hidden
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	switch {
	case isSealed(err):
		*p.sealed = append(*p.sealed, dir)
	case hidden:
		*p.hidden = append(*p.hidden, dir)
	case gone || errors.Is(err, iofs.ErrPermission):
		*p.unreadable = append(*p.unreadable, Unreadable{Path: dir, Gone: gone, Err: err})
	default:
		return nil, err
	}
	return nil, nil
}

// keptByAndroid reports whether a local folder is Android/data or Android/obb
// at the top of one of a phone's storage volumes: internal storage under
// /storage/emulated, or a card or USB drive under /storage.
func keptByAndroid(dir string) bool {
	dir = filepath.ToSlash(dir)
	volume, ok := strings.CutSuffix(dir, "/Android/data")
	if !ok {
		volume, ok = strings.CutSuffix(dir, "/Android/obb")
	}
	if !ok {
		return false
	}
	switch path.Dir(volume) {
	case "/storage", "/storage/emulated":
		return true
	}
	return volume == "/sdcard" || volume == "/storage/self/primary"
}

// listCounted lists one folder and returns the error the backend counted
// rather than returned. The local backend lists a folder it may not open as
// empty and only counts the error, so a group per folder is what ties the
// error to the folder.
func listCounted(ctx context.Context, f fs.Fs, dir string) (fs.DirEntries, error) {
	group := fmt.Sprintf("scan/%d", scans.Add(1))
	defer dropStats(group)
	ctx = accounting.WithStatsGroup(ctx, group)
	entries, err := f.List(ctx, dir)
	if err != nil {
		return nil, err
	}
	if stats := accounting.StatsGroup(ctx, group); stats.GetErrors() > 0 {
		return nil, stats.GetLastError()
	}
	return entries, nil
}

// isSealed reports whether a folder failed to list because the backend keeps
// it from apps by design. OneDrive answers this way for the Personal Vault,
// whose name follows the account's language, so the error is the only
// reliable sign.
func isSealed(err error) bool {
	var od *api.Error
	return errors.As(err, &od) && od.ErrorInfo.InnerError.Code == "invalidResourceId"
}

// LeaveOutExcluded takes a key out of every listing once the exclude patterns
// hid it on one of them, and returns a test for a recorded path under such a
// key. Patterns match names as each side spells them, and on a job that
// ignores case a folder renamed only in case keeps its old spelling in the
// record and on the other side, where its files would read as deleted.
func LeaveOutExcluded(fold bool, listings ...*Listing) func(string) bool {
	hidden := map[string]bool{}
	for _, l := range listings {
		for _, p := range l.Excluded {
			hidden[pathid.Key(p, fold)] = true
		}
	}
	under := func(p string) bool {
		for key := pathid.Key(p, fold); ; {
			if hidden[key] {
				return true
			}
			i := strings.LastIndex(key, "/")
			if i < 0 {
				return false
			}
			key = key[:i]
		}
	}
	for _, l := range listings {
		for k, e := range l.Files {
			if under(e.Path) {
				delete(l.Files, k)
			}
		}
		for k, name := range l.Dirs {
			if under(name) {
				delete(l.Dirs, k)
			}
		}
	}
	return under
}

// exists reports whether a side's root is there. Any answer other than "not
// found" counts as there, so a failing backend is not taken for an empty side.
func exists(ctx context.Context, f fs.Fs) bool {
	_, err := f.List(ctx, "")
	return !errors.Is(err, fs.ErrorDirNotFound)
}

// Hash returns the file's checksum in the type agreed for the run, or an empty
// string when the backend cannot produce one. Callers must then fall back to
// size and modification time rather than treat two empty hashes as equal.
func (e *Entry) Hash(ctx context.Context) string {
	if e.hashed {
		return e.hashsum
	}
	// The local backend reads a file to its end for its checksum without
	// looking at the context, so a stopped run would read on.
	if ctx.Err() != nil {
		return ""
	}
	e.hashed = true
	if e.obj == nil {
		return ""
	}
	t := HashFrom(ctx)
	if announce, ok := ctx.Value(summingKey{}).(func(string)); ok && e.obj.Fs().Features().SlowHash && e.Summable(ctx) {
		announce(e.Path)
	}
	// An SFTP host reads the whole file in a command that does not stop with
	// the run, so a stop leaves it behind.
	sum, err := detach.Until(ctx, func() (string, error) { return e.obj.Hash(ctx, t) })
	if err != nil {
		if !errors.Is(err, hash.ErrUnsupported) {
			fs.Debugf(e.obj, "hash failed, falling back to size and time: %v", err)
		}
		return ""
	}
	e.hashsum = sum
	return sum
}

// Content is Hash, or the agreed checksum of the bytes themselves where the
// backend keeps none, for which the whole file is read. It is empty for a file
// that could not be read.
func (e *Entry) Content(ctx context.Context) string {
	if sum := e.Hash(ctx); sum != "" || e.read || e.obj == nil || ctx.Err() != nil {
		return cmp.Or(sum, e.content)
	}
	e.read = true
	if announce, ok := ctx.Value(summingKey{}).(func(string)); ok {
		announce(e.Path)
	}
	sum, err := ReadSum(ctx, e.obj)
	if err != nil {
		fs.Debugf(e.obj, "reading the file for its checksum failed: %v", err)
		return ""
	}
	e.content = sum
	return sum
}

// Sum is the checksum Hash or Content has read, and empty before.
func (e *Entry) Sum() string { return cmp.Or(e.hashsum, e.content) }

// ReadSum reads a file to its end and returns its checksum in the type agreed
// for the run.
func ReadSum(ctx context.Context, obj fs.Object) (string, error) {
	return detach.Until(ctx, func() (string, error) {
		return operations.HashSum(ctx, HashFrom(ctx), false, true, obj)
	})
}

// Summable reports whether this side can give the checksum agreed for the run,
// so a comparison does not read one side to its end for a hash the other side
// can never match.
func (e *Entry) Summable(ctx context.Context) bool {
	return e.obj != nil && e.obj.Fs().Hashes().Contains(HashFrom(ctx))
}

// Local reports whether the file is on a disk of this machine, where reading
// two files at once may mean one disk seeking between them.
func (e *Entry) Local() bool {
	return e.obj != nil && e.obj.Fs().Features().IsLocal
}

// TimePrecision is how finely this side keeps modification times, reported
// only where a checksum means reading the whole file. There the time stands in
// for the checksum between two listings, so it is held to the backend's own
// rounding rather than to a window meant for two different backends.
func (e *Entry) TimePrecision() (time.Duration, bool) {
	if e.obj == nil {
		return 0, false
	}
	f := e.obj.Fs()
	if !f.Features().SlowHash || f.Precision() == fs.ModTimeNotSupported {
		return 0, false
	}
	return f.Precision(), true
}

// KeepsTimes reports whether this side keeps the modification time it is
// given. A WebDAV share such as Stalwart's lists the moment of upload instead.
func (e *Entry) KeepsTimes() bool {
	return e.obj == nil || e.obj.Fs().Precision() != fs.ModTimeNotSupported
}

// SameBytes reads this file and other to the end and reports whether they hold
// the same bytes, for a pair that neither a checksum nor a time can settle.
func (e *Entry) SameBytes(ctx context.Context, other *Entry) bool {
	same, err := detach.Until(ctx, func() (bool, error) {
		return operations.CheckIdenticalDownload(ctx, e.obj, other.obj)
	})
	if err != nil {
		fs.Debugf(e.obj, "comparing the bytes failed: %v", err)
		return false
	}
	return same
}

// CheapHash is Hash where the backend keeps the checksum with the file, and an
// empty string where producing one means reading the whole file, as on a local
// disk or a mapped network drive.
func (e *Entry) CheapHash(ctx context.Context) string {
	if e.obj == nil || e.obj.Fs().Features().SlowHash {
		return ""
	}
	return e.Hash(ctx)
}
