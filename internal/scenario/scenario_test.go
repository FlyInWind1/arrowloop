// Package scenario runs the engine end to end against real folders.
//
// The interesting failures of a two-way sync come from sequences nobody
// thought to write down, so the main test generates them from seeds and checks
// one property each time: after a run, both sides hold exactly the same files.
package scenario

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"math/rand"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	rclonefs "github.com/rclone/rclone/fs"

	_ "github.com/rclone/rclone/backend/local"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

type job struct {
	left  string
	right string
	ends  apply.Ends
	db    *state.DB
	opt   engine.Options
}

func newJob(t *testing.T, opt engine.Options) *job {
	t.Helper()
	ctx := context.Background()
	root := t.TempDir()
	left := filepath.Join(root, "left")
	right := filepath.Join(root, "right")
	for _, d := range []string{left, right} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatalf("mkdir %s: %v", d, err)
		}
	}
	leftFs, err := rclonefs.NewFs(ctx, left)
	if err != nil {
		t.Fatalf("left fs: %v", err)
	}
	rightFs, err := rclonefs.NewFs(ctx, right)
	if err != nil {
		t.Fatalf("right fs: %v", err)
	}
	db, err := state.Open(ctx, filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatalf("state: %v", err)
	}
	t.Cleanup(func() { db.Close() })

	return &job{left: left, right: right, ends: apply.Ends{Left: leftFs, Right: rightFs}, db: db, opt: opt}
}

// quick is the comparison used by most tests: brakes off, and no settling
// delay, because a test writes a file and syncs it in the same millisecond.
func quick() engine.Options {
	return engine.Options{Compare: plan.Options{ModWindow: 2 * time.Second}}
}

// guarded is the real default, brakes and all.
func guarded() engine.Options {
	c := plan.DefaultOptions()
	c.QuietPeriod = 0
	return engine.Options{Compare: c}
}

func (j *job) sync(t *testing.T) (*plan.Plan, apply.Result) {
	t.Helper()
	p, res, err := engine.Once(context.Background(), j.ends, j.db, j.opt)
	if err != nil {
		t.Fatalf("sync: %v", err)
	}
	return p, res
}

// tree reads one side as a map of relative path to content hash, skipping the
// tool's own reserved area.
func tree(t *testing.T, root string) map[string]string {
	t.Helper()
	out := map[string]string{}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		if scan.IsReserved(rel) {
			return nil
		}
		data, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		sum := md5.Sum(data)
		out[rel] = hex.EncodeToString(sum[:])
		return nil
	})
	if err != nil {
		t.Fatalf("walk %s: %v", root, err)
	}
	return out
}

func requireConverged(t *testing.T, j *job, when string) {
	t.Helper()
	left, right := tree(t, j.left), tree(t, j.right)
	if len(left) != len(right) {
		t.Fatalf("%s: left has %d files, right has %d\n left:  %v\n right: %v", when, len(left), len(right), keys(left), keys(right))
	}
	for path, sum := range left {
		other, ok := right[path]
		if !ok {
			t.Fatalf("%s: %q exists on the left but not on the right", when, path)
		}
		if other != sum {
			t.Fatalf("%s: %q differs between the sides", when, path)
		}
	}
}

func keys(m map[string]string) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	return out
}

func write(t *testing.T, root, rel, content string) {
	t.Helper()
	full := filepath.Join(root, filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		t.Fatalf("mkdir for %s: %v", rel, err)
	}
	if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
		t.Fatalf("write %s: %v", rel, err)
	}
}

// TestConvergence applies a different sequence of edits to both sides for each
// seed and requires the sides to hold the same files after every sync.
func TestConvergence(t *testing.T) {
	for _, seed := range []int64{1, 2, 3, 7, 11, 23, 42, 99} {
		t.Run(fmt.Sprintf("seed-%d", seed), func(t *testing.T) {
			// Random edits often delete a large share of a small tree, which
			// would trip the brake.
			j := newJob(t, quick())
			rnd := rand.New(rand.NewSource(seed))

			for i := range 12 {
				write(t, j.left, fmt.Sprintf("dir%d/file%02d.txt", i%3, i), fmt.Sprintf("seed %d initial %d", seed, i))
			}
			j.sync(t)
			requireConverged(t, j, "after the first run")

			for round := range 8 {
				mutate(t, rnd, j.left)
				mutate(t, rnd, j.right)
				j.sync(t)
				requireConverged(t, j, fmt.Sprintf("after round %d", round))
			}
		})
	}
}

