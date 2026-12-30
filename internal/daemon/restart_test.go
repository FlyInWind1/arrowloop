package daemon

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// gatedRunner holds a run in its before hook until the test removes the gate,
// so a change can arrive while the run is still in its pre-write window.
func gatedRunner(t *testing.T) (*Runner, string, string) {
	t.Helper()
	r, _, _ := newRunner(t)
	gate := filepath.Join(t.TempDir(), "gate")
	release := filepath.Join(t.TempDir(), "release")
	cfg := *r.config()
	j := cfg.Jobs[0]
	j.Before = fmt.Sprintf("touch %q; while [ ! -f %q ]; do sleep 0.02; done", gate, release)
	cfg.Jobs = []job.Job{j}
	r.Reload(&cfg)
	return r, gate, release
}

func waitForGate(t *testing.T, gate string) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		if _, err := os.Stat(gate); err == nil {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the run never reached its before hook")
		}
		time.Sleep(time.Millisecond)
	}
}

func TestAChangeBeforeWritingStopsTheRunAndQueuesAnother(t *testing.T) {
	r, gate, release := gatedRunner(t)
	done := make(chan error, 1)
	go func() { _, err := r.Run(context.Background(), "test"); done <- err }()
	waitForGate(t, gate)

	if !r.restartForChange("test") {
		t.Fatal("a change before writing did not stop the run")
	}
	_ = os.WriteFile(release, nil, 0o644)
	select {
	case <-done:
	case <-time.After(30 * time.Second):
		t.Fatal("the run did not stop")
	}

	var runs []history.Run
	deadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(deadline) {
		runs = runsOf(t, r, "test")
		if len(runs) >= 2 && !runs[0].Stopped && !runs[0].Failed() {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if len(runs) != 2 {
		t.Fatalf("history holds %d runs, want the stopped one and the rerun", len(runs))
	}
	if runs[1].StopReason != history.StoppedByChange {
		t.Errorf("stop reason is %q, want %q", runs[1].StopReason, history.StoppedByChange)
	}
	if runs[0].Stopped || runs[0].Failed() {
		t.Errorf("the rerun did not finish cleanly: %+v", runs[0])
	}
}

func TestAChangeAfterWritingDoesNotStopTheRun(t *testing.T) {
	r, gate, release := gatedRunner(t)
	done := make(chan error, 1)
	go func() { _, err := r.Run(context.Background(), "test"); done <- err }()
	waitForGate(t, gate)

	r.markWriting("test")
	if r.restartForChange("test") {
		t.Fatal("a change after writing stopped the run")
	}
	_ = os.WriteFile(release, nil, 0o644)
	select {
	case err := <-done:
		if err != nil {
			t.Fatalf("run: %v", err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("the run did not finish")
	}
	if run := stopReasonOf(t, r); run.Stopped {
		t.Errorf("the run was stopped with %q", run.StopReason)
	}
}

func stopReasonOf(t *testing.T, r *Runner) history.Run {
	t.Helper()
	runs := runsOf(t, r, "test")
	if len(runs) != 1 {
		t.Fatalf("history holds %d runs, want 1", len(runs))
	}
	return runs[0]
}
