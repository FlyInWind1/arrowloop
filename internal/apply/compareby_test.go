package apply_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	rclonefs "github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// clockJob is a local folder and a backend that gives the current moment as
// every file's time, with a job that starts with the same files on both.
type clockJob struct {
	left, right string
	ends        apply.Ends
	db          *state.DB
	opt         engine.Options
	written     time.Time
}

func newClockJob(t *testing.T, by plan.CompareBy, sums bool) *clockJob {
	t.Helper()
	ctx := context.Background()
	root := t.TempDir()
	j := &clockJob{left: filepath.Join(root, "left"), right: filepath.Join(root, "right")}
	j.written = time.Now().Add(-72 * time.Hour).Truncate(time.Second)
	for _, dir := range []string{j.left, j.right} {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		j.put(t, dir, "a.txt", "AAAA")
		j.put(t, dir, "b.txt", "BBBB")
	}
	left, err := rclonefs.NewFs(ctx, j.left)
	if err != nil {
		t.Fatalf("left fs: %v", err)
	}
	right, err := rclonefs.NewFs(ctx, j.right)
	if err != nil {
		t.Fatalf("right fs: %v", err)
	}
	j.ends = apply.Ends{Left: left, Right: apply.ClockStamped(right, sums)}
	if j.db, err = state.Open(ctx, filepath.Join(root, "state.db")); err != nil {
		t.Fatalf("state: %v", err)
	}
	t.Cleanup(func() { _ = j.db.Close() })
	j.opt = engine.Options{Compare: plan.DefaultOptions()}
	j.opt.Compare.CompareBy = by
	j.opt.Compare.ModWindow = 0
	return j
}

// put writes a file with the time every file of the job has, so only its size
// or its content can tell an edit.
func (j *clockJob) put(t *testing.T, dir, name, body string) {
	t.Helper()
	stamp(t, filepath.Join(dir, name), body, j.written)
}

func (j *clockJob) run(t *testing.T) apply.Result {
	t.Helper()
	_, res, err := engine.Once(context.Background(), j.ends, j.db, j.opt)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if len(res.Skipped) != 0 {
		t.Fatalf("left for later: %+v", res.Skipped)
	}
	return res
}

func (j *clockJob) quiet(t *testing.T) {
	t.Helper()
	if res := j.run(t); res.Copied+res.Moved+res.Trashed+res.Conflicts != 0 {
		t.Errorf("copied %d, moved %d, trashed %d, %d conflicts, wanted nothing to do", res.Copied, res.Moved, res.Trashed, res.Conflicts)
	}
}

func holds(t *testing.T, dir, name, want string) {
	t.Helper()
	got, err := os.ReadFile(filepath.Join(dir, name))
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if string(got) != want {
		t.Errorf("%s holds %q, want %q", filepath.Join(filepath.Base(dir), name), got, want)
	}
}

func everyWay(t *testing.T, run func(t *testing.T, by plan.CompareBy, sums bool)) {
	for _, by := range []plan.CompareBy{plan.CompareSize, plan.CompareContent} {
		for name, sums := range map[string]bool{"with checksums": true, "without checksums": false} {
			t.Run(string(by)+" "+name, func(t *testing.T) { run(t, by, sums) })
		}
	}
}

func TestAJobThatIgnoresTimesSettlesOnABackendThatMakesThemUp(t *testing.T) {
	everyWay(t, func(t *testing.T, by plan.CompareBy, sums bool) {
		j := newClockJob(t, by, sums)
		j.quiet(t)
		j.quiet(t)

		j.put(t, j.left, "a.txt", "longer than before")
		if res := j.run(t); res.Copied != 1 {
			t.Errorf("copied %d files after one edit, want 1", res.Copied)
		}
		holds(t, j.right, "a.txt", "longer than before")
		j.quiet(t)

		j.put(t, j.right, "b.txt", "edited over there")
		j.run(t)
		holds(t, j.left, "b.txt", "edited over there")
		j.quiet(t)

		if err := os.Remove(filepath.Join(j.right, "a.txt")); err != nil {
			t.Fatal(err)
		}
		if res := j.run(t); res.Trashed != 1 {
			t.Errorf("trashed %d files after one deletion, want 1", res.Trashed)
		}
		j.quiet(t)
	})
}