// mutate applies one random change to a side.
func mutate(t *testing.T, rnd *rand.Rand, root string) {
	t.Helper()
	existing := keys(tree(t, root))
	pick := func() string {
		if len(existing) == 0 {
			return ""
		}
		return existing[rnd.Intn(len(existing))]
	}

	switch rnd.Intn(4) {
	case 0: // create
		write(t, root, fmt.Sprintf("dir%d/new%d.txt", rnd.Intn(3), rnd.Intn(10000)), fmt.Sprintf("created %d", rnd.Int63()))
	case 1: // edit
		if p := pick(); p != "" {
			write(t, root, p, fmt.Sprintf("edited %d", rnd.Int63()))
		}
	case 2: // delete
		if p := pick(); p != "" {
			if err := os.Remove(filepath.Join(root, filepath.FromSlash(p))); err != nil {
				t.Fatalf("remove %s: %v", p, err)
			}
		}
	case 3: // rename
		if p := pick(); p != "" {
			dst := fmt.Sprintf("dir%d/moved%d.txt", rnd.Intn(3), rnd.Intn(10000))
			full := filepath.Join(root, filepath.FromSlash(dst))
			if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
				t.Fatalf("mkdir for %s: %v", dst, err)
			}
			if err := os.Rename(filepath.Join(root, filepath.FromSlash(p)), full); err != nil {
				t.Fatalf("rename %s: %v", p, err)
			}
		}
	}
}

func TestDeleteGoesToTrash(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "keep.txt", "keep me")
	write(t, j.left, "doomed.txt", "delete me")
	j.sync(t)
	requireConverged(t, j, "after the first run")

	if err := os.Remove(filepath.Join(j.left, "doomed.txt")); err != nil {
		t.Fatalf("remove: %v", err)
	}
	_, res := j.sync(t)
	if res.Trashed != 1 {
		t.Fatalf("expected exactly one file trashed, got %d", res.Trashed)
	}
	requireConverged(t, j, "after the deletion")

	if _, err := os.Stat(filepath.Join(j.right, "doomed.txt")); !os.IsNotExist(err) {
		t.Error("the file is still in place on the right side")
	}
	var found string
	filepath.WalkDir(filepath.Join(j.right, filepath.FromSlash(scan.TrashDir)), func(p string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(p, "doomed.txt") {
			found = p
		}
		return nil
	})
	if found == "" {
		t.Fatal("the deleted file is not in the trash; it is simply gone")
	}
	data, err := os.ReadFile(found)
	if err != nil || string(data) != "delete me" {
		t.Errorf("the trashed copy does not hold the original content: %q, %v", data, err)
	}
}

func TestRenameBecomesAMove(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "holiday/IMG_1.jpg", "pretend this is a large photo")
	j.sync(t)

	if err := os.Rename(filepath.Join(j.left, "holiday", "IMG_1.jpg"), filepath.Join(j.left, "holiday", "sunset.jpg")); err != nil {
		t.Fatalf("rename: %v", err)
	}
	_, res := j.sync(t)
	if res.Moved != 1 || res.Copied != 0 || res.Trashed != 0 {
		t.Fatalf("expected one move and nothing else, got %d moved, %d copied, %d trashed", res.Moved, res.Copied, res.Trashed)
	}
	requireConverged(t, j, "after the rename")
}

func TestAFolderRenamedTwiceIsMovedBothTimes(t *testing.T) {
	j := newJob(t, guarded())
	for i := range 20 {
		write(t, j.left, fmt.Sprintf("album/p%02d.jpg", i), fmt.Sprintf("photo number %d", i))
	}
	j.sync(t)

	for _, names := range [][2]string{{"album", "holiday"}, {"holiday", "holiday 2026"}} {
		if err := os.Rename(filepath.Join(j.left, names[0]), filepath.Join(j.left, names[1])); err != nil {
			t.Fatalf("rename: %v", err)
		}
		_, res := j.sync(t)
		if res.Moved != 20 || res.Copied != 0 || res.Trashed != 0 {
			t.Fatalf("renaming %s to %s: %d moved, %d copied, %d trashed, want 20 moved", names[0], names[1], res.Moved, res.Copied, res.Trashed)
		}
	}
	requireConverged(t, j, "after the renames")
}

// Two folders that held the same files before the job joined them agree
// without a copy, and a rename afterwards is still a rename.
func TestARenameAfterTwoFullFoldersMetIsAMove(t *testing.T) {
	j := newJob(t, guarded())
	for i := range 20 {
		name, content := fmt.Sprintf("album/p%02d.jpg", i), fmt.Sprintf("photo number %d", i)
		write(t, j.left, name, content)
		write(t, j.right, name, content)
	}
	j.sync(t)

	if err := os.Rename(filepath.Join(j.left, "album"), filepath.Join(j.left, "holiday")); err != nil {
		t.Fatalf("rename: %v", err)
	}
	_, res := j.sync(t)
	if res.Moved != 20 || res.Copied != 0 || res.Trashed != 0 {
		t.Fatalf("%d moved, %d copied, %d trashed, want 20 moved", res.Moved, res.Copied, res.Trashed)
	}
	requireConverged(t, j, "after the rename")
}

