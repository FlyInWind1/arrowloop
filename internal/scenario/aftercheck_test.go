package scenario

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"testing/iotest"
	"time"

	rclonefs "github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// savedDuring is somebody saving into the source while a run copies: each
// finished step does the next of its writes.
type savedDuring struct {
	logged
	mu     sync.Mutex
	writes []func()
}

func (s *savedDuring) Did(string, string, string, string, int, int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.writes) > 0 {
		s.writes[0]()
		s.writes = s.writes[1:]
	}
}

func aMirror(t *testing.T) *directed {
	t.Helper()
	j := oneWay(t, plan.LeftToRight)
	j.opt.Compare.Mode = plan.ModeMirror
	write(t, j.left, "seed.txt", "there before the run")
	j.run(t)
	return j
}

func (d *directed) runChecked(t *testing.T, s *savedDuring) apply.Result {
	t.Helper()
	res, _ := d.runCheckedFound(t, s)
	return res
}

func (d *directed) runCheckedFound(t *testing.T, s *savedDuring) (apply.Result, engine.Found) {
	t.Helper()
	ctx := context.Background()
	_, res, err := engine.OnceWatched(ctx, d.ends, d.db, d.opt, s)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	res, found, err := engine.CheckAfter(ctx, d.ends, d.db, d.opt, s, res)
	if err != nil {
		t.Fatalf("check: %v", err)
	}
	return res, found
}

func checkLine(t *testing.T, res apply.Result) apply.Entry {
	t.Helper()
	var found []apply.Entry
	for _, e := range res.Entries {
		if e.Kind == engine.KindCheck {
			found = append(found, e)
		}
	}
	if len(found) != 1 {
		t.Fatalf("the run has %d lines about the check, want one: %+v", len(found), res.Entries)
	}
	return found[0]
}

func onRight(d *directed, name string) bool {
	_, err := os.Stat(filepath.Join(d.right, name))
	return err == nil
}

// A run plans from the listing it took at its start, so a file saved into the
// source while it copies is not carried, and the run ends well without naming
// it. Only the next run finds it.
func TestAFileSavedWhileAMirrorRunsWaitsForTheNextRunUnmentioned(t *testing.T) {
	j := aMirror(t)
	write(t, j.left, "first.txt", "makes the run copy something")
	s := &savedDuring{writes: []func(){func() { write(t, j.left, "late.txt", "saved while the run went") }}}

	_, res, err := engine.OnceWatched(context.Background(), j.ends, j.db, j.opt, s)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if len(res.Skipped) != 0 || onRight(j, "late.txt") {
		t.Fatalf("the run took notice of the late file: skipped %+v", res.Skipped)
	}
	if _, res := j.run(t); res.Copied != 1 || !onRight(j, "late.txt") {
		t.Errorf("the next run did not carry the late file: %d copied", res.Copied)
	}
}

func TestTheCheckAfterARunCarriesAFileSavedWhileItRan(t *testing.T) {
	j := aMirror(t)
	write(t, j.left, "first.txt", "makes the run copy something")
	s := &savedDuring{writes: []func(){func() { write(t, j.left, "late.txt", "saved while the run went") }}}

	res := j.runChecked(t, s)
	if !onRight(j, "late.txt") {
		t.Fatal("the late file is still not on the destination")
	}
	if res.Copied != 2 || len(res.Skipped) != 0 {
		t.Errorf("the run counts %d copied and %+v left, want both files copied and nothing left", res.Copied, res.Skipped)
	}
	if line := checkLine(t, res); line.Code != "afterCheckCarried" || line.Vars["count"] != "1" {
		t.Errorf("the check says %q with %v, want it to name the one file it carried", line.Code, line.Vars)
	}
}

func TestTheCheckSaysTheSidesMatchWhenNothingIsLeft(t *testing.T) {
	j := aMirror(t)
	write(t, j.left, "first.txt", "makes the run copy something")

	res := j.runChecked(t, &savedDuring{})
	if res.Copied != 1 {
		t.Errorf("the check copied something more: %d copied", res.Copied)
	}
	if line := checkLine(t, res); line.Code != "afterCheckSame" || line.Note != "Checked both sides after the run: they match." {
		t.Errorf("the check says %q (%s), want that the sides match", line.Note, line.Code)
	}
}

func TestTheCheckCountsTheDeletionsWaitingForAnAnswer(t *testing.T) {
	j := aMirror(t)
	j.opt.Compare.ConfirmDeletes = true
	write(t, j.left, "gone.txt", "deleted on the source later")
	j.run(t)
	if err := os.Remove(filepath.Join(j.left, "gone.txt")); err != nil {
		t.Fatal(err)
	}

	res, found := j.runCheckedFound(t, &savedDuring{})
	if !onRight(j, "gone.txt") {
		t.Fatal("the check carried a deletion nobody confirmed")
	}
	if !found.Compared || len(found.Differ) != 0 {
		t.Errorf("the check returns %+v, want no path that differs", found)
	}
	if line := checkLine(t, res); line.Code != "afterCheckWaiting" || line.Vars["count"] != "1" {
		t.Errorf("the check says %q with %v, want it to count the waiting deletion", line.Code, line.Vars)
	}
}

