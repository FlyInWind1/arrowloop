package scan

import (
	"context"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"github.com/rclone/rclone/fs"
)

// etagFs wraps a real local Fs but stamps every child directory with an etag
// and counts how often each directory is opened. It stands in for the patched
// Nextcloud WebDAV backend, whose collection etag arrives in Directory.ID().
type etagFs struct {
	fs.Fs
	mu     sync.Mutex
	opened map[string]int
	etags  map[string]string // relative dir path -> etag; "" means no id
}

func (e *etagFs) List(ctx context.Context, dir string) (fs.DirEntries, error) {
	e.mu.Lock()
	e.opened[dir]++
	e.mu.Unlock()
	entries, err := e.Fs.List(ctx, dir)
	if err != nil {
		return entries, err
	}
	out := make(fs.DirEntries, 0, len(entries))
	for _, entry := range entries {
		if d, ok := entry.(fs.Directory); ok {
			rel := d.Remote()
			stamped := fs.NewDir(rel, d.ModTime(ctx)).SetID(e.etags[rel])
			out = append(out, stamped)
			continue
		}
		out = append(out, entry)
	}
	return out, nil
}

func (e *etagFs) opens(dir string) int {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.opened[dir]
}

func etagFixture(t *testing.T) (*etagFs, []StateRow) {
	t.Helper()
	root := t.TempDir()
	for _, rel := range []string{
		"DCIM/a.jpg",
		"DCIM/b.jpg",
		"Pictures/c.png",
	} {
		full := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte(rel), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	base, err := fs.NewFs(context.Background(), root)
	if err != nil {
		t.Fatal(err)
	}
	f := &etagFs{Fs: base, opened: map[string]int{}, etags: map[string]string{
		"DCIM":     "etag-dcim",
		"Pictures": "etag-pictures",
	}}
	return f, []StateRow{
		{Key: "DCIM/a.jpg", Path: "DCIM/a.jpg", Size: int64(len("DCIM/a.jpg")), Mod: time.Unix(1000, 0).UTC(), Hash: "ha"},
		{Key: "DCIM/b.jpg", Path: "DCIM/b.jpg", Size: int64(len("DCIM/b.jpg")), Mod: time.Unix(1000, 0).UTC(), Hash: "hb"},
		{Key: "Pictures/c.png", Path: "Pictures/c.png", Size: int64(len("Pictures/c.png")), Mod: time.Unix(1000, 0).UTC(), Hash: "hc"},
	}
}

func allRules(dir string) string { return `{"include":[],"exclude":[]}` }

// With no previous etags the walk lists every child directory. With matching
// etags and rules the second pass opens none of them and replays their rows,
// yielding the same files as the full pass.
func TestUnchangedSubtreeIsReplayedWithoutListing(t *testing.T) {
	f, seeds := etagFixture(t)
	ctx := context.Background()

	full, err := List(ctx, f, Options{})
	if err != nil {
		t.Fatal(err)
	}
	if len(full.Files) != 3 {
		t.Fatalf("full listing has %d files, want 3", len(full.Files))
	}
	if got := f.opens("DCIM"); got != 1 {
		t.Fatalf("full pass opened DCIM %d times, want 1", got)
	}

	inc := Incremental{
		Enabled: true,
		PrevEtags: map[string]PrevFolder{
			"DCIM":     {Etag: "etag-dcim", RulesSig: allRules("DCIM")},
			"Pictures": {Etag: "etag-pictures", RulesSig: allRules("Pictures")},
		},
		Seeds:    map[string]StateRow{},
		RulesSig: allRules,
	}
	for _, row := range seeds {
		inc.Seeds[row.Key] = row
	}
	f.opened = map[string]int{}
	reused, err := List(ctx, f, Options{Incremental: inc})
	if err != nil {
		t.Fatal(err)
	}
	if got := f.opens("DCIM"); got != 0 {
		t.Fatalf("reuse pass opened DCIM %d times, want 0", got)
	}
	if got := f.opens("Pictures"); got != 0 {
		t.Fatalf("reuse pass opened Pictures %d times, want 0", got)
	}
	if len(reused.Files) != len(full.Files) {
		t.Fatalf("reuse listing has %d files, want %d", len(reused.Files), len(full.Files))
	}
	for key, fullEntry := range full.Files {
		seedEntry, ok := reused.Files[key]
		if !ok {
			t.Fatalf("reuse lost %q", key)
		}
		if !seedEntry.Seeded || seedEntry.obj != nil {
			t.Fatalf("%q was not a seeded row", key)
		}
		if seedEntry.Size != fullEntry.Size || seedEntry.Path != fullEntry.Path {
			t.Fatalf("%q seed differs from full entry", key)
		}
	}
	// both child etags are carried forward for the next run
	if len(reused.FolderIDs) != 2 {
		t.Fatalf("recorded %d folder ids, want 2", len(reused.FolderIDs))
	}
}

// A changed etag forces a real listing of that subtree, while its sibling
// with an unchanged etag is still replayed.
func TestChangedEtagForcesRescan(t *testing.T) {
	f, seeds := etagFixture(t)
	ctx := context.Background()
	inc := Incremental{
		Enabled: true,
		PrevEtags: map[string]PrevFolder{
			"DCIM":     {Etag: "etag-CHANGED", RulesSig: allRules("DCIM")},
			"Pictures": {Etag: "etag-pictures", RulesSig: allRules("Pictures")},
		},
		Seeds:    map[string]StateRow{},
		RulesSig: allRules,
	}
	for _, row := range seeds {
		inc.Seeds[row.Key] = row
	}
	f.opened = map[string]int{}
	out, err := List(ctx, f, Options{Incremental: inc})
	if err != nil {
		t.Fatal(err)
	}
	if got := f.opens("DCIM"); got != 1 {
		t.Fatalf("changed subtree opened DCIM %d times, want 1", got)
	}
	if got := f.opens("Pictures"); got != 0 {
		t.Fatalf("unchanged subtree opened Pictures %d times, want 0", got)
	}
	if len(out.Files) != 3 {
		t.Fatalf("listing has %d files, want 3", len(out.Files))
	}
}

// A rule change on a subtree forces a rescan even though its etag is the
// same, which is what lets a lifted exclude or widened include be discovered.
func TestRulesSigChangeForcesRescan(t *testing.T) {
	f, seeds := etagFixture(t)
	ctx := context.Background()
	inc := Incremental{
		Enabled: true,
		PrevEtags: map[string]PrevFolder{
			"DCIM": {Etag: "etag-dcim", RulesSig: `{"include":["*.jpg"],"exclude":[]}`},
		},
		Seeds:    map[string]StateRow{},
		RulesSig: allRules,
	}
	for _, row := range seeds {
		inc.Seeds[row.Key] = row
	}
	f.opened = map[string]int{}
	if _, err := List(ctx, f, Options{Incremental: inc}); err != nil {
		t.Fatal(err)
	}
	if got := f.opens("DCIM"); got != 1 {
		t.Fatalf("rule change opened DCIM %d times, want 1", got)
	}
}

// A missing etag id never skips, so a backend that does not report collection
// etags cannot silently hide a changed subtree.
func TestEmptyEtagNeverSkips(t *testing.T) {
	f, seeds := etagFixture(t)
	ctx := context.Background()
	f.etags["DCIM"] = ""
	inc := Incremental{
		Enabled: true,
		PrevEtags: map[string]PrevFolder{
			"DCIM": {Etag: "etag-dcim", RulesSig: allRules("DCIM")},
		},
		Seeds:    map[string]StateRow{},
		RulesSig: allRules,
	}
	for _, row := range seeds {
		inc.Seeds[row.Key] = row
	}
	f.opened = map[string]int{}
	if _, err := List(ctx, f, Options{Incremental: inc}); err != nil {
		t.Fatal(err)
	}
	if got := f.opens("DCIM"); got != 1 {
		t.Fatalf("empty etag opened DCIM %d times, want 1", got)
	}
}
