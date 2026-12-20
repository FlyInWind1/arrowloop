package daemon_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// waitingJob has synced a.txt, b.txt and c.txt and lost a.txt and b.txt on the
// left since, with new.txt to carry over.
func waitingJob(t *testing.T, extra string) (r *daemon.Runner, right string) {
	t.Helper()
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"docs","left":"%s","right":"%s","state":"%s","quietPeriod":"0s","confirmDeletes":true%s}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "docs.db")), extra)
	})
	for _, name := range []string{"a.txt", "b.txt", "c.txt"} {
		put(t, left, name, "hello")
	}
	r = daemon.New(cfg, hist, nil)
	if _, err := r.Run(context.Background(), "docs"); err != nil {
		t.Fatalf("first run: %v", err)
	}
	for _, name := range []string{"a.txt", "b.txt"} {
		if err := os.Remove(filepath.Join(left, name)); err != nil {
			t.Fatal(err)
		}
	}
	put(t, left, "new.txt", "new")
	return r, right
}

func there(t *testing.T, dir string, names ...string) {
	t.Helper()
	for _, name := range names {
		if _, ok := read(t, dir, name); !ok {
			t.Errorf("%s is gone from %s", name, dir)
		}
	}
}

// waits checks the open findings: one note naming these paths, or none.
func waits(t *testing.T, r *daemon.Runner, paths ...string) {
	t.Helper()
	open, _ := r.Findings(context.Background())
	if len(paths) == 0 {
		if len(open) != 0 {
			t.Fatalf("the open findings are %+v, want none", open)
		}
		return
	}
	if len(open) != 1 || open[0].Kind != anomaly.Waiting || open[0].Held || open[0].Count != len(paths) || !slices.Equal(open[0].Paths, paths) {
		t.Fatalf("the open findings are %+v, want one note about %v", open, paths)
	}
}

func TestARunCarriesEverythingButTheDeletionsToConfirm(t *testing.T) {
	r, right := waitingJob(t, "")
	for range 3 {
		rec, err := r.Run(context.Background(), "docs")
		if err != nil || rec.Skipped != 0 || rec.Trashed != 0 {
			t.Fatalf("the run ended with %+v, %v", rec, err)
		}
		there(t, right, "a.txt", "b.txt", "c.txt", "new.txt")
		waits(t, r, "a.txt", "b.txt")
	}
}

func TestADeletionTickedInThePreviewRunsAndTheRestKeepsWaiting(t *testing.T) {
	r, right := waitingJob(t, "")
	ctx := context.Background()
	p, err := r.Preview(ctx, "docs")
	if err != nil {
		t.Fatal(err)
	}
	if !p.ConfirmDeletes || !slices.Equal(p.Deletions(), []string{"a.txt", "b.txt"}) {
		t.Fatalf("the preview lists %v to delete, want a.txt and b.txt", p.Deletions())
	}
	if _, err := r.RunChosen(ctx, "docs", []string{"a.txt", "new.txt"}, nil, nil, nil); err != nil {
		t.Fatal(err)
	}
	if _, ok := read(t, right, "a.txt"); ok {
		t.Error("the ticked deletion did not run")
	}
	there(t, right, "b.txt", "new.txt")
	waits(t, r, "b.txt")

	if _, err := r.RunChosen(ctx, "docs", []string{"b.txt"}, nil, nil, nil); err != nil {
		t.Fatal(err)
	}
	waits(t, r)
}

func TestADeletionTurnedAroundStopsWaiting(t *testing.T) {
	r, right := waitingJob(t, "")
	if _, err := r.RunChosen(context.Background(), "docs", []string{"a.txt", "b.txt"}, map[string]plan.Shown{}, nil, []string{"a.txt", "b.txt"}); err != nil {
		t.Fatal(err)
	}
	there(t, right, "a.txt", "b.txt")
	waits(t, r)
}

func TestTheCheckAfterARunLeavesWaitingDeletionsOut(t *testing.T) {
	r, right := waitingJob(t, `,"checkAfterRun":true`)
	if _, err := r.Run(context.Background(), "docs"); err != nil {
		t.Fatal(err)
	}
	there(t, right, "a.txt", "b.txt")
	waits(t, r, "a.txt", "b.txt")
}

func TestWaitingDeletionsAreNamedWithTheNotesSwitchedOff(t *testing.T) {
	r, _ := waitingJob(t, "")
	next, err := r.Config().SaveSettings(map[string]any{"anomalies": map[string]any{"off": true}})
	if err != nil {
		t.Fatal(err)
	}
	r.Reload(next)
	if _, err := r.Run(context.Background(), "docs"); err != nil {
		t.Fatal(err)
	}
	waits(t, r, "a.txt", "b.txt")
}