// A file renamed over another replaces the other's content on the far side as
// any copy would, so a job that keeps versions keeps the content it replaced.
func TestARenameOverAnotherFileKeepsTheReplacedVersion(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "draft.txt", "the new text, longer than the old one")
	write(t, j.left, "final.txt", "the old final text")
	j.sync(t)

	if err := os.Rename(filepath.Join(j.left, "draft.txt"), filepath.Join(j.left, "final.txt")); err != nil {
		t.Fatalf("rename: %v", err)
	}
	if _, _, err := engine.Once(apply.WithVersions(context.Background(), 5), j.ends, j.db, j.opt); err != nil {
		t.Fatalf("sync: %v", err)
	}
	requireConverged(t, j, "after the rename")

	var kept []string
	err := filepath.WalkDir(filepath.Join(j.right, ".arrowloop"), func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		data, err := os.ReadFile(p)
		if string(data) == "the old final text" {
			kept = append(kept, p)
		}
		return err
	})
	if err != nil {
		t.Fatalf("walk: %v", err)
	}
	if len(kept) != 1 {
		t.Errorf("the replaced final.txt is kept %d times on the right, want once", len(kept))
	}
}

// Neither edit is lost, and the next run has nothing left to do.
func TestConflictKeepsBothVersions(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "notes.txt", "original")
	j.sync(t)

	write(t, j.left, "notes.txt", "the left version")
	time.Sleep(10 * time.Millisecond)
	write(t, j.right, "notes.txt", "the right version")

	_, res := j.sync(t)
	if res.Conflicts != 1 {
		t.Fatalf("expected one conflict, got %d", res.Conflicts)
	}
	requireConverged(t, j, "after the conflict")

	found := tree(t, j.left)
	var kept []string
	for p := range found {
		kept = append(kept, p)
	}
	if len(kept) != 2 {
		t.Fatalf("expected the surviving file plus one conflict copy, got %v", kept)
	}

	var texts []string
	for p := range found {
		data, err := os.ReadFile(filepath.Join(j.left, filepath.FromSlash(p)))
		if err != nil {
			t.Fatalf("read %s: %v", p, err)
		}
		texts = append(texts, string(data))
	}
	for _, want := range []string{"the left version", "the right version"} {
		var seen bool
		for _, got := range texts {
			if got == want {
				seen = true
			}
		}
		if !seen {
			t.Errorf("%q was lost in the conflict resolution; kept %v", want, texts)
		}
	}

	p2, _ := j.sync(t)
	if len(p2.Actions) != 0 {
		t.Errorf("the conflict did not settle, the next run still wants to do %d things", len(p2.Actions))
	}
}

// A disk that did not mount looks like a folder whose contents were deleted.
func TestBrakeStopsAnUnmountedSide(t *testing.T) {
	j := newJob(t, guarded())
	for i := range 30 {
		write(t, j.left, fmt.Sprintf("f%02d.txt", i), fmt.Sprintf("content %d", i))
	}
	j.sync(t)
	requireConverged(t, j, "after the first run")

	// The left side fails to mount.
	entries, err := os.ReadDir(j.left)
	if err != nil {
		t.Fatalf("read left: %v", err)
	}
	for _, e := range entries {
		if err := os.RemoveAll(filepath.Join(j.left, e.Name())); err != nil {
			t.Fatalf("clear left: %v", err)
		}
	}

	_, _, err = engine.Once(context.Background(), j.ends, j.db, j.opt)
	if err == nil {
		t.Fatal("an empty side was accepted and 30 files would have been deleted on the right")
	}
	if len(tree(t, j.right)) != 30 {
		t.Fatalf("the right side was damaged anyway, %d files left", len(tree(t, j.right)))
	}
}

