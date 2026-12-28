package apply

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	rclonefs "github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// relocate is a plan that moves a file from the left to the right, as a scan
// finds it on both sides.
func (j *copyJob) relocate(t *testing.T, name string) *plan.Plan {
	t.Helper()
	entry := func(f rclonefs.Fs) *scan.Entry {
		l, err := scan.List(context.Background(), f, scan.Options{})
		if err != nil {
			t.Fatalf("list: %v", err)
		}
		return l.Files[name]
	}
	return &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Relocate, Path: name, Src: plan.Left, Dst: plan.Right, SrcPath: name, DstPath: name,
		LeftNow: entry(j.ends.Left), RightNow: entry(j.ends.Right),
	}}}
}

func content(t *testing.T, path string) string {
	t.Helper()
	body, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	return string(body)
}

func TestASourceSavedOnceItsCopyLandedIsNotMovedAway(t *testing.T) {
	for name, stamp := range map[string]time.Duration{"in the same second": 0, "later": time.Minute} {
		t.Run(name, func(t *testing.T) {
			j := newCopyJob(t)
			writeAt(t, filepath.Join(j.left, "log.txt"), "AAAA", j.stamp)
			reads := 0
			j.ends.Left = rewritten{Fs: j.ends.Left, dir: j.left, stamp: j.stamp.Add(stamp), reads: &reads}

			res, err := j.run(context.Background(), j.relocate(t, "log.txt"))
			if err != nil {
				t.Fatalf("run: %v", err)
			}
			if got := content(t, filepath.Join(j.left, "log.txt")); got != "BBBB" {
				t.Errorf("the source holds %q, want what was saved there", got)
			}
			if res.Moved != 0 {
				t.Errorf("the run counts %d files as moved", res.Moved)
			}
		})
	}
}

func TestAMovedFileLeavesTheSourceOnceItsCopyIsConfirmed(t *testing.T) {
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.left, "log.txt"), "AAAA", j.stamp)

	res, err := j.run(context.Background(), j.relocate(t, "log.txt"))
	if err != nil || len(res.Skipped) != 0 || res.Moved != 1 {
		t.Fatalf("run: %+v, %v", res, err)
	}
	if _, err := os.Stat(filepath.Join(j.left, "log.txt")); !os.IsNotExist(err) {
		t.Errorf("the source still holds the file: %v", err)
	}
	if got := content(t, filepath.Join(j.right, "log.txt")); got != "AAAA" {
		t.Errorf("the destination holds %q", got)
	}
	if j.recorded(t, "log.txt") {
		t.Error("a record stays for a file the source no longer holds")
	}
}

// arrived is a plan that takes a file both sides hold off the left one, on size
// and time alone.
func (j *copyJob) arrived(t *testing.T, name string) *plan.Plan {
	t.Helper()
	p := j.relocate(t, name)
	p.Actions[0].Arrived, p.Actions[0].Unproven = true, true
	return p
}

func TestAnUnprovenPairWithOtherContentIsSentAndTheDestinationsVersionKept(t *testing.T) {
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.left, "scan.pdf"), "left", j.stamp)
	writeAt(t, filepath.Join(j.right, "scan.pdf"), "rite", j.stamp)

	res, err := j.run(context.Background(), j.arrived(t, "scan.pdf"))
	if err != nil || len(res.Skipped) != 0 {
		t.Fatalf("run: %+v, %v", res.Skipped, err)
	}
	if got := content(t, filepath.Join(j.right, "scan.pdf")); got != "left" {
		t.Errorf("the destination holds %q, want the source's version", got)
	}
	aside, _ := filepath.Glob(filepath.Join(j.right, "scan.conflict-right-*.pdf"))
	if len(aside) != 1 || content(t, aside[0]) != "rite" {
		t.Errorf("the destination's own version was not kept beside it: %v", aside)
	}
}

func TestAnUnprovenPairWithTheSameContentLeavesTheSource(t *testing.T) {
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.left, "scan.pdf"), "same", j.stamp)
	writeAt(t, filepath.Join(j.right, "scan.pdf"), "same", j.stamp)

	res, err := j.run(context.Background(), j.arrived(t, "scan.pdf"))
	if err != nil || len(res.Skipped) != 0 || res.Moved != 1 || res.Copied != 0 {
		t.Fatalf("run: %+v, %v", res, err)
	}
	if _, err := os.Stat(filepath.Join(j.left, "scan.pdf")); !os.IsNotExist(err) {
		t.Errorf("the source still holds the file: %v", err)
	}
}

// both puts one file into the left folder, and a copy of it into the right one
// unless that is the same folder.
func (j *copyJob) both(t *testing.T, name string) {
	t.Helper()
	writeAt(t, filepath.Join(j.left, name), "AAAA", j.stamp)
	writeAt(t, filepath.Join(j.right, name), "AAAA", j.stamp)
}

func TestASourceThatIsTheDestinationTooIsNotEmptied(t *testing.T) {
	j := newCopyJob(t)
	j.ends.Right, j.right, j.ends.Unsure = j.ends.Left, j.left, true
	j.both(t, "log.txt")
	p := j.relocate(t, "log.txt")
	p.Actions[0].Arrived = true

	_, err := j.run(context.Background(), p)
	if err == nil || !strings.Contains(err.Error(), "the same folder") {
		t.Errorf("run: %v, want it to stop over the two sides being one", err)
	}
	if got := content(t, filepath.Join(j.left, "log.txt")); got != "AAAA" {
		t.Errorf("the only copy holds %q", got)
	}
	if left, _ := os.ReadDir(j.left); len(left) != 1 {
		t.Errorf("left behind: %v", left)
	}
}

func TestSidesThatOnlyMightBeOneStillMove(t *testing.T) {
	j := newCopyJob(t)
	j.ends.Unsure = true
	j.both(t, "log.txt")
	p := j.relocate(t, "log.txt")
	p.Actions[0].Arrived = true

	res, err := j.run(context.Background(), p)
	if err != nil || len(res.Skipped) != 0 || res.Moved != 1 {
		t.Fatalf("run: %+v, %v", res, err)
	}
	if _, err := os.Stat(filepath.Join(j.left, "log.txt")); !os.IsNotExist(err) {
		t.Errorf("the source still holds the file: %v", err)
	}
	if left, _ := filepath.Glob(filepath.Join(j.left, ".arrowloop", "*.tmp")); len(left) != 0 {
		t.Errorf("left behind on the source: %v", left)
	}
	if right, _ := os.ReadDir(j.right); len(right) != 1 {
		t.Errorf("the destination holds %v", right)
	}
}