func TestComparingByContentFindsAnEditThatKeepsTheSize(t *testing.T) {
	for name, sums := range map[string]bool{"with checksums": true, "without checksums": false} {
		t.Run(name, func(t *testing.T) {
			j := newClockJob(t, plan.CompareContent, sums)
			j.run(t)
			j.put(t, j.left, "a.txt", "aaaa")
			j.put(t, j.right, "b.txt", "bbbb")
			if res := j.run(t); res.Copied != 2 {
				t.Errorf("copied %d, want both edits", res.Copied)
			}
			holds(t, j.right, "a.txt", "aaaa")
			holds(t, j.left, "b.txt", "bbbb")
			j.quiet(t)

			j.put(t, j.left, "a.txt", "left")
			j.put(t, j.right, "a.txt", "rite")
			if res := j.run(t); res.Conflicts != 1 {
				t.Errorf("%d conflicts after an edit on each side, want 1", res.Conflicts)
			}
			j.quiet(t)
		})
	}
}

func TestComparingBySizeLeavesAnEditThatKeepsTheSize(t *testing.T) {
	j := newClockJob(t, plan.CompareSize, true)
	j.run(t)
	stamp(t, filepath.Join(j.left, "a.txt"), "aaaa", time.Now().Add(-time.Hour))
	j.quiet(t)
	holds(t, j.right, "a.txt", "AAAA")
}

func TestTwoTreesMeetBySizeAlone(t *testing.T) {
	for name, sums := range map[string]bool{"with checksums": true, "without checksums": false} {
		t.Run(name, func(t *testing.T) {
			j := newClockJob(t, plan.CompareSize, sums)
			j.put(t, j.left, "a.txt", "aaaa")
			j.quiet(t)
			j.quiet(t)
			holds(t, j.left, "a.txt", "aaaa")
			holds(t, j.right, "a.txt", "AAAA")
		})
	}
}

// A record of a pair agreed on by size and time holds no checksum, so the
// first run by content has to read both files.
func TestSwitchingAJobToContentFindsPairsThatOnlyLookedTheSame(t *testing.T) {
	j := newClockJob(t, plan.CompareSize, false)
	j.put(t, j.left, "a.txt", "aaaa")
	j.run(t)
	j.opt.Compare.CompareBy = plan.CompareContent
	if res := j.run(t); res.Conflicts != 1 || res.Copied != 0 {
		t.Errorf("%d conflicts and %d copies, want only a conflict for the pair that differs", res.Conflicts, res.Copied)
	}
	j.quiet(t)

	j.put(t, j.right, "b.txt", "bbbb")
	if res := j.run(t); res.Copied != 1 || res.Conflicts != 0 {
		t.Errorf("%d copies and %d conflicts after an edit on one side, want one copy", res.Copied, res.Conflicts)
	}
	holds(t, j.left, "b.txt", "bbbb")
}

// Two folders on one machine give the edited file and the one it replaces the
// same size and time, which is where rclone would skip the copy.
func TestAnEditThatKeepsSizeAndTimeIsSent(t *testing.T) {
	j := newClockJob(t, plan.CompareContent, true)
	right, err := rclonefs.NewFs(context.Background(), j.right)
	if err != nil {
		t.Fatalf("right fs: %v", err)
	}
	j.ends.Right = right
	j.run(t)
	j.put(t, j.left, "a.txt", "aaaa")
	j.run(t)
	holds(t, j.right, "a.txt", "aaaa")
	j.quiet(t)
}

func TestTwoRemotesWithChecksumsMeetBySizeAlone(t *testing.T) {
	j := newClockJob(t, plan.CompareSize, true)
	j.put(t, j.left, "a.txt", "aaaa")
	j.ends.Left = apply.ClockStamped(j.ends.Left, true)
	j.quiet(t)
	j.quiet(t)
}

