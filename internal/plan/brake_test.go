package plan

import (
	"context"
	"fmt"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// tree is forty files both sides agreed on, of which the left has since
// deleted some and rewritten others.
func tree(deleted, changed int) (left, right scan.Side, prev map[string]state.Entry) {
	left, right, prev = scan.Side{}, scan.Side{}, map[string]state.Entry{}
	for i := range 40 {
		p := fmt.Sprintf("f%02d.txt", i)
		prev[p] = agreed(p, 10, 10, 0, 0)
		right[p] = live(p, 10, 0)
		switch {
		case i < deleted:
		case i < deleted+changed:
			left[p] = live(p, 99, 0)
		default:
			left[p] = live(p, 10, 0)
		}
	}
	return left, right, prev
}

func refused(t *testing.T, left, right scan.Side, prev map[string]state.Entry, opt Options) *BrakeError {
	t.Helper()
	_, err := Build(context.Background(), listing(left), listing(right), prev, opt)
	var brake *BrakeError
	if !asBrake(err, &brake) {
		t.Fatalf("got %v, want a brake to refuse", err)
	}
	return brake
}

func TestChangeBrakeTrips(t *testing.T) {
	left, right, prev := tree(0, 5)
	if _, err := Build(context.Background(), listing(left), listing(right), prev, noQuiet()); err != nil {
		t.Errorf("overwriting 5 of 40 should pass the brake, got %v", err)
	}

	left, right, prev = tree(0, 30)
	brake := refused(t, left, right, prev, noQuiet())
	if brake.Kind != BrakeChange || brake.Count != 30 || brake.OnRight != 30 {
		t.Errorf("the %s brake counted %d, %d of them on the right; want 30 overwrites, all on the right",
			brake.Kind, brake.Count, brake.OnRight)
	}
	if len(brake.Paths) != 30 {
		t.Errorf("the refusal names %d files, want all 30", len(brake.Paths))
	}

	off := noQuiet()
	off.ChangePercent = 0
	if _, err := Build(context.Background(), listing(left), listing(right), prev, off); err != nil {
		t.Errorf("a brake set to zero refused anyway: %v", err)
	}
}

func TestNewFilesAreNoChange(t *testing.T) {
	left, right, prev := tree(0, 0)
	for i := range 60 {
		p := fmt.Sprintf("new%02d.txt", i)
		left[p] = live(p, 10, 0)
	}
	if _, err := Build(context.Background(), listing(left), listing(right), prev, noQuiet()); err != nil {
		t.Errorf("sixty new files tripped a brake: %v", err)
	}
}

func TestApprovalCoversOnlyWhatWasShown(t *testing.T) {
	left, right, prev := tree(30, 0)
	shown := refused(t, left, right, prev, noQuiet())

	opt := noQuiet()
	opt.Approved = []string{shown.Mark}
	if _, err := Build(context.Background(), listing(left), listing(right), prev, opt); err != nil {
		t.Fatalf("the approved change was refused again: %v", err)
	}

	// One more file went since the approval was given.
	delete(left, "f35.txt")
	again := refused(t, left, right, prev, opt)
	if again.Mark == shown.Mark {
		t.Error("a different set of deletions carries the same mark")
	}
}

func TestApprovedEmptySideDeletesTheOther(t *testing.T) {
	_, right, prev := tree(0, 0)
	_, err := Build(context.Background(), listing(scan.Side{}), listing(right), prev, noQuiet())
	var empty *EmptySideError
	if !asEmpty(err, &empty) {
		t.Fatalf("got %v, want the empty side refused", err)
	}

	opt := noQuiet()
	opt.Approved = []string{empty.Mark()}
	p, err := Build(context.Background(), listing(scan.Side{}), listing(right), prev, opt)
	if err != nil {
		t.Fatalf("the accepted empty side was refused: %v", err)
	}
	if len(p.Actions) != 40 || p.Actions[0].Kind != Delete || p.Actions[0].Dst != Right {
		t.Errorf("got %d actions starting with %v on the %v, want 40 deletions on the right",
			len(p.Actions), p.Actions[0].Kind, p.Actions[0].Dst)
	}
}

func TestTakeBackReversesWhatWasRefused(t *testing.T) {
	left, right, prev := tree(12, 14)
	opt := noQuiet()
	opt.Unbraked = true
	p, err := Build(context.Background(), listing(left), listing(right), prev, opt)
	if err != nil {
		t.Fatalf("an unbraked plan was refused: %v", err)
	}

	gone := TakeBack(p, BrakeDelete)
	if len(gone.Actions) != 12 {
		t.Fatalf("took back %d deletions, want 12", len(gone.Actions))
	}
	for _, a := range gone.Actions {
		if a.Kind != Copy || a.Src != Right || a.Dst != Left || a.SrcPath != a.Path || a.DstPath != a.Path {
			t.Fatalf("%q comes back as %v from the %v to the %v, want a copy from the right to the left", a.Path, a.Kind, a.Src, a.Dst)
		}
	}

	edited := TakeBack(p, BrakeChange)
	if len(edited.Actions) != 14 {
		t.Fatalf("took back %d overwrites, want 14", len(edited.Actions))
	}
	for _, a := range edited.Actions {
		if a.Kind != Copy || a.Src != Right || a.Dst != Left {
			t.Fatalf("%q comes back as %v from the %v, want the right side's version copied over the left", a.Path, a.Kind, a.Src)
		}
	}
}

func TestTakeBackOfAnEmptySideRefillsIt(t *testing.T) {
	_, right, prev := tree(0, 0)
	opt := noQuiet()
	opt.Unbraked = true
	p, err := Build(context.Background(), listing(scan.Side{}), listing(right), prev, opt)
	if err != nil {
		t.Fatalf("an unbraked plan was refused: %v", err)
	}
	back := TakeBack(p, BrakeEmpty)
	if len(back.Actions) != 40 || back.Actions[0].Dst != Left {
		t.Errorf("got %d copies towards the %v, want 40 towards the left", len(back.Actions), back.Actions[0].Dst)
	}
}

// A Move job that overwrites and a conflict the newer version wins replace a
// file as much as a copy does. One that sets the old file aside does not.
func TestEveryOverwriteCountsForTheChangeBrake(t *testing.T) {
	left, right, prev := tree(0, 30)
	move := noQuiet()
	move.Direction, move.Mode = LeftToRight, ModeMove
	if brake := refused(t, left, right, prev, move); brake.Kind != BrakeChange || brake.Count != 30 || brake.OnRight != 30 {
		t.Errorf("a Move job: the %s brake counted %d, %d on the right, want 30 overwrites on the right", brake.Kind, brake.Count, brake.OnRight)
	}

	for p, e := range right {
		if left[p].Size != e.Size {
			right[p] = live(p, 77, time.Hour)
		}
	}
	newer := noQuiet()
	newer.NewerWins = true
	brake := refused(t, left, right, prev, newer)
	if brake.Kind != BrakeChange || brake.Count != 30 || brake.OnLeft != 30 || len(brake.Paths) != 30 || brake.Paths[0] == "" {
		t.Errorf("newer wins: the %s brake counted %d, %d on the left, paths %v, want 30 overwrites on the left", brake.Kind, brake.Count, brake.OnLeft, brake.Paths)
	}
	for name, opt := range map[string]Options{"keeping both": noQuiet(), "a move that sets aside": move} {
		if _, err := Build(context.Background(), listing(left), listing(right), prev, opt); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
}

// Both versions of a conflict changed, so neither side holds the one to go back
// to.
func TestTakeBackLeavesConflictsAlone(t *testing.T) {
	left, right, prev := tree(0, 12)
	right["f00.txt"] = live("f00.txt", 77, time.Hour)
	opt := noQuiet()
	opt.Unbraked, opt.NewerWins = true, true
	p, err := Build(context.Background(), listing(left), listing(right), prev, opt)
	if err != nil {
		t.Fatalf("build: %v", err)
	}
	back := TakeBack(p, BrakeChange)
	if len(back.Actions) != 11 {
		t.Errorf("took back %d overwrites, want the 11 that are no conflict", len(back.Actions))
	}
}

func TestApprovalCoversOnlyTheVersionsShown(t *testing.T) {
	for name, c := range map[string]struct {
		deleted, changed int
		touch            func(left, right scan.Side)
	}{
		"the new version was rewritten":    {0, 30, func(left, _ scan.Side) { left["f00.txt"] = live("f00.txt", 77, 0) }},
		"the new version has another time": {0, 30, func(left, _ scan.Side) { left["f00.txt"] = live("f00.txt", 99, time.Hour) }},
		"the version to go was rewritten":  {0, 30, func(_, right scan.Side) { right["f00.txt"] = live("f00.txt", 77, 0) }},
		"the file to delete was rewritten": {30, 0, func(_, right scan.Side) { right["f00.txt"] = live("f00.txt", 77, 0) }},
	} {
		t.Run(name, func(t *testing.T) {
			left, right, prev := tree(c.deleted, c.changed)
			opt := noQuiet()
			opt.Direction, opt.Mode = LeftToRight, ModeMirror
			opt.Approved = []string{refused(t, left, right, prev, opt).Mark}
			if _, err := Build(context.Background(), listing(left), listing(right), prev, opt); err != nil {
				t.Fatalf("the approved change was refused again: %v", err)
			}
			c.touch(left, right)
			refused(t, left, right, prev, opt)
		})
	}
}

// Some storages make up the times they give, and a job that ignores them could
// never be let run if they counted.
func TestApprovalIgnoresTimesTheJobDoesNotGoBy(t *testing.T) {
	left, right, prev := tree(0, 30)
	opt := noQuiet()
	opt.CompareBy = CompareSize
	opt.Approved = []string{refused(t, left, right, prev, opt).Mark}
	left["f00.txt"] = live("f00.txt", 99, time.Hour)
	if _, err := Build(context.Background(), listing(left), listing(right), prev, opt); err != nil {
		t.Errorf("another time for the same file: %v", err)
	}
}

func TestApprovalOfAnEmptySideCoversOnlyTheFilesShown(t *testing.T) {
	_, right, prev := tree(0, 0)
	opt := noQuiet()
	var empty *EmptySideError
	if _, err := Build(context.Background(), listing(scan.Side{}), listing(right), prev, opt); !asEmpty(err, &empty) {
		t.Fatalf("got %v, want the empty side refused", err)
	}
	opt.Approved = []string{empty.Mark()}
	right["f00.txt"] = live("f00.txt", 77, 0)
	if _, err := Build(context.Background(), listing(scan.Side{}), listing(right), prev, opt); !asEmpty(err, &empty) {
		t.Errorf("a file rewritten since: got %v, want the empty side refused again", err)
	}
}