// The second pass is the only one. What is saved during it is still there
// when the check ends, and the run leaves it for later by name.
func TestWhatStillDiffersAfterTheSecondPassIsLeftForLaterByName(t *testing.T) {
	j := aMirror(t)
	write(t, j.left, "first.txt", "makes the run copy something")
	s := &savedDuring{writes: []func(){
		func() { write(t, j.left, "late.txt", "saved while the run went") },
		func() { write(t, j.left, "later.txt", "saved while the second pass went") },
	}}

	res, found := j.runCheckedFound(t, s)
	if !found.Compared || len(found.Differ) != 1 || found.Differ[0] != "later.txt" {
		t.Errorf("the check returns %+v, want later.txt as the one path that differs", found)
	}
	if !onRight(j, "late.txt") || onRight(j, "later.txt") {
		t.Fatal("the check did not stop after one more pass")
	}
	if len(res.Skipped) != 1 || res.Skipped[0].Path != "later.txt" || res.Skipped[0].Reason.Code != "stillDiffers" {
		t.Fatalf("the run left %+v, want later.txt as still differing", res.Skipped)
	}
	if line := checkLine(t, res); line.Code != "afterCheckDiffer" || line.Vars["count"] != "1" {
		t.Errorf("the check says %q with %v, want it to count the one file that differs", line.Code, line.Vars)
	}
	if noteOf(t, res.Entries, "skip", "later.txt") == "" {
		t.Error("the file that still differs has no line of its own")
	}
}

// A file the run already left for later is not named a second time.
func TestAFileTheRunLeftForLaterIsNotCountedTwice(t *testing.T) {
	j := aMirror(t)
	j.opt.Compare.QuietPeriod = 365 * 24 * time.Hour
	write(t, j.left, "busy.txt", "still being written")

	res := j.runChecked(t, &savedDuring{})
	if len(res.Skipped) != 1 || res.Skipped[0].Reason.Code != "settling" {
		t.Fatalf("the run left %+v, want busy.txt once, as settling", res.Skipped)
	}
	if line := checkLine(t, res); line.Code != "afterCheckDiffer" || line.Vars["count"] != "1" {
		t.Errorf("the check says %q with %v, want the settling file counted", line.Code, line.Vars)
	}
}

// When the sides changed during the run so much that a safety brake refuses
// the plan, the check carries nothing and says why.
func TestACheckTheBrakeRefusesCarriesNothingAndSaysWhy(t *testing.T) {
	j := aMirror(t)
	for _, name := range []string{"a.txt", "b.txt", "c.txt", "d.txt", "e.txt"} {
		write(t, j.left, name, name)
	}
	j.run(t)
	j.opt.Compare.BrakePercent = 50
	j.opt.Compare.BrakeFloor = 1
	write(t, j.left, "first.txt", "makes the run copy something")
	s := &savedDuring{writes: []func(){func() {
		for _, name := range []string{"a.txt", "b.txt", "c.txt", "d.txt", "e.txt"} {
			if err := os.Remove(filepath.Join(j.left, name)); err != nil {
				t.Errorf("remove: %v", err)
			}
		}
	}}}

	res, found := j.runCheckedFound(t, s)
	if found.Compared {
		t.Error("a check the brake refused says it compared the sides")
	}
	if res.Trashed != 0 || !onRight(j, "a.txt") {
		t.Fatalf("the check removed files a brake refused: %d trashed", res.Trashed)
	}
	if line := checkLine(t, res); line.Code != "afterCheckFailed" || line.Vars["error"] == "" {
		t.Errorf("the check says %q with %v, want why it could not check", line.Code, line.Vars)
	}
}

// growing is a source whose one file grows under every copy of it.
type growing struct {
	rclonefs.Fs
	path string
}

func (f growing) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	o, err := f.Fs.NewObject(ctx, remote)
	if err != nil || remote != f.path {
		return o, err
	}
	return growingObject{o}, nil
}

type growingObject struct{ rclonefs.Object }

func (growingObject) Open(context.Context, ...rclonefs.OpenOption) (io.ReadCloser, error) {
	return io.NopCloser(iotest.ErrReader(errors.New("can't copy - source file is being updated (size changed from 4 to 9)"))), nil
}

// A file written to while it is copied counts once a run, however many passes
// the run makes, so with the check on it still counts as left only from the
// third run in a row. Until then the check names it as differing and the run
// does not count it.
func TestWithTheCheckOnAFileBeingWrittenCountsAsLeftOnlyFromTheThirdRun(t *testing.T) {
	j := aMirror(t)
	write(t, j.left, "app.log", "AAAA")
	j.ends.Left = growing{Fs: j.ends.Left, path: "app.log"}

	for run := 1; run <= 3; run++ {
		res, found := j.runCheckedFound(t, &savedDuring{})
		var lines []apply.Entry
		for _, e := range res.Entries {
			if e.Path == "app.log" {
				lines = append(lines, e)
			}
		}
		if len(found.Differ) != 1 || found.Differ[0] != "app.log" {
			t.Errorf("run %d: the check found %+v, want app.log still differing", run, found)
		}
		if len(lines) != 1 {
			t.Fatalf("run %d has %d lines about the file, want one: %+v", run, len(lines), lines)
		}
		if run < 3 {
			if lines[0].Kind != apply.KindChanging || len(res.Skipped) != 0 {
				t.Errorf("run %d says %+v and leaves %+v, want the file named and nothing left", run, lines[0], res.Skipped)
			}
			continue
		}
		if lines[0].Code != "inFlux" || len(res.Skipped) != 1 {
			t.Errorf("run %d says %+v and leaves %+v, want the file left for later", run, lines[0], res.Skipped)
		}
	}
}
