package web

import (
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

func TestAPreviewedMoveNamesTheSideItRenamesOn(t *testing.T) {
	p := &plan.Plan{Actions: []plan.Action{{
		Path: "notes/b.md", Kind: plan.Move, Src: plan.Left, Dst: plan.Right,
		OldDstPath: "notes/a.md", DstPath: "notes/b.md",
	}}}
	v := viewOf(p).Actions[0]
	if v.Side != "right" || v.From != "notes/a.md" || v.To != "notes/b.md" {
		t.Fatalf("got side %q from %q to %q, want right from notes/a.md to notes/b.md", v.Side, v.From, v.To)
	}
}

func TestAPreviewedCopyLeavesTheSidesToFromAndTo(t *testing.T) {
	p := &plan.Plan{Actions: []plan.Action{{Path: "a.md", Kind: plan.Copy, Src: plan.Left, Dst: plan.Right}}}
	if v := viewOf(p).Actions[0]; v.Side != "" || v.From != "left" || v.To != "right" {
		t.Fatalf("got side %q from %q to %q, want no side, left to right", v.Side, v.From, v.To)
	}
}
