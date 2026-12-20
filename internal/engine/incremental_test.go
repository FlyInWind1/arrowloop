package engine

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/rclone/rclone/fs"

	_ "github.com/rclone/rclone/backend/local"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// webdavFs stands in for the patched webdav backend: it reports the name the
// incremental guard looks for and answers List with directories stamped by
// etagFs (defined in the scan tests' spirit, repeated here for the engine).
type webdavFs struct {
	fs.Fs
	mu     sync.Mutex
	opened map[string]int
	etags  map[string]string
}

func (w *webdavFs) Name() string      { return "webdav" }
func (w *webdavFs) IsNextcloud() bool { return true }

func (w *webdavFs) List(ctx context.Context, dir string) (fs.DirEntries, error) {
	w.mu.Lock()
	w.opened[dir]++
	w.mu.Unlock()
	entries, err := w.Fs.List(ctx, dir)
	if err != nil {
		return entries, err
	}
	out := make(fs.DirEntries, 0, len(entries))
	for _, entry := range entries {
		if d, ok := entry.(fs.Directory); ok {
			out = append(out, fs.NewDir(d.Remote(), d.ModTime(ctx)).SetID(w.etags[d.Remote()]))
			continue
		}
		out = append(out, entry)
	}
	return out, nil
}

// plainNameFs hides the webdav name so the incremental guard sees a backend
// it must not trust for directory etags.
type plainNameFs struct{ fs.Fs }

func (p plainNameFs) Name() string { return "local" }

// owncloudFs is still a WebDAV backend but not Nextcloud: its collection etags
// are not known to cascade, so the guard must treat it like any other backend.
type owncloudFs struct {
	fs.Fs
	opened map[string]int
	mu     sync.Mutex
}

func (o *owncloudFs) Name() string      { return "webdav" }
func (o *owncloudFs) IsNextcloud() bool { return false }

func (o *owncloudFs) List(ctx context.Context, dir string) (fs.DirEntries, error) {
	o.mu.Lock()
	o.opened[dir]++
	o.mu.Unlock()
	return o.Fs.List(ctx, dir)
}

func (w *webdavFs) resets() {
	w.mu.Lock()
	w.opened = map[string]int{}
	w.mu.Unlock()
}

func (w *webdavFs) opens(dir string) int {
	w.mu.Lock()
	defer w.mu.Unlock()
	return w.opened[dir]
}

// setEtag changes a directory's etag, the way Nextcloud rolls one when a file
// moves into or out of that directory.
func (w *webdavFs) setEtag(dir, etag string) {
	w.mu.Lock()
	w.etags[dir] = etag
	w.mu.Unlock()
}

type incFixture struct {
	left, right *webdavFs
	db          *state.DB
	opt         Options
}

