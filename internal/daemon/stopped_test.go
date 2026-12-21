package daemon

import (
	"context"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/notify"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// stopMidway starts the test job, stops it with stop once it has copied a few
// files and returns the run as it was recorded.
func stopMidway(t *testing.T, r *Runner, stop func()) history.Run {
	t.Helper()
	done := make(chan error, 1)
	go func() {
		_, err := r.Run(context.Background(), "test")
		done <- err
	}()
	midway(t, r)
	stop()
	select {
	case <-done:
	case <-time.After(30 * time.Second):
		t.Fatal("the run did not stop")
	}
	runs := runsOf(t, r, "test")
	if len(runs) != 1 {
		t.Fatalf("the log holds %d runs for one that was stopped", len(runs))
	}
	return runs[0]
}

// midway waits until the one run going has copied a few files.
func midway(t *testing.T, r *Runner) {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for {
		if w := r.Working(); len(w) == 1 && w[0].Done >= 20 {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the run never got going")
		}
		time.Sleep(time.Millisecond)
	}
}

func TestAStoppedRunIsRecordedAsStoppedAndNotAsFailed(t *testing.T) {
	for name, stop := range map[string]func(r *Runner){
		"cancelled": func(r *Runner) { r.Cancel("test") },
		"paused":    func(r *Runner) { r.Reload(paused(r)) },
	} {
		t.Run(name, func(t *testing.T) {
			r, _, _ := newRunner(t)
			run := stopMidway(t, r, func() { stop(r) })
			if !run.Stopped || run.Failed() {
				t.Errorf("the run is recorded as %+v, want stopped and not failed", run)
			}
		})
	}
}

// Whoever stopped the run knows, so nobody is told it failed, and the run
// says nothing about how the job usually does.
func TestAStoppedRunSendsNoFailureAndLeavesTheNotesAlone(t *testing.T) {
	r, _, _ := newRunner(t)
	hook, hc := newInbox(t), newInbox(t)
	notifying(r, slack("hook", hook.url("/hook"), notify.OnFailure), checks(hc.url("/check"), nil))
	one := 1
	r.config().Anomalies.FailingAfter = &one
	r.anomalies.Raise(anomaly.Finding{Job: "test", Kind: anomaly.Failing, Count: 3, Detail: "the last 3 runs failed"})

	stopMidway(t, r, func() { r.Cancel("test") })

	if got := hook.all(); len(got) != 0 {
		t.Errorf("a stopped run was reported: %v", got)
	}
	pings := hc.all()
	if len(pings) != 2 || pings[0] != "/check/start " || !strings.HasPrefix(pings[1], "/check/log ") {
		t.Errorf("the check heard %q, want the start and a log line", pings)
	}
	if !r.anomalies.Has("test", anomaly.Failing) {
		t.Error("a stopped run closed the note about failing runs")
	}
}

// Pausing in the middle of a big copy costs only the file in flight: the
// next run skips what the stopped one finished.
func TestTheRunAfterAStopPicksUpWhereItStopped(t *testing.T) {
	r, _, right := newRunner(t)
	stopMidway(t, r, func() { r.Reload(paused(r)) })
	there, err := os.ReadDir(right)
	if err != nil {
		t.Fatalf("read the right side: %v", err)
	}
	if len(there) == 0 || len(there) >= files {
		t.Fatalf("the stopped run left %d of %d files", len(there), files)
	}

	next, err := r.Run(context.Background(), "test")
	if err != nil {
		t.Fatalf("the run after the stop: %v", err)
	}
	if next.Copied > files-len(there)+1 {
		t.Errorf("the run after the stop copied %d files, though only %d were left", next.Copied, files-len(there))
	}
	if all, _ := os.ReadDir(right); len(all) != files {
		t.Errorf("after both runs the right side holds %d of %d files", len(all), files)
	}
}

// A script after the run tells a stopped run from a good one and from a
// failed one.
func TestTheAfterCommandHearsTheRunWasStopped(t *testing.T) {
	r, _, _ := newRunner(t)
	out := filepath.Join(t.TempDir(), "outcome")
	cmd := `echo $ARROWLOOP_RESULT > "` + out + `"`
	if runtime.GOOS == "windows" {
		cmd = `> "` + out + `" echo %ARROWLOOP_RESULT%`
	}
	r.config().Jobs[0].After = cmd

	stopMidway(t, r, func() { r.Cancel("test") })
	got, err := os.ReadFile(out)
	if err != nil {
		t.Fatalf("the after command did not run: %v", err)
	}
	if strings.TrimSpace(string(got)) != "stopped" {
		t.Errorf("the after command saw %q, want stopped", got)
	}
}

// Stopping a job during a wake-up is no failure the phone should tell of, and
// what the run copied before the stop still counts.
func TestAStoppedRunInAWakeUpIsNoFailure(t *testing.T) {
	r, _, _ := newRunner(t)
	r.config().Jobs[0].Schedule = "0 3 * * *"
	got := make(chan Due, 1)
	go func() { got <- r.RunDue(context.Background()) }()
	midway(t, r)
	r.Cancel("test")

	due := <-got
	if len(due.Jobs) != 1 || !due.Jobs[0].Run.Stopped {
		t.Fatalf("wake-up %+v, want the one run, stopped", due)
	}
	if due.Failed != 0 || due.Reason != "" {
		t.Errorf("the stopped run counts as failed: %d failed, reason %q", due.Failed, due.Reason)
	}
	if due.Copied == 0 {
		t.Error("the files the stopped run copied are not counted")
	}
}

func TestAStoppedRunInAGroupIsNoFailure(t *testing.T) {
	r, _, _ := newRunner(t)
	r.config().Jobs[0].Group = "backup"
	r.config().Groups = []job.Group{{ID: "backup", Name: "Backup"}}
	log := &heard{}
	r.log = log.log
	done := make(chan error, 1)
	go func() { done <- r.RunGroup(context.Background(), "backup") }()
	midway(t, r)
	r.Cancel("test")

	if err := <-done; err != nil {
		t.Errorf("the group ended with %v", err)
	}
	if log.said("failed") || !log.said("Backup: stopped after test did not finish") {
		t.Errorf("the log says %q, want the group stopped after an unfinished run", log.lines)
	}
}

func TestAStoppedRunSaysWhyItStopped(t *testing.T) {
	for name, c := range map[string]struct {
		stop func(r *Runner)
		want string
	}{
		"by hand": {func(r *Runner) { r.Cancel("test") }, history.StoppedByHand},
		"paused":  {func(r *Runner) { r.Reload(paused(r)) }, history.StoppedPaused},
		"removed": {func(r *Runner) {
			next := *r.config()
			next.Jobs = nil
			r.Reload(&next)
		}, history.StoppedRemoved},
		"quitting": {func(r *Runner) {
			ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
			defer cancel()
			go r.StopAll(ctx)
		}, history.StoppedEnding},
	} {
		t.Run(name, func(t *testing.T) {
			r, _, _ := newRunner(t)
			if run := stopMidway(t, r, func() { c.stop(r) }); run.StopReason != c.want {
				t.Errorf("the stopped run gives %q as its reason, want %q", run.StopReason, c.want)
			}
		})
	}
}

// A program that ends without stopping its runs first, as a scheduler whose
// context is cancelled does, still says so.
func TestARunCutShortByItsCallerSaysArrowLoopEnded(t *testing.T) {
	r, _, _ := newRunner(t)
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		_, _ = r.Run(ctx, "test")
		close(done)
	}()
	midway(t, r)
	cancel()
	<-done
	runs := runsOf(t, r, "test")
	if len(runs) != 1 || runs[0].StopReason != history.StoppedEnding {
		t.Errorf("the log holds %+v, want one run stopped because ArrowLoop ended", runs)
	}
}