// Five deletions are below the brake's floor, so only the empty-side guard
// protects a small job.
func TestSmallSideVanishing(t *testing.T) {
	opt := guarded()
	j := newJob(t, opt)
	for i := range 5 {
		write(t, j.left, fmt.Sprintf("small%d.txt", i), fmt.Sprintf("content %d", i))
	}
	j.sync(t)
	requireConverged(t, j, "after the first run")

	entries, err := os.ReadDir(j.left)
	if err != nil {
		t.Fatalf("read left: %v", err)
	}
	for _, e := range entries {
		if err := os.RemoveAll(filepath.Join(j.left, e.Name())); err != nil {
			t.Fatalf("clear left: %v", err)
		}
	}

	if 5 > opt.Compare.BrakeFloor {
		t.Fatalf("this test only proves anything while the brake floor (%d) is above the file count", opt.Compare.BrakeFloor)
	}

	_, _, err = engine.Once(context.Background(), j.ends, j.db, j.opt)
	if err == nil {
		t.Fatal("a vanished small side was accepted; five files would have been deleted on the right")
	}
	var emptySide *plan.EmptySideError
	if !errors.As(err, &emptySide) {
		t.Fatalf("got %v, want the empty-side refusal", err)
	}
	if len(tree(t, j.right)) != 5 {
		t.Fatalf("the right side was damaged anyway, %d files left", len(tree(t, j.right)))
	}
}

// planned prepares a run without carrying it out, so a test can change a side
// between the scan and the work, as a person can during a long run.
func (j *job) planned(t *testing.T) (*plan.Plan, plan.Options) {
	t.Helper()
	p, compare, err := engine.Prepare(context.Background(), j.ends, j.db, j.opt)
	if err != nil {
		t.Fatalf("prepare: %v", err)
	}
	return p, compare
}

// An edit made on the far side while the run is going is not overwritten. The
// next run sees both edits and keeps both.
func TestAnEditDuringTheRunIsNotOverwritten(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "report.txt", "first draft")
	j.sync(t)

	write(t, j.left, "report.txt", "edited on the left before the run")
	p, compare := j.planned(t)
	write(t, j.right, "report.txt", "edited on the right while the run was going")
	res, err := engine.Execute(context.Background(), j.ends, j.db, p, compare)
	if err != nil {
		t.Fatalf("execute: %v", err)
	}
	if res.Copied != 0 {
		t.Fatalf("the copy went ahead over the new edit: %d copied", res.Copied)
	}
	if got := tree(t, j.right)["report.txt"]; got == tree(t, j.left)["report.txt"] {
		t.Fatal("the edit made during the run was overwritten")
	}

	_, res = j.sync(t)
	if res.Conflicts != 1 {
		t.Fatalf("the next run did not see two edits: %d conflicts", res.Conflicts)
	}
	requireConverged(t, j, "after the conflict")
	if n := len(tree(t, j.left)); n != 2 {
		t.Fatalf("expected both versions kept, the left holds %d files", n)
	}
}

// A file edited on the far side while the run is going is not thrown away for
// a deletion planned before the edit.
func TestAnEditDuringTheRunIsNotTrashed(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "report.txt", "first draft")
	write(t, j.left, "other.txt", "keeps the side populated")
	j.sync(t)

	if err := os.Remove(filepath.Join(j.left, "report.txt")); err != nil {
		t.Fatalf("remove: %v", err)
	}
	p, compare := j.planned(t)
	write(t, j.right, "report.txt", "edited on the right while the run was going")
	res, err := engine.Execute(context.Background(), j.ends, j.db, p, compare)
	if err != nil {
		t.Fatalf("execute: %v", err)
	}
	if res.Trashed != 0 {
		t.Fatalf("the edited file was thrown away: %d trashed", res.Trashed)
	}

	j.sync(t)
	requireConverged(t, j, "after the next run")
	if _, ok := tree(t, j.left)["report.txt"]; !ok {
		t.Fatal("the edit was not carried back")
	}
}

// A file that appears on the far side under the same name while the run is
// going is not overwritten by a copy planned before it was there.
func TestAFileThatAppearsDuringTheRunIsNotOverwritten(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "other.txt", "keeps the side populated")
	j.sync(t)

	write(t, j.left, "new.txt", "new on the left")
	p, compare := j.planned(t)
	write(t, j.right, "new.txt", "new on the right while the run was going")
	if _, err := engine.Execute(context.Background(), j.ends, j.db, p, compare); err != nil {
		t.Fatalf("execute: %v", err)
	}
	if got := readFile(t, j.right, "new.txt"); got != "new on the right while the run was going" {
		t.Fatalf("the file that appeared during the run was overwritten: %q", got)
	}
}