func newIncFixture(t *testing.T) *incFixture {
	t.Helper()
	ctx := context.Background()
	root := t.TempDir()
	stamp := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	wrap := func(dir string) *webdavFs {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		base, err := fs.NewFs(ctx, dir)
		if err != nil {
			t.Fatal(err)
		}
		return &webdavFs{Fs: base, opened: map[string]int{}, etags: map[string]string{"DCIM": "etag-dcim", "Pictures": "etag-pictures"}}
	}
	leftDir := filepath.Join(root, "left")
	rightDir := filepath.Join(root, "right")
	l := wrap(leftDir)
	r := wrap(rightDir)
	for _, dir := range []string{leftDir, rightDir} {
		for _, rel := range []string{"DCIM/a.jpg", "DCIM/b.jpg", "Pictures/c.png"} {
			full := filepath.Join(dir, filepath.FromSlash(rel))
			if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(full, []byte(rel), 0o644); err != nil {
				t.Fatal(err)
			}
			if err := os.Chtimes(full, stamp, stamp); err != nil {
				t.Fatal(err)
			}
		}
	}
	db, err := state.Open(ctx, filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return &incFixture{
		left:  l,
		right: r,
		db:    db,
		opt: Options{
			Compare: plan.Options{Direction: plan.Both, ModWindow: 2 * time.Second},
		},
	}
}

func (f *incFixture) run(t *testing.T) *plan.Plan {
	t.Helper()
	p, _, err := Once(context.Background(), apply.Ends{Left: f.left, Right: f.right}, f.db, f.opt)
	if err != nil {
		t.Fatalf("once: %v", err)
	}
	return p
}

// A successful first run records the directory etags. They are keyed by the
// matching key, with one row per directory both sides hold.
func TestIncrementalRunSavesFolderEtags(t *testing.T) {
	f := newIncFixture(t)
	f.run(t)

	got, err := f.db.AllFolderIDs(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for dir, want := range map[string]string{"DCIM": "etag-dcim", "Pictures": "etag-pictures"} {
		row, ok := got[dir]
		if !ok {
			t.Fatalf("no folder_id row for %s in %v", dir, got)
		}
		if row.LeftID != want || row.RightID != want {
			t.Fatalf("%s etags are %s/%s, want %s/%s", dir, row.LeftID, row.RightID, want, want)
		}
	}
}

// With first run's etags recorded and nothing changed, the second run replays
// the rows without listing the unchanged subtrees.
func TestIncrementalRunReplaysUnchangedSubtrees(t *testing.T) {
	f := newIncFixture(t)
	f.run(t)
	f.left.resets()
	f.right.resets()

	p, _, err := Once(context.Background(), apply.Ends{Left: f.left, Right: f.right}, f.db, f.opt)
	if err != nil {
		t.Fatalf("second once: %v", err)
	}
	if len(p.Actions) != 0 {
		t.Fatalf("second run planned %d actions, want 0", len(p.Actions))
	}
	for _, dir := range []string{"DCIM", "Pictures"} {
		if got := f.left.opens(dir); got != 0 {
			t.Fatalf("second run listed %s on the left %d times, want 0", dir, got)
		}
		if got := f.right.opens(dir); got != 0 {
			t.Fatalf("second run listed %s on the right %d times, want 0", dir, got)
		}
	}
}

// Backends that are not webdav are listed in full — their ID is either empty
// or a stable object id that would hide a changed subtree.
func TestIncrementalGuardSkipsNonWebdav(t *testing.T) {
	f := newIncFixture(t)
	_, _, err := Once(context.Background(), apply.Ends{Left: plainNameFs{f.left}, Right: plainNameFs{f.right}}, f.db, f.opt)
	if err != nil {
		t.Fatalf("plain run: %v", err)
	}
	got, err := f.db.AllFolderIDs(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Fatalf("non-webdav run wrote %d folder_id rows, want 0", len(got))
	}
}

// A WebDAV backend that is not Nextcloud must not enable incremental scanning:
// its directory etags are not known to cascade, so trusting them could hide a
// changed subtree.
func TestIncrementalGuardSkipsNonNextcloudWebdav(t *testing.T) {
	f := newIncFixture(t)
	left := &owncloudFs{Fs: f.left, opened: map[string]int{}}
	right := &owncloudFs{Fs: f.right, opened: map[string]int{}}
	if _, _, err := Once(context.Background(), apply.Ends{Left: left, Right: right}, f.db, f.opt); err != nil {
		t.Fatalf("owncloud run: %v", err)
	}
	got, err := f.db.AllFolderIDs(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 0 {
		t.Fatalf("non-nextcloud webdav run wrote %d folder_id rows, want 0", len(got))
	}
	for _, dir := range []string{"DCIM", "Pictures"} {
		if left.opened[dir] == 0 || right.opened[dir] == 0 {
			t.Fatalf("%s was not listed in full on both sides", dir)
		}
	}
}

// The real setup: a phone's local storage against Nextcloud. Only the webdav
// side may skip a subtree; the local side must walk every directory on every
// run, because a local edit carries no etag the engine can trust.
func TestIncrementalSingleWebdavSide(t *testing.T) {
	f := newIncFixture(t)
	// Left is local (plainNameFs), right is Nextcloud (webdavFs).
	left, right := plainNameFs{f.left}, f.right
	ends := apply.Ends{Left: left, Right: right}

	// First run records etags from the webdav side only.
	if _, _, err := Once(context.Background(), ends, f.db, f.opt); err != nil {
		t.Fatalf("first once: %v", err)
	}
	got, err := f.db.AllFolderIDs(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"DCIM", "Pictures"} {
		row, ok := got[dir]
		if !ok {
			t.Fatalf("no folder_id row for %s", dir)
		}
		if row.RightID == "" {
			t.Fatalf("%s has no right (webdav) etag", dir)
		}
		if row.LeftID != "" {
			t.Fatalf("%s has a left (local) etag %q, want empty — local must never skip", dir, row.LeftID)
		}
	}

	// Second run: the local side re-lists every directory, the webdav side
	// skips the unchanged subtrees.
	f.left.resets()
	f.right.resets()
	left, right = plainNameFs{f.left}, f.right
	ends = apply.Ends{Left: left, Right: right}
	if _, _, err := Once(context.Background(), ends, f.db, f.opt); err != nil {
		t.Fatalf("second once: %v", err)
	}
	for _, dir := range []string{"DCIM", "Pictures"} {
		if got := f.left.opens(dir); got == 0 {
			t.Fatalf("local side did not list %s — a local edit would be missed", dir)
		}
		if got := f.right.opens(dir); got != 0 {
			t.Fatalf("webdav side listed unchanged %s %d times, want 0", dir, got)
		}
	}
}

// newDeepFixture builds a three-level tree so a skipped top-level subtree has
// descendants whose etag rows can be lost. The file layout:
//
//	DCIM/Camera/raw/a.jpg
//	DCIM/Camera/b.jpg
//	Pictures/history/old/c.png
//
// Both sides are Nextcloud-stamped webdav so the engine trusts their etags.
func newDeepFixture(t *testing.T) *incFixture {
	t.Helper()
	ctx := context.Background()
	root := t.TempDir()
	stamp := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	files := []string{"DCIM/Camera/raw/a.jpg", "DCIM/Camera/b.jpg", "DCIM/Sgame/x.jpg", "Pictures/history/old/c.png"}
	etags := map[string]string{
		"DCIM": "etag-dcim", "DCIM/Camera": "etag-camera", "DCIM/Camera/raw": "etag-raw",
		"DCIM/Sgame": "etag-sgame",
		"Pictures":   "etag-pics", "Pictures/history": "etag-history", "Pictures/history/old": "etag-old",
	}
	wrap := func(dir string) *webdavFs {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		base, err := fs.NewFs(ctx, dir)
		if err != nil {
			t.Fatal(err)
		}
		cp := make(map[string]string, len(etags))
		for k, v := range etags {
			cp[k] = v
		}
		return &webdavFs{Fs: base, opened: map[string]int{}, etags: cp}
	}
	l := wrap(filepath.Join(root, "left"))
	r := wrap(filepath.Join(root, "right"))
	for _, dir := range []string{filepath.Join(root, "left"), filepath.Join(root, "right")} {
		for _, rel := range files {
			full := filepath.Join(dir, filepath.FromSlash(rel))
			if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(full, []byte(rel), 0o644); err != nil {
				t.Fatal(err)
			}
			if err := os.Chtimes(full, stamp, stamp); err != nil {
				t.Fatal(err)
			}
		}
	}
	db, err := state.Open(ctx, filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	return &incFixture{left: l, right: r, db: db,
		opt: Options{Compare: plan.Options{Direction: plan.Both, ModWindow: 2 * time.Second}}}
}

// A steady run must keep every directory's etag row, not just the boundary it
// skipped. Otherwise a later move under that boundary sees the deep
// directories as unknown and re-lists the whole subtree.
func TestSteadyRunKeepsDescendantEtags(t *testing.T) {
	f := newDeepFixture(t)
	f.run(t) // run 1: full, records all directory etags
	f.run(t) // run 2: steady, top-level subtrees skipped

	got, err := f.db.AllFolderIDs(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"DCIM", "DCIM/Camera", "DCIM/Camera/raw", "Pictures", "Pictures/history", "Pictures/history/old"} {
		if _, ok := got[dir]; !ok {
			t.Errorf("steady run lost the etag row for %s; table has %v", dir, got)
		}
	}
}

// Moving a deep file rolls that directory's etag. Only its chain may be
// listed; sibling deep directories must still be skipped from stored etags.
func TestDeepMoveListsOnlyTheChangedChain(t *testing.T) {
	f := newDeepFixture(t)
	f.run(t) // run 1: full
	f.run(t) // run 2: steady

	// Nextcloud rolls the etag of the moved file's directory and its ancestors.
	f.left.setEtag("DCIM/Camera/raw", "etag-raw-v2")
	f.right.setEtag("DCIM/Camera/raw", "etag-raw-v2")
	f.left.setEtag("DCIM/Camera", "etag-camera-v2")
	f.right.setEtag("DCIM/Camera", "etag-camera-v2")
	f.left.setEtag("DCIM", "etag-dcim-v2")
	f.right.setEtag("DCIM", "etag-dcim-v2")
	f.left.resets()
	f.right.resets()

	if _, _, err := Once(context.Background(), apply.Ends{Left: f.left, Right: f.right}, f.db, f.opt); err != nil {
		t.Fatalf("run after move: %v", err)
	}
	// The changed chain may be listed.
	for _, dir := range []string{"DCIM/Camera", "DCIM/Camera/raw"} {
		if f.left.opens(dir) == 0 || f.right.opens(dir) == 0 {
			t.Errorf("changed chain %s was not listed on both sides", dir)
		}
	}
	// Untouched sibling subtrees must still be skipped. DCIM/Sgame sits next
	// to the changed DCIM/Camera, and Pictures/history is a separate top-level
	// subtree; neither had its etag rolled.
	for _, dir := range []string{"DCIM/Sgame", "Pictures/history", "Pictures/history/old"} {
		if got := f.left.opens(dir); got != 0 {
			t.Errorf("untouched %s was listed on the left %d times, want 0", dir, got)
		}
		if got := f.right.opens(dir); got != 0 {
			t.Errorf("untouched %s was listed on the right %d times, want 0", dir, got)
		}
	}
}

// A move between two top-level subtrees rolls both ancestor chains. The
// engine must list only those chains; unrelated siblings stay skipped.
func TestCrossSubtreeMoveListsOnlyBothChains(t *testing.T) {
	f := newDeepFixture(t)
	f.run(t) // run 1: full
	f.run(t) // run 2: steady

	for _, w := range []*webdavFs{f.left, f.right} {
		root := w.Fs.Root()
		src := filepath.Join(root, "DCIM", "Camera", "raw", "a.jpg")
		dst := filepath.Join(root, "Pictures", "history", "old", "a.jpg")
		if err := os.Rename(src, dst); err != nil {
			t.Fatal(err)
		}
		for dir, etag := range map[string]string{
			"DCIM/Camera/raw": "raw-v2", "DCIM/Camera": "camera-v2", "DCIM": "dcim-v2",
			"Pictures/history/old": "old-v2", "Pictures/history": "history-v2", "Pictures": "pics-v2",
		} {
			w.setEtag(dir, etag)
		}
		w.resets()
	}
	if _, _, err := Once(context.Background(), apply.Ends{Left: f.left, Right: f.right}, f.db, f.opt); err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"DCIM/Camera/raw", "DCIM/Camera", "Pictures/history/old", "Pictures/history"} {
		if f.right.opens(dir) == 0 {
			t.Errorf("changed chain %s not listed on the webdav side", dir)
		}
	}
	if got := f.right.opens("DCIM/Sgame"); got != 0 {
		t.Errorf("unrelated DCIM/Sgame listed %d times on the webdav side, want 0", got)
	}
}
