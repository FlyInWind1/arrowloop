package scenario

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/trash"
)

// keptBoth syncs notes.txt once, edits it on both sides with the left edit an
// hour older, and syncs again, so a run keeps both versions: the right one
// under the plain name, the left one beside it.
func keptBoth(t *testing.T) *job {
	t.Helper()
	j := newJob(t, quick())
	write(t, j.left, "docs/notes.txt", "the original")
	j.sync(t)

	write(t, j.left, "docs/notes.txt", "edited on the left")
	write(t, j.right, "docs/notes.txt", "edited on the right")
	hourAgo := time.Now().Add(-time.Hour)
	if err := os.Chtimes(filepath.Join(j.left, "docs", "notes.txt"), hourAgo, hourAgo); err != nil {
		t.Fatalf("age the left edit: %v", err)
	}
	if _, res := j.sync(t); res.Conflicts != 1 {
		t.Fatalf("expected the run to meet one conflict, got %d", res.Conflicts)
	}
	return j
}

func openConflicts(t *testing.T, j *job) []apply.Open {
	t.Helper()
	open, err := engine.Conflicts(context.Background(), j.ends, j.db, j.opt)
	if err != nil {
		t.Fatalf("list the conflicts: %v", err)
	}
	return open
}

func decide(t *testing.T, j *job, d apply.Decision) apply.Result {
	t.Helper()
	res, err := engine.Decide(context.Background(), j.ends, j.db, []apply.Decision{d}, j.opt, nil)
	if err != nil {
		t.Fatalf("decide: %v", err)
	}
	return res
}

func fileText(t *testing.T, root, rel string) string {
	t.Helper()
	body, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(rel)))
	if err != nil {
		t.Fatalf("read %s: %v", rel, err)
	}
	return string(body)
}

// setAside lists what a conflict left beside the plain file on one side.
func setAside(t *testing.T, root string) []string {
	t.Helper()
	entries, err := os.ReadDir(filepath.Join(root, "docs"))
	if err != nil {
		t.Fatalf("read %s: %v", root, err)
	}
	var out []string
	for _, e := range entries {
		if strings.Contains(e.Name(), ".conflict-") {
			out = append(out, e.Name())
		}
	}
	return out
}

func trashed(t *testing.T, j *job, side plan.Side) []string {
	t.Helper()
	f := j.ends.Left
	root := j.left
	if side == plan.Right {
		f, root = j.ends.Right, j.right
	}
	entries, err := trash.List(context.Background(), f, trash.Trash)
	if err != nil {
		t.Fatalf("list the trash: %v", err)
	}
	var out []string
	for _, e := range entries {
		out = append(out, fileText(t, root, e.Remote))
	}
	return out
}

// quiet requires a normal run after a decision to find nothing left to do.
func quiet(t *testing.T, j *job) {
	t.Helper()
	p, res := j.sync(t)
	if len(p.Actions) != 0 || res.Conflicts != 0 {
		t.Fatalf("the run after the decision still had work: %d actions, %d conflicts", len(p.Actions), res.Conflicts)
	}
	requireConverged(t, j, "after deciding")
}

func TestAKeptBothConflictIsListedWithBothVersions(t *testing.T) {
	j := keptBoth(t)
	open := openConflicts(t, j)
	if len(open) != 1 {
		t.Fatalf("expected one open conflict, got %+v", open)
	}
	c := open[0]
	if c.Plain != "docs/notes.txt" || c.Side != plan.Left {
		t.Fatalf("the conflict names the wrong file or side: %+v", c)
	}
	if c.Left.Path != c.Copy || c.Right.Path != "docs/notes.txt" {
		t.Errorf("each side should show the version that came from it: left %q, right %q", c.Left.Path, c.Right.Path)
	}
	if !c.Right.Mod.After(c.Left.Mod) {
		t.Errorf("the right version is the newer one, got left %s and right %s", c.Left.Mod, c.Right.Mod)
	}
	if c.Left.Size != int64(len("edited on the left")) {
		t.Errorf("the left version's size is %d", c.Left.Size)
	}
}

func TestAnOpenConflictSaysBothSidesChangedTheFile(t *testing.T) {
	j := keptBoth(t)
	if got := openConflicts(t, j)[0].Why; got != "changedBoth" {
		t.Errorf("a file edited on both sides after a sync is listed as %q", got)
	}
}

