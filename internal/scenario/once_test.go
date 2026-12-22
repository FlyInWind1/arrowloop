package scenario

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// delivered is a one-way job that has already sent notes.txt and other.txt
// once, and hands back its source and destination folders.
func delivered(t *testing.T, dir plan.Direction) (j *directed, src, dst string) {
	t.Helper()
	j = oneWay(t, dir)
	j.opt.Compare.Mode = plan.ModeOnce
	src, dst = j.left, j.right
	if dir == plan.RightToLeft {
		src, dst = j.right, j.left
	}
	write(t, src, "notes.txt", "first")
	write(t, src, "other.txt", "sent as well")
	if _, res := j.run(t); res.Copied != 2 {
		t.Fatalf("new files did not travel: %d copied", res.Copied)
	}
	return j, src, dst
}

func drop(t *testing.T, dir, name string) {
	t.Helper()
	if err := os.Remove(filepath.Join(dir, name)); err != nil {
		t.Fatalf("remove: %v", err)
	}
}

func names(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatalf("read dir: %v", err)
	}
	var out []string
	for _, e := range entries {
		if !e.IsDir() {
			out = append(out, e.Name())
		}
	}
	return out
}

func settled(t *testing.T, j *directed) {
	t.Helper()
	for range 2 {
		p, res := j.run(t)
		if len(p.Actions) != 0 || res.Copied != 0 || res.Trashed != 0 {
			t.Fatalf("the job did not leave the destination alone: %+v", p.Actions)
		}
	}
}

func TestOnceDoesNotBringBackWhatTheDestinationDeleted(t *testing.T) {
	for _, dir := range []plan.Direction{plan.LeftToRight, plan.RightToLeft} {
		t.Run(dir.String(), func(t *testing.T) {
			j, src, dst := delivered(t, dir)
			drop(t, dst, "notes.txt")
			settled(t, j)
			if got := names(t, dst); len(got) != 1 || got[0] != "other.txt" {
				t.Errorf("the destination holds %v, want only other.txt", got)
			}
			if got := readFile(t, src, "notes.txt"); got != "first" {
				t.Errorf("the source was written to: %q", got)
			}
		})
	}
}

func TestOnceLeavesTheDestinationsEditAlone(t *testing.T) {
	j, src, dst := delivered(t, plan.LeftToRight)
	write(t, dst, "notes.txt", "edited on the destination")
	settled(t, j)
	if got := readFile(t, dst, "notes.txt"); got != "edited on the destination" {
		t.Errorf("the edit was overwritten: %q", got)
	}
	if got := readFile(t, src, "notes.txt"); got != "first" {
		t.Errorf("the source was written to: %q", got)
	}
}

func TestOnceLeavesARenameOnTheDestinationAlone(t *testing.T) {
	j, src, dst := delivered(t, plan.LeftToRight)
	if err := os.Rename(filepath.Join(dst, "notes.txt"), filepath.Join(dst, "sorted.txt")); err != nil {
		t.Fatalf("rename: %v", err)
	}
	settled(t, j)
	if got := names(t, dst); strings.Join(got, " ") != "other.txt sorted.txt" {
		t.Errorf("the destination holds %v", got)
	}
	if got := names(t, src); strings.Join(got, " ") != "notes.txt other.txt" {
		t.Errorf("the source holds %v", got)
	}
}

func TestOnceKeepsRunningWhenTheDestinationIsClearedOut(t *testing.T) {
	j, src, dst := delivered(t, plan.LeftToRight)
	drop(t, dst, "notes.txt")
	drop(t, dst, "other.txt")
	settled(t, j)

	write(t, src, "new.txt", "came later")
	j.run(t)
	if got := names(t, dst); len(got) != 1 || got[0] != "new.txt" {
		t.Errorf("the destination holds %v, want only new.txt", got)
	}
}

func TestOnceSendsAFileAgainAfterAChangeOnTheSource(t *testing.T) {
	j, src, dst := delivered(t, plan.LeftToRight)
	drop(t, dst, "notes.txt")
	j.run(t)

	write(t, src, "notes.txt", "second version")
	if _, res := j.run(t); res.Copied != 1 {
		t.Fatalf("the new version did not travel: %d copied", res.Copied)
	}
	if got := readFile(t, dst, "notes.txt"); got != "second version" {
		t.Errorf("the destination holds %q", got)
	}
	settled(t, j)
}

func TestOnceKeepsBothVersionsWhenBothSidesChanged(t *testing.T) {
	j, src, dst := delivered(t, plan.LeftToRight)
	write(t, src, "notes.txt", "second version")
	write(t, dst, "notes.txt", "edited on the destination")
	if _, res := j.run(t); res.Copied != 1 {
		t.Fatalf("the new version did not travel: %d copied", res.Copied)
	}
	if got := readFile(t, dst, "notes.txt"); got != "second version" {
		t.Errorf("the plain name holds %q, want the source's version", got)
	}
	var kept string
	for _, name := range names(t, dst) {
		if name != "notes.txt" && name != "other.txt" {
			kept = name
		}
	}
	if kept == "" {
		t.Fatalf("the destination's version is gone: %v", names(t, dst))
	}
	if got := readFile(t, dst, kept); got != "edited on the destination" {
		t.Errorf("%s holds %q", kept, got)
	}
	if got := names(t, src); strings.Join(got, " ") != "notes.txt other.txt" {
		t.Errorf("the source holds %v", got)
	}
	settled(t, j)
}

// Two phones sending into one folder both have an IMG_0001.jpg of their own.
func TestTwoOnceJobsIntoOneFolderSettle(t *testing.T) {
	first, _, dst := delivered(t, plan.LeftToRight)
	second := oneWay(t, plan.LeftToRight)
	second.opt.Compare.Mode = plan.ModeOnce
	second.right, second.ends.Right = first.right, first.ends.Right
	write(t, second.left, "notes.txt", "from the other phone")
	if _, res := second.run(t); res.Copied != 1 {
		t.Fatalf("the second job sent %d files, want 1", res.Copied)
	}
	settled(t, first)
	settled(t, second)
	if got := names(t, dst); len(got) != 3 {
		t.Errorf("the destination holds %v, want both versions of notes.txt and other.txt", got)
	}
}

func TestOnceLeavesTheDestinationsCopyWhenTheSourceDeletes(t *testing.T) {
	j, src, dst := delivered(t, plan.LeftToRight)
	drop(t, src, "notes.txt")
	settled(t, j)
	if got := readFile(t, dst, "notes.txt"); got != "first" {
		t.Errorf("the destination holds %q", got)
	}
}
