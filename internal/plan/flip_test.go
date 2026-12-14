package plan

import (
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// planned builds the one action a two-way plan proposes for these sides.
func planned(t *testing.T, left, right scan.Side, prev map[string]state.Entry) Action {
	t.Helper()
	p, err := Build(t.Context(), listing(left), listing(right), prev, noQuiet())
	if err != nil {
		t.Fatalf("build: %v", err)
	}
	if len(p.Actions) != 1 {
		t.Fatalf("want one action, got %+v", p.Actions)
	}
	return p.Actions[0]
}

func flipped(t *testing.T, a Action) Action {
	t.Helper()
	b, ok := a.Flipped()
	if !ok {
		t.Fatalf("%s %s cannot be turned around", a.Kind, a.Path)
	}
	if b.Reason.Code != "flipped" {
		t.Errorf("the turned action gives %q as its reason, want flipped", b.Reason.Code)
	}
	return b
}

func TestAFlippedNewFileIsRemovedWhereItIsNew(t *testing.T) {
	a := planned(t, scan.Side{}, scan.Side{"a.txt": live("a.txt", 10, 0)}, nil)
	b := flipped(t, a)
	if b.Kind != Delete || b.Dst != Right || b.DstPath != "a.txt" {
		t.Errorf("got %s on the %s of %q, want a delete on the right", b.Kind, b.Dst, b.DstPath)
	}
	if b.Reason.Vars["side"] != "left" {
		t.Errorf("the reason names the %s side as the winner, want left", b.Reason.Vars["side"])
	}
}

func TestAFlippedEditGetsTheOtherSidesVersionBack(t *testing.T) {
	a := planned(t,
		scan.Side{"a.txt": live("a.txt", 20, 0)},
		scan.Side{"a.txt": live("a.txt", 10, 0)},
		map[string]state.Entry{"a.txt": agreed("a.txt", 10, 10, 0, 0)})
	b := flipped(t, a)
	if b.Kind != Copy || b.Src != Right || b.Dst != Left {
		t.Errorf("got %s from %s to %s, want a copy from the right to the left", b.Kind, b.Src, b.Dst)
	}
	if b.SrcPath != "a.txt" || b.DstPath != "a.txt" {
		t.Errorf("got %q to %q", b.SrcPath, b.DstPath)
	}
}

func TestAFlippedDeletionRestoresTheFile(t *testing.T) {
	prev := agreed("a.txt", 10, 10, 0, 0)
	prev.LeftPath, prev.RightPath = "A.txt", "a.txt"
	a := planned(t,
		scan.Side{"keep.txt": live("keep.txt", 5, 0)},
		scan.Side{"keep.txt": live("keep.txt", 5, 0), "a.txt": live("a.txt", 10, 0)},
		map[string]state.Entry{"a.txt": prev, "keep.txt": agreed("keep.txt", 5, 5, 0, 0)})
	b := flipped(t, a)
	if b.Kind != Copy || b.Src != Right || b.Dst != Left {
		t.Errorf("got %s from %s to %s, want a copy back from the right", b.Kind, b.Src, b.Dst)
	}
	if b.DstPath != "A.txt" {
		t.Errorf("the restored file is called %q, want the name the left side last had", b.DstPath)
	}
}

func TestAFlippedRenameIsUndoneWhereItHappened(t *testing.T) {
	was, now := live("old.txt", 10, 0), live("new.txt", 10, 0)
	a := Action{
		Kind: Move, Path: "new.txt", OldPath: "old.txt", Src: Left, Dst: Right,
		SrcPath: "new.txt", DstPath: "new.txt", OldDstPath: "old.txt",
		LeftNow: now, OldDstNow: was,
		Prev: &state.Entry{Path: "old.txt", LeftPath: "old.txt", RightPath: "old.txt"},
	}
	b := flipped(t, a)
	if b.Kind != Move || b.Dst != Left {
		t.Fatalf("got %s on the %s, want a rename on the left", b.Kind, b.Dst)
	}
	if b.OldDstPath != "new.txt" || b.DstPath != "old.txt" || b.Path != "old.txt" {
		t.Errorf("renames %q to %q under %q, want new.txt back to old.txt", b.OldDstPath, b.DstPath, b.Path)
	}
	if b.OldDstNow != now || b.RightNow != was || b.LeftNow != nil {
		t.Errorf("the turned rename does not see the files where they are")
	}
}

func TestAConflictCannotBeFlipped(t *testing.T) {
	a := planned(t,
		scan.Side{"a.txt": live("a.txt", 20, 0)},
		scan.Side{"a.txt": live("a.txt", 30, 0)},
		map[string]state.Entry{"a.txt": agreed("a.txt", 10, 10, 0, 0)})
	if _, ok := a.Flipped(); ok {
		t.Error("a conflict was turned around")
	}
}

func TestARecordForAFileGoneFromBothSidesCannotBeFlipped(t *testing.T) {
	a := planned(t,
		scan.Side{"keep.txt": live("keep.txt", 5, 0)},
		scan.Side{"keep.txt": live("keep.txt", 5, 0)},
		map[string]state.Entry{"a.txt": agreed("a.txt", 10, 10, 0, 0), "keep.txt": agreed("keep.txt", 5, 5, 0, 0)})
	if _, ok := a.Flipped(); ok {
		t.Error("a record cleanup was turned around")
	}
}