func TestAMoveJobBySizeKeepsAnEditItCannotSee(t *testing.T) {
	j := newClockJob(t, plan.CompareSize, true)
	j.run(t)
	j.put(t, j.left, "a.txt", "aaaa")
	j.opt.Compare.Direction = plan.LeftToRight
	j.opt.Compare.Mode = plan.ModeMove
	if res := j.run(t); res.Moved != 1 {
		t.Errorf("moved %d, want only the file both sides hold alike", res.Moved)
	}
	holds(t, j.left, "a.txt", "aaaa")
	holds(t, j.right, "a.txt", "AAAA")
}

func TestComparingByNameLeavesAFileBothSidesHold(t *testing.T) {
	for name, sums := range map[string]bool{"with checksums": true, "without checksums": false} {
		t.Run(name, func(t *testing.T) {
			j := newClockJob(t, plan.CompareName, sums)
			j.put(t, j.left, "a.txt", "longer than over there")
			j.quiet(t)

			j.put(t, j.left, "b.txt", "edited here")
			j.quiet(t)
			holds(t, j.right, "a.txt", "AAAA")
			holds(t, j.right, "b.txt", "BBBB")

			j.put(t, j.left, "c.txt", "CCCC")
			if res := j.run(t); res.Copied != 1 {
				t.Errorf("copied %d, want the new file", res.Copied)
			}
			holds(t, j.right, "c.txt", "CCCC")

			if err := os.Remove(filepath.Join(j.left, "c.txt")); err != nil {
				t.Fatal(err)
			}
			if res := j.run(t); res.Trashed != 1 {
				t.Errorf("trashed %d files after one deletion, want 1", res.Trashed)
			}
			j.quiet(t)
		})
	}
}

func TestADeletionByNameDoesNotTakeAnEditWithIt(t *testing.T) {
	j := newClockJob(t, plan.CompareName, true)
	j.run(t)
	j.put(t, j.left, "a.txt", "edited here")
	if err := os.Remove(filepath.Join(j.right, "a.txt")); err != nil {
		t.Fatal(err)
	}
	if res := j.run(t); res.Trashed != 0 || res.Copied != 1 {
		t.Errorf("trashed %d and copied %d, want the edit copied back", res.Trashed, res.Copied)
	}
	holds(t, j.right, "a.txt", "edited here")
}

func TestAMoveJobByNameTakesOnlyWhatTheOtherSideHoldsAlike(t *testing.T) {
	j := newClockJob(t, plan.CompareName, true)
	j.put(t, j.left, "a.txt", "longer than over there")
	j.put(t, j.left, "c.txt", "CCCC")
	j.opt.Compare.Direction = plan.LeftToRight
	j.opt.Compare.Mode = plan.ModeMove
	if res := j.run(t); res.Moved != 2 {
		t.Errorf("moved %d, want the new file and the one both sides hold alike", res.Moved)
	}
	j.quiet(t)
	holds(t, j.left, "a.txt", "longer than over there")
	holds(t, j.right, "a.txt", "AAAA")
	holds(t, j.right, "c.txt", "CCCC")
}

func TestAJobByNameSendsATornCopyAgain(t *testing.T) {
	j := newClockJob(t, plan.CompareName, false)
	j.run(t)
	j.put(t, j.left, "a.txt", "the whole file")
	torn := state.Sent{Side: "right", LeftPath: "a.txt", RightPath: "a.txt", Size: 4}
	if _, err := j.db.InFlux(context.Background(), "a.txt", &torn); err != nil {
		t.Fatal(err)
	}
	j.run(t)
	holds(t, j.right, "a.txt", "the whole file")
	j.quiet(t)
}

func TestSwitchingAJobAwayFromNamesFindsPairsThatDiffer(t *testing.T) {
	j := newClockJob(t, plan.CompareName, true)
	j.put(t, j.left, "a.txt", "longer than over there")
	j.put(t, j.left, "b.txt", "bbbb")
	j.put(t, j.left, "new.txt", "sent")
	j.run(t)
	j.put(t, j.left, "new.txt", "edited")
	j.opt.Compare.CompareBy = plan.CompareContent
	if res := j.run(t); res.Conflicts != 2 || res.Copied != 1 {
		t.Errorf("%d conflicts and %d copies, want conflicts for the two pairs that differ and a copy of the edit", res.Conflicts, res.Copied)
	}
	j.quiet(t)
}