func TestAnOpenConflictSaysTheFileTurnedUpOnBothSides(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "docs/notes.txt", "written on the left")
	write(t, j.right, "docs/notes.txt", "written on the right first")
	if _, res := j.sync(t); res.Conflicts != 1 {
		t.Fatalf("expected the first run to meet one conflict, got %d", res.Conflicts)
	}
	if got := openConflicts(t, j)[0].Why; got != "appearedDiffer" {
		t.Errorf("a file that was new on both sides is listed as %q", got)
	}
}

func TestChoosingTheSetAsideVersionPutsItUnderThePlainName(t *testing.T) {
	j := keptBoth(t)
	c := openConflicts(t, j)[0]

	res := decide(t, j, apply.Decision{Copy: c.Copy, Keep: plan.KeepLeft})
	if len(res.Skipped) != 0 {
		t.Fatalf("the decision was skipped: %+v", res.Skipped)
	}
	for _, root := range []string{j.left, j.right} {
		if got := fileText(t, root, "docs/notes.txt"); got != "edited on the left" {
			t.Errorf("%s holds %q under the plain name", root, got)
		}
		if left := setAside(t, root); len(left) != 0 {
			t.Errorf("%s still holds the set-aside copy %v", root, left)
		}
	}
	for _, side := range []plan.Side{plan.Left, plan.Right} {
		if got := trashed(t, j, side); len(got) != 1 || got[0] != "edited on the right" {
			t.Errorf("the %s trash should hold the version that lost, got %q", side, got)
		}
	}
	if open := openConflicts(t, j); len(open) != 0 {
		t.Errorf("a decided conflict is still listed: %+v", open)
	}
	quiet(t, j)
}

func TestChoosingThePlainVersionBinsTheCopy(t *testing.T) {
	j := keptBoth(t)
	c := openConflicts(t, j)[0]

	decide(t, j, apply.Decision{Copy: c.Copy, Keep: plan.KeepRight})
	for _, root := range []string{j.left, j.right} {
		if got := fileText(t, root, "docs/notes.txt"); got != "edited on the right" {
			t.Errorf("%s holds %q under the plain name", root, got)
		}
		if left := setAside(t, root); len(left) != 0 {
			t.Errorf("%s still holds the set-aside copy %v", root, left)
		}
	}
	for _, side := range []plan.Side{plan.Left, plan.Right} {
		if got := trashed(t, j, side); len(got) != 1 || got[0] != "edited on the left" {
			t.Errorf("the %s trash should hold the version that lost, got %q", side, got)
		}
	}
	quiet(t, j)
}

func TestKeepingBothLeavesTheFilesAndStopsAsking(t *testing.T) {
	j := keptBoth(t)
	c := openConflicts(t, j)[0]

	res := decide(t, j, apply.Decision{Copy: c.Copy, Keep: plan.KeepBoth})
	if res.Trashed != 0 || res.Moved != 0 {
		t.Fatalf("keeping both touched files: %+v", res)
	}
	for _, root := range []string{j.left, j.right} {
		if left := setAside(t, root); len(left) != 1 {
			t.Errorf("%s should still hold the copy, got %v", root, left)
		}
	}
	if open := openConflicts(t, j); len(open) != 0 {
		t.Errorf("a conflict somebody chose to keep is still listed: %+v", open)
	}
	quiet(t, j)
}

func TestACopyDeletedByHandDropsOffTheList(t *testing.T) {
	j := keptBoth(t)
	c := openConflicts(t, j)[0]
	if err := os.Remove(filepath.Join(j.right, filepath.FromSlash(c.Copy))); err != nil {
		t.Fatalf("remove the copy: %v", err)
	}
	if open := openConflicts(t, j); len(open) != 0 {
		t.Fatalf("a conflict with its copy gone is still listed: %+v", open)
	}

	res := decide(t, j, apply.Decision{Copy: c.Copy, Keep: plan.KeepLeft})
	if len(res.Skipped) != 1 || res.Skipped[0].Reason.Code != "conflictGone" {
		t.Fatalf("deciding a vanished conflict should be skipped as gone, got %+v", res.Skipped)
	}
	if got := fileText(t, j.left, "docs/notes.txt"); got != "edited on the right" {
		t.Errorf("a skipped decision changed the plain file to %q", got)
	}
}

