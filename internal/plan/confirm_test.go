package plan

import (
	"context"
	"slices"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

func confirming() Options {
	opt := noQuiet()
	opt.ConfirmDeletes = true
	return opt
}

func kinds(p *Plan) map[Kind]int {
	out := map[Kind]int{}
	for _, a := range p.Actions {
		out[a.Kind]++
	}
	return out
}

func TestUnconfirmedDeletionsWaitWhileTheRestRuns(t *testing.T) {
	left, right, prev := tree(30, 3)
	p, err := Build(context.Background(), listing(left), listing(right), prev, confirming())
	if err != nil {
		t.Fatalf("thirty deletions that only wait tripped a brake: %v", err)
	}
	if got := kinds(p); got[Delete] != 0 || got[Copy] != 3 {
		t.Errorf("the plan holds %v, want the three copies and no deletion", got)
	}
	if len(p.Waiting) != 30 || p.Waiting[0] != "f00.txt" {
		t.Errorf("waiting are %v, want the thirty deleted files", p.Waiting)
	}
}

func TestAPlanToConfirmListsTheDeletions(t *testing.T) {
	left, right, prev := tree(30, 0)
	opt := confirming()
	opt.Confirming = true
	p, err := Build(context.Background(), listing(left), listing(right), prev, opt)
	if err != nil {
		t.Fatalf("a plan somebody confirms by hand tripped a brake: %v", err)
	}
	if got := kinds(p); got[Delete] != 30 || len(p.Waiting) != 0 {
		t.Errorf("the plan holds %v with %d waiting, want thirty deletions to pick from", got, len(p.Waiting))
	}
}

func TestARecordGoneOnBothSidesDoesNotWait(t *testing.T) {
	left, right, prev := tree(1, 0)
	delete(right, "f00.txt")
	p, err := Build(context.Background(), listing(left), listing(right), prev, confirming())
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Actions) != 1 || len(p.Waiting) != 0 {
		t.Errorf("got %d actions and %v waiting, want only the record cleared", len(p.Actions), p.Waiting)
	}
}

func TestTheChangeBrakeStillRefusesWhileDeletionsWait(t *testing.T) {
	left, right, prev := tree(0, 30)
	if brake := refused(t, left, right, prev, confirming()); brake.Kind != BrakeChange {
		t.Errorf("the %s brake refused, want the one for overwrites", brake.Kind)
	}
}

func TestAnApprovedDeletionDoesNotWaitAgain(t *testing.T) {
	left, right, prev := tree(30, 0)
	opt := confirming()
	opt.Approved = []string{refused(t, left, right, prev, noQuiet()).Mark}
	p, err := Build(context.Background(), listing(left), listing(right), prev, opt)
	if err != nil {
		t.Fatal(err)
	}
	if got := kinds(p); got[Delete] != 30 {
		t.Errorf("the plan holds %v, want the thirty approved deletions", got)
	}

	_, err = Build(context.Background(), listing(scan.Side{}), listing(right), prev, confirming())
	var empty *EmptySideError
	if !asEmpty(err, &empty) {
		t.Fatalf("got %v, want the empty side refused", err)
	}
	opt.Approved = []string{empty.Mark()}
	if p, err = Build(context.Background(), listing(scan.Side{}), listing(right), prev, opt); err != nil {
		t.Fatal(err)
	}
	if got := kinds(p); got[Delete] != 40 {
		t.Errorf("the plan holds %v, want all forty deleted after the empty side was approved", got)
	}
}

func TestAMirrorsDeletionsWaitToo(t *testing.T) {
	left := scan.Side{"a.txt": live("a.txt", 10, 0)}
	right := scan.Side{"a.txt": live("a.txt", 10, 0), "extra.txt": live("extra.txt", 5, 0)}
	opt := confirming()
	opt.Direction, opt.Mode = LeftToRight, ModeMirror
	p, err := Build(context.Background(), listing(left), listing(right), map[string]state.Entry{}, opt)
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(p.Waiting, []string{"extra.txt"}) || kinds(p)[Delete] != 0 {
		t.Errorf("waiting are %v beside %v, want extra.txt to wait", p.Waiting, kinds(p))
	}
}

func TestFolderRemovalsWaitWithTheFiles(t *testing.T) {
	p := &Plan{holding: true}
	p.SetDirs([]DirAction{
		{Kind: MakeDir, Path: "new", DstPath: "new", Dst: Right},
		{Kind: RemoveDir, Path: "old", DstPath: "old", Dst: Right},
		{Kind: RemoveDir, Path: "gone"},
	})
	if len(p.Dirs) != 2 || !slices.Equal(p.Waiting, []string{"old"}) {
		t.Errorf("the plan keeps %+v and lets %v wait, want only old to wait", p.Dirs, p.Waiting)
	}
}

func TestAnEmptySideIsPlannedWithoutItsGuard(t *testing.T) {
	_, right, prev := tree(0, 0)
	opt := noQuiet()
	opt.AllowEmpty, opt.BrakePercent = true, 0
	p, err := Build(context.Background(), listing(scan.Side{}), listing(right), prev, opt)
	if err != nil {
		t.Fatalf("refused without the guard: %v", err)
	}
	if got := kinds(p); got[Delete] != 40 {
		t.Errorf("the plan holds %v, want forty deletions", got)
	}

	opt.BrakePercent = 50
	if brake := refused(t, scan.Side{}, right, prev, opt); brake.Kind != BrakeDelete {
		t.Errorf("the %s brake refused, want the one for deletions", brake.Kind)
	}
}
