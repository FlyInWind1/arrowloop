package daemon_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// flipJob is a runner over one job between two fresh folders, with extra
// settings spliced into the job.
func flipJob(t *testing.T, extra string) (*daemon.Runner, string, string) {
	t.Helper()
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"docs","left":"%s","right":"%s","state":"%s","quietPeriod":"0s"%s}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "docs.db")), extra)
	})
	return daemon.New(cfg, hist, nil), left, right
}

func put(t *testing.T, dir, name, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(text), 0o644); err != nil {
		t.Fatalf("write %s: %v", name, err)
	}
}

func read(t *testing.T, dir, name string) (string, bool) {
	t.Helper()
	got, err := os.ReadFile(filepath.Join(dir, name))
	if os.IsNotExist(err) {
		return "", false
	}
	if err != nil {
		t.Fatalf("read %s: %v", name, err)
	}
	return string(got), true
}

// runFlipped previews the job and runs every row it shows, with the named
// rows turned around, the way the preview sends them.
func runFlipped(t *testing.T, r *daemon.Runner, flip ...string) plan.Plan {
	t.Helper()
	ctx := context.Background()
	p, err := r.Preview(ctx, "docs")
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	var only []string
	shown := map[string]plan.Shown{}
	for _, a := range p.Actions {
		only = append(only, a.Path)
		shown[a.Path] = a.Show()
	}
	if _, err := r.RunChosen(ctx, "docs", only, shown, nil, flip); err != nil {
		t.Fatalf("run: %v", err)
	}
	return *p
}

// settled fails unless a fresh preview finds nothing left to do, which a
// wrong record after a turned row would show as work.
func settled(t *testing.T, r *daemon.Runner) {
	t.Helper()
	p, err := r.Preview(context.Background(), "docs")
	if err != nil {
		t.Fatalf("preview: %v", err)
	}
	if len(p.Actions) != 0 {
		t.Errorf("the next run would still do %+v", p.Actions)
	}
}

func TestAFlippedNewFileGoesToTheTrashOnItsSide(t *testing.T) {
	r, left, right := flipJob(t, "")
	put(t, right, "new.txt", "only on the right")

	runFlipped(t, r, "new.txt")

	if _, ok := read(t, right, "new.txt"); ok {
		t.Error("the new file is still on the right")
	}
	if _, ok := read(t, left, "new.txt"); ok {
		t.Error("the new file was copied to the left")
	}
	binned, _ := filepath.Glob(filepath.Join(right, ".arrowloop", "trash", "*", "new.txt"))
	if len(binned) != 1 {
		t.Fatalf("the right side's trash holds %v, want the new file", binned)
	}
	if got, _ := os.ReadFile(binned[0]); string(got) != "only on the right" {
		t.Errorf("the trash holds %q", got)
	}
	settled(t, r)
}

func TestAFlippedEditGetsTheOtherSidesVersionBack(t *testing.T) {
	r, left, right := flipJob(t, `,"keepVersions":1`)
	put(t, left, "report.txt", "first")
	if _, err := r.Run(context.Background(), "docs"); err != nil {
		t.Fatalf("first run: %v", err)
	}
	put(t, left, "report.txt", "second, and longer")

	runFlipped(t, r, "report.txt")

	if got, _ := read(t, left, "report.txt"); got != "first" {
		t.Errorf("the left holds %q, want the right side's version", got)
	}
	if got, _ := read(t, right, "report.txt"); got != "first" {
		t.Errorf("the right holds %q, want its own version", got)
	}
	kept, _ := filepath.Glob(filepath.Join(left, ".arrowloop", "versions", "*", "*"))
	if len(kept) == 0 {
		t.Error("the edit was overwritten without keeping it")
	}
	settled(t, r)
}

func TestAFlippedDeletionBringsTheFileBack(t *testing.T) {
	r, left, right := flipJob(t, "")
	put(t, left, "gone.txt", "keep me")
	put(t, left, "stays.txt", "here")
	if _, err := r.Run(context.Background(), "docs"); err != nil {
		t.Fatalf("first run: %v", err)
	}
	if err := os.Remove(filepath.Join(left, "gone.txt")); err != nil {
		t.Fatal(err)
	}

	runFlipped(t, r, "gone.txt")

	if got, _ := read(t, left, "gone.txt"); got != "keep me" {
		t.Errorf("the left holds %q, want the file copied back", got)
	}
	if got, _ := read(t, right, "gone.txt"); got != "keep me" {
		t.Errorf("the right holds %q, want it untouched", got)
	}
	settled(t, r)
}

func TestAFlippedRenameIsUndoneWhereItHappened(t *testing.T) {
	r, left, right := flipJob(t, "")
	put(t, left, "old.txt", "a file worth a rename")
	put(t, left, "stays.txt", "here")
	if _, err := r.Run(context.Background(), "docs"); err != nil {
		t.Fatalf("first run: %v", err)
	}
	if err := os.Rename(filepath.Join(left, "old.txt"), filepath.Join(left, "new.txt")); err != nil {
		t.Fatal(err)
	}

	p := runFlipped(t, r, "new.txt")
	if len(p.Actions) != 1 || p.Actions[0].Kind != plan.Move {
		t.Fatalf("the preview shows %+v, want one rename", p.Actions)
	}

	for _, dir := range []string{left, right} {
		if got, _ := read(t, dir, "old.txt"); got != "a file worth a rename" {
			t.Errorf("%s holds %q under the old name", dir, got)
		}
		if _, ok := read(t, dir, "new.txt"); ok {
			t.Errorf("%s still holds the new name", dir)
		}
	}
	settled(t, r)
}

func TestAFlipOnAConflictKeepsBothVersions(t *testing.T) {
	r, left, right := flipJob(t, "")
	put(t, left, "both.txt", "first")
	if _, err := r.Run(context.Background(), "docs"); err != nil {
		t.Fatalf("first run: %v", err)
	}
	put(t, left, "both.txt", "edited on the left")
	put(t, right, "both.txt", "edited on the right, too")

	runFlipped(t, r, "both.txt")

	for _, dir := range []string{left, right} {
		if !holds(t, dir, "edited on the left") || !holds(t, dir, "edited on the right, too") {
			t.Errorf("%s lost a version of the conflict", dir)
		}
	}
}

// A one-way job never writes to its source, and a turned row would.
func TestAOneWayJobIgnoresAFlip(t *testing.T) {
	r, left, right := flipJob(t, `,"direction":"leftToRight"`)
	put(t, left, "new.txt", "from the source")

	runFlipped(t, r, "new.txt")

	if _, ok := read(t, left, "new.txt"); !ok {
		t.Error("the source lost its file")
	}
	if got, _ := read(t, right, "new.txt"); got != "from the source" {
		t.Errorf("the destination holds %q, want the copy", got)
	}
}