// A choice is about the versions somebody was shown, so an edit nobody saw keeps
// it from being carried out, on whichever of the four files it is.
func TestAChoiceIsNotCarriedOutOverAnEditSinceTheLastRun(t *testing.T) {
	for _, keep := range []plan.Resolution{plan.KeepLeft, plan.KeepRight} {
		for _, side := range []plan.Side{plan.Left, plan.Right} {
			for _, aside := range []bool{false, true} {
				j := keptBoth(t)
				c := openConflicts(t, j)[0]
				root, name := j.left, c.Plain
				if side == plan.Right {
					root = j.right
				}
				if aside {
					name = c.Copy
				}
				write(t, root, name, "an edit nobody was shown")

				res := decide(t, j, apply.Decision{Copy: c.Copy, Keep: keep})

				if len(res.Skipped) != 1 || res.Skipped[0].Reason.Code != "changedDuring" {
					t.Errorf("%s with %s edited on the %s: recorded as %+v, want it left alone", keep, name, side, res.Skipped)
				}
				if got := fileText(t, root, name); got != "an edit nobody was shown" {
					t.Errorf("%s with %s edited on the %s: it holds %q", keep, name, side, got)
				}
				if left := len(trashed(t, j, plan.Left)) + len(trashed(t, j, plan.Right)); left != 0 {
					t.Errorf("%s with %s edited on the %s: %d files went to the trash", keep, name, side, left)
				}
			}
		}
	}
}

func TestAChoiceMadeOnAnOlderListIsNotCarriedOut(t *testing.T) {
	j := keptBoth(t)
	c := openConflicts(t, j)[0]
	shown := &apply.Shown{Left: c.Left, Right: c.Right}
	write(t, j.right, c.Plain, "edited and synced since")
	j.sync(t)

	res := decide(t, j, apply.Decision{Copy: c.Copy, Keep: plan.KeepLeft, Shown: shown})
	if len(res.Skipped) != 1 || res.Skipped[0].Reason.Code != "changedDuring" {
		t.Errorf("recorded as %+v, want it left alone", res.Skipped)
	}
	if got := fileText(t, j.right, c.Plain); got != "edited and synced since" {
		t.Fatalf("the right side holds %q", got)
	}

	now := openConflicts(t, j)[0]
	decide(t, j, apply.Decision{Copy: now.Copy, Keep: plan.KeepLeft, Shown: &apply.Shown{Left: now.Left, Right: now.Right}})
	if got := fileText(t, j.right, c.Plain); got != "edited on the left" {
		t.Errorf("the choice on the current list left %q on the right", got)
	}
}

func TestAFileNamedLikeASetAsideCopyIsNoConflict(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "report.docx", "the report")
	write(t, j.left, "report.conflict-left-20260101-000000.docx", "somebody else's text")
	j.sync(t)

	if open := openConflicts(t, j); len(open) != 0 {
		t.Errorf("listed as a conflict: %+v", open)
	}
	res := decide(t, j, apply.Decision{Copy: "report.conflict-left-20260101-000000.docx", Keep: plan.KeepLeft})
	if len(res.Skipped) != 1 || res.Skipped[0].Reason.Code != "conflictGone" {
		t.Errorf("recorded as %+v, want nothing to decide", res.Skipped)
	}
	if got := fileText(t, j.right, "report.docx"); got != "the report" {
		t.Errorf("report.docx holds %q", got)
	}
}

// Two different files can share name, size and time, and the record of such a
// pair says nothing about what they hold.
func TestAMoveJobSendsAFileTheDestinationOnlySeemsToHold(t *testing.T) {
	opt := quick()
	opt.Compare.Direction, opt.Compare.Mode = plan.LeftToRight, plan.ModeMove
	j := newJob(t, opt)
	write(t, j.left, "docs/a.txt", "the only copy")
	write(t, j.right, "docs/a.txt", "another file!")
	hourAgo := time.Now().Add(-time.Hour).Truncate(time.Second)
	for _, root := range []string{j.left, j.right} {
		if err := os.Chtimes(filepath.Join(root, "docs", "a.txt"), hourAgo, hourAgo); err != nil {
			t.Fatal(err)
		}
	}
	j.sync(t)
	j.sync(t)

	if got := fileText(t, j.right, "docs/a.txt"); got != "the only copy" {
		t.Errorf("the destination holds %q, want the source's file", got)
	}
	aside := setAside(t, j.right)
	if len(aside) != 1 || fileText(t, j.right, "docs/"+aside[0]) != "another file!" {
		t.Errorf("the destination's own file was not kept: %v", aside)
	}
}
