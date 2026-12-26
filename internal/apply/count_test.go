package apply

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// The progress total has to be what the run will report, and a move reports
// twice.
func TestAMoveCountsAsTheTwoStepsItReports(t *testing.T) {
	cases := []struct {
		name string
		p    plan.Plan
		want int
	}{
		{
			name: "a copy is one",
			p:    plan.Plan{Actions: []plan.Action{{Kind: plan.Copy}}},
			want: 1,
		},
		{
			name: "a relocate is two: the copy, then the source going",
			p:    plan.Plan{Actions: []plan.Action{{Kind: plan.Relocate}}},
			want: 2,
		},
		{
			name: "a relocate the destination already holds is one: the source going",
			p:    plan.Plan{Actions: []plan.Action{{Kind: plan.Relocate, Arrived: true}}},
			want: 1,
		},
		{
			name: "a delete is one",
			p:    plan.Plan{Actions: []plan.Action{{Kind: plan.Delete}}},
			want: 1,
		},
		{
			name: "an agreed file is one, the same as any other line",
			p:    plan.Plan{Agreed: []plan.Action{{Kind: plan.Copy}}},
			want: 1,
		},
		{
			name: "mixed, which is what a real move job looks like",
			p: plan.Plan{
				Actions: []plan.Action{
					{Kind: plan.Relocate},
					{Kind: plan.Relocate},
					{Kind: plan.Copy},
				},
				Agreed: []plan.Action{{Kind: plan.Copy}},
			},
			want: 6,
		},
		{
			// A folder made or removed is a step; a folder merely recorded is
			// not, and neither is one with nowhere to be made.
			name: "folders count only where something happens to them",
			p: plan.Plan{
				Dirs: []plan.DirAction{
					{Kind: plan.MakeDir, DstPath: "neu"},
					{Kind: plan.RecordDir, DstPath: "schon da"},
					{Kind: plan.MakeDir},
				},
			},
			want: 1,
		},
	}

	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := countWork(&c.p); got != c.want {
				t.Errorf("countWork = %d, want %d", got, c.want)
			}
		})
	}
}

// counted remembers where the last step left the count.
type counted struct{ total, done int }

func (p *counted) Starting(total int)                 { p.total = total }
func (p *counted) Did(_, _, _, _ string, done, _ int) { p.done = done }

// A delete that finds no file on the destination only clears the record. That is
// a step like any other, or the run ends short of its total with nothing undone.
func TestClearingARecordMovesTheProgressOn(t *testing.T) {
	j := newCopyJob(t)
	ctx := context.Background()
	for _, key := range []string{"gone.txt", "kept.txt"} {
		if err := j.db.Put(ctx, state.Entry{Path: key, LeftPath: key, RightPath: key}); err != nil {
			t.Fatalf("put: %v", err)
		}
	}
	writeAt(t, filepath.Join(j.left, "kept.txt"), "AAAA", j.stamp)
	p := &plan.Plan{Actions: []plan.Action{
		{Kind: plan.Delete, Path: "gone.txt", Dst: plan.Right, DstPath: "gone.txt"},
		// Gone from the right only, so there is nothing there to delete.
		{Kind: plan.Delete, Path: "kept.txt", Dst: plan.Right, DstPath: "kept.txt",
			LeftNow: &scan.Entry{Path: "kept.txt", Size: 4, Mod: j.stamp}},
	}}

	seen := &counted{}
	if _, err := RunWatched(ctx, j.ends, j.db, p, plan.Options{ModWindow: 2 * time.Second, Transfers: 1}, seen); err != nil {
		t.Fatalf("run: %v", err)
	}
	if j.recorded(t, "gone.txt") || j.recorded(t, "kept.txt") {
		t.Fatal("a record stayed")
	}
	if seen.done != seen.total {
		t.Errorf("the run ended at %d of %d steps", seen.done, seen.total)
	}
}

// beforeCopy notes whether a step was counted while the target still lacked
// the version it was to get.
type beforeCopy struct {
	counted
	target string
	early  bool
}

func (p *beforeCopy) Did(kind, path, side, note string, done, total int) {
	p.counted.Did(kind, path, side, note, done, total)
	if body, err := os.ReadFile(p.target); done > 0 && (err != nil || string(body) != "left edit") {
		p.early = true
	}
}

func TestAConflictCountsAsDoneOnceItsWinnerIsAcross(t *testing.T) {
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.left, "a.txt"), "left edit", j.stamp)
	writeAt(t, filepath.Join(j.right, "a.txt"), "right edit", j.stamp)
	p := &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Conflict, Path: "a.txt", Resolve: plan.KeepLeft,
		LeftNow:  &scan.Entry{Path: "a.txt", Size: 9, Mod: j.stamp},
		RightNow: &scan.Entry{Path: "a.txt", Size: 10, Mod: j.stamp},
	}}}

	seen := &beforeCopy{target: filepath.Join(j.right, "a.txt")}
	res, err := RunWatched(context.Background(), j.ends, j.db, p, plan.Options{ModWindow: 2 * time.Second, Transfers: 1}, seen)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if len(res.Skipped) > 0 {
		t.Fatalf("the conflict was left: %+v", res.Skipped)
	}
	if seen.early {
		t.Error("the conflict was counted before its winner was across")
	}
	if seen.done != 1 || seen.total != 1 {
		t.Errorf("the run ended at %d of %d steps, want 1 of 1", seen.done, seen.total)
	}
}