// A conflict somebody decided gets rid of the losing version, and without a
// trash that is for good. An edit made to it after the decision is not what
// was decided about.
func TestAnEditToTheLosingVersionDuringTheRunIsKept(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "notes.txt", "the original")
	write(t, j.left, "other.txt", "keeps the side populated")
	j.sync(t)

	write(t, j.left, "notes.txt", "the version I want")
	write(t, j.right, "notes.txt", "the version I turned down")
	p, compare := j.planned(t)
	for i := range p.Actions {
		if p.Actions[i].Kind == plan.Conflict {
			p.Actions[i].Resolve = plan.KeepLeft
		}
	}
	write(t, j.right, "notes.txt", "edited on the right after the decision")
	ctx := apply.WithTrash(context.Background(), false)
	if _, err := engine.Execute(ctx, j.ends, j.db, p, compare); err != nil {
		t.Fatalf("execute: %v", err)
	}
	if got := readFile(t, j.right, "notes.txt"); got != "edited on the right after the decision" {
		t.Fatalf("the edit made after the decision is gone, the right holds %q", got)
	}
}

// A rename is planned against the name being free on the far side. A file
// that takes the name while the run is going is not replaced by the rename.
func TestAFileThatTakesARenamedNameDuringTheRunIsKept(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "draft.txt", "the report")
	write(t, j.left, "other.txt", "keeps the side populated")
	j.sync(t)

	if err := os.Rename(filepath.Join(j.left, "draft.txt"), filepath.Join(j.left, "final.txt")); err != nil {
		t.Fatalf("rename: %v", err)
	}
	p, compare := j.planned(t)
	var renames int
	for _, a := range p.Actions {
		if a.Kind == plan.Move {
			renames++
		}
	}
	if renames != 1 {
		t.Fatalf("expected the rename to be planned as one, got %d", renames)
	}
	write(t, j.right, "final.txt", "written on the right while the run was going")
	if _, err := engine.Execute(context.Background(), j.ends, j.db, p, compare); err != nil {
		t.Fatalf("execute: %v", err)
	}
	if got := readFile(t, j.right, "final.txt"); got != "written on the right while the run was going" {
		t.Fatalf("the file that took the name was replaced: %q", got)
	}
	if got := readFile(t, j.right, "draft.txt"); got != "the report" {
		t.Fatalf("the file still waiting for its rename holds %q", got)
	}
}

// Looking for renames reads a new file only where a deleted one had its size.
func TestANewFileOfAnotherSizeIsNotReadForARename(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "draft.txt", "the report")
	write(t, j.left, "other.txt", "keeps the side populated")
	j.sync(t)

	if err := os.Rename(filepath.Join(j.left, "draft.txt"), filepath.Join(j.left, "final.txt")); err != nil {
		t.Fatalf("rename: %v", err)
	}
	write(t, j.left, "film.mkv", "far longer than the report ever was")
	p, _ := j.planned(t)
	kinds := map[string]plan.Kind{}
	for _, a := range p.Actions {
		kinds[a.Path] = a.Kind
		if a.Path == "film.mkv" && a.LeftNow.Sum() != "" {
			t.Error("the film was read to its end")
		}
	}
	if want := map[string]plan.Kind{"final.txt": plan.Move, "film.mkv": plan.Copy}; !maps.Equal(kinds, want) {
		t.Fatalf("planned %v, want %v", kinds, want)
	}
}

// A rename is carried onto a file that was only touched since the last run, so
// the scan still takes it for the recorded one. An edit to the renamed file
// during the run is blamed on the side that was edited.
func TestAnEditToARenamedFileIsBlamedOnTheSideThatWasEdited(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "draft.txt", "the report")
	write(t, j.left, "other.txt", "keeps the side populated")
	j.sync(t)

	touched := time.Now().Add(time.Hour).Truncate(time.Second)
	if err := os.Chtimes(filepath.Join(j.left, "draft.txt"), touched, touched); err != nil {
		t.Fatalf("touch: %v", err)
	}
	if err := os.Rename(filepath.Join(j.right, "draft.txt"), filepath.Join(j.right, "final.txt")); err != nil {
		t.Fatalf("rename: %v", err)
	}
	p, compare := j.planned(t)
	if len(p.Actions) != 1 || p.Actions[0].Kind != plan.Move || p.Actions[0].Dst != plan.Left {
		t.Fatalf("expected the rename to be planned as one move to the left, got %+v", p.Actions)
	}
	write(t, j.right, "final.txt", "edited on the right while the run was going")

	res, err := engine.Execute(context.Background(), j.ends, j.db, p, compare)
	if err != nil {
		t.Fatalf("execute: %v", err)
	}
	if len(res.Skipped) != 1 || res.Skipped[0].Reason.Code != "changedDuring" || res.Skipped[0].Reason.Vars["side"] != "right" {
		t.Errorf("the renamed file was recorded as %+v, wanted it changed on the right", res.Skipped)
	}
}
