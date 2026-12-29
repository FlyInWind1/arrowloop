package daemon

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/notify"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// rot changes a file's bytes and puts its old time back, as a run never
// notices.
func rot(t *testing.T, dir, name string) {
	t.Helper()
	path := filepath.Join(dir, name)
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	write(t, path, strings.Repeat("x", int(info.Size())))
	if err := os.Chtimes(path, info.ModTime(), info.ModTime()); err != nil {
		t.Fatalf("chtimes: %v", err)
	}
}

// known has the engine see the job today, so its first check is due tomorrow.
func known(t *testing.T, r *Runner) (tomorrow time.Time) {
	t.Helper()
	now := time.Now()
	if key := r.CheckDue(context.Background(), now); key != "" {
		t.Fatalf("%s is due for a check on the day it was first seen", key)
	}
	return now.Add(checkFirst + time.Minute)
}

func keyOfTest(r *Runner) string { return r.config().Jobs[0].Key() }

func found(t *testing.T, r *Runner) (Check, []string) {
	t.Helper()
	c, findings, err := r.CheckFound(context.Background(), keyOfTest(r))
	if err != nil {
		t.Fatalf("read the check: %v", err)
	}
	var out []string
	for _, f := range findings {
		out = append(out, f.Code+" "+f.Path)
	}
	return c, out
}

// changed reloads the runner with an edited copy of its configuration.
func changed(r *Runner, edit func(*job.Config)) {
	cfg := *r.config()
	cfg.Jobs = append([]job.Job(nil), cfg.Jobs...)
	edit(&cfg)
	r.Reload(&cfg)
}

func TestAJobIsCheckedADayAfterItIsSeenAndThenMonthly(t *testing.T) {
	ctx := context.Background()
	r, _, right := syncedPair(t)
	tomorrow := known(t, r)
	if key := r.CheckDue(ctx, tomorrow); key != keyOfTest(r) {
		t.Fatalf("due tomorrow is %q, want the job", key)
	}
	rot(t, right, "datei-07.txt")

	run := r.RunCheck(ctx, tomorrow)
	if run.Job != "test" || !run.Finished || len(run.Found) != 1 || run.Found[0].Kind != "damaged" || run.Found[0].Held {
		t.Errorf("the check reported %+v", run)
	}
	c, files := found(t, r)
	if c.Last == nil || c.Last.Compared != 40 || c.Last.Unread != 0 || c.Last.Found != 1 || !c.Last.Began.Equal(tomorrow) || c.Going != nil {
		t.Errorf("the job shows %+v", c.Last)
	}
	if len(files) != 1 || files[0] != "contentChanged datei-07.txt" {
		t.Errorf("found %v", files)
	}

	if key := r.CheckDue(ctx, tomorrow.Add(29*24*time.Hour)); key != "" {
		t.Errorf("%s is due again within the month", key)
	}
	if key := r.CheckDue(ctx, tomorrow.Add(checkEvery)); key == "" {
		t.Error("nothing is due after a month")
	}
}

func TestACheckKeepsToWhatHoldsAutomaticRuns(t *testing.T) {
	ctx := context.Background()
	for name, hold := range map[string]func(t *testing.T, r *Runner){
		"switched off": func(_ *testing.T, r *Runner) {
			changed(r, func(cfg *job.Config) { cfg.AutoCheck.Off = true })
		},
		"paused job": func(_ *testing.T, r *Runner) {
			changed(r, func(cfg *job.Config) { cfg.Jobs[0].Disabled = true })
		},
		"all paused": func(_ *testing.T, r *Runner) {
			changed(r, func(cfg *job.Config) { cfg.PauseAutomatic = true })
		},
		"on battery": func(_ *testing.T, r *Runner) {
			r.SetCondition(func(context.Context, job.Job) error { return errors.New("on battery") })
		},
		"a run going": func(t *testing.T, r *Runner) {
			if !r.claim("another", func(error) {}) {
				t.Fatal("claim")
			}
		},
		"held job": func(_ *testing.T, r *Runner) {
			r.anomalies.Raise(anomaly.Finding{JobID: keyOfTest(r), Job: "test", Kind: anomaly.Delete})
		},
		"no record": func(t *testing.T, r *Runner) {
			if err := os.Remove(r.config().Jobs[0].State); err != nil {
				t.Fatalf("remove: %v", err)
			}
		},
	} {
		t.Run(name, func(t *testing.T) {
			r, _, _ := syncedPair(t)
			tomorrow := known(t, r)
			hold(t, r)
			if key := r.CheckDue(ctx, tomorrow); key != "" {
				t.Errorf("%s is due", key)
			}
			if run := r.RunCheck(ctx, tomorrow); run.Job != "" {
				t.Errorf("the check ran: %+v", run)
			}
		})
	}
}

func TestARunStopsACheckWhichGoesOnLater(t *testing.T) {
	ctx := context.Background()
	r, left, _ := syncedPair(t)
	tomorrow := known(t, r)
	rot(t, left, "datei-00.txt")
	key := keyOfTest(r)
	began := tomorrow.Add(-time.Hour)
	if err := r.hist.SaveCheck(ctx, key, history.Check{Began: began, After: "datei-29.txt", Done: 30, Total: 40, Compared: 30}); err != nil {
		t.Fatalf("save: %v", err)
	}

	stopped := false
	c := &checking{key: key, stop: func() { stopped = true }, ended: make(chan struct{})}
	r.mu.Lock()
	r.checking = c
	r.mu.Unlock()
	if view, _ := found(t, r); view.Going == nil || !view.Going.Running || view.Going.Done != 30 {
		t.Errorf("the job shows %+v while it is checked", view.Going)
	}
	if !r.claim(key, func(error) {}) {
		t.Fatal("the check kept a run from starting")
	}
	if !stopped {
		t.Error("the check goes on beside the run")
	}
	r.release(key)
	r.mu.Lock()
	r.checking = nil
	r.mu.Unlock()

	run := r.RunCheck(ctx, tomorrow)
	if !run.Finished {
		t.Errorf("the check reported %+v", run)
	}
	if view, _ := found(t, r); view.Last == nil || view.Last.Found != 0 || view.Last.Compared != 40 || !view.Last.Began.Equal(began) {
		t.Errorf("the job shows %+v", view.Last)
	}
}

func TestACheckGoesOnAfterARestart(t *testing.T) {
	ctx := context.Background()
	r, _, right := syncedPair(t)
	tomorrow := known(t, r)
	rot(t, right, "datei-35.txt")
	began := tomorrow.Add(-time.Hour)
	if err := r.hist.SaveCheck(ctx, keyOfTest(r), history.Check{Began: began, After: "datei-29.txt", Done: 30, Total: 40, Compared: 30}); err != nil {
		t.Fatalf("save: %v", err)
	}

	again := New(r.config(), r.hist, nil)
	if run := again.RunCheck(ctx, tomorrow); !run.Finished {
		t.Errorf("the check reported %+v", run)
	}
	if view, _ := found(t, again); view.Last == nil || view.Last.Found != 1 || view.Last.Compared != 40 || !view.Last.Began.Equal(began) {
		t.Errorf("the job shows %+v", view.Last)
	}
}

func TestACheckStoppedBeforeItsFirstFileWaitsAnHour(t *testing.T) {
	ctx := context.Background()
	r, _, _ := syncedPair(t)
	tomorrow := known(t, r)
	var said []string
	r.log = func(format string, args ...any) {
		said = append(said, fmt.Sprintf(format, args...))
		if len(said) == 1 {
			r.claim("another", func(error) {})
		}
	}
	if run := r.RunCheck(ctx, tomorrow); run.Job != "test" || run.Finished {
		t.Fatalf("the check reported %+v, want it stopped by the run", run)
	}
	if len(said) != 1 {
		t.Errorf("the log says %q, want only the start of the check", said)
	}
	r.release("another")

	if key := r.CheckDue(ctx, tomorrow.Add(time.Minute)); key != "" {
		t.Error("the check lists both sides again a minute later")
	}
	if key := r.CheckDue(ctx, tomorrow.Add(checkRetry)); key == "" {
		t.Error("the check does not go on after an hour")
	}
}

func TestAnEngineLeftToWakeUpsStartsNoCheckByItsClock(t *testing.T) {
	ctx := context.Background()
	for _, wakeUps := range []bool{false, true} {
		r, _, _ := syncedPair(t)
		if err := r.hist.AwaitCheck(ctx, keyOfTest(r), checkedSides(r.config().Jobs[0]), time.Now().Add(-2*checkFirst)); err != nil {
			t.Fatalf("await: %v", err)
		}
		if wakeUps {
			r.RetryOutOfReachAtWakeUps()
		}
		for _, e := range r.schedule(ctx, ctx).Entries() {
			e.Job.Run()
		}
		if c, _ := found(t, r); (c.Last == nil) != wakeUps {
			t.Errorf("left to wake-ups %v, the clock made the check %+v", wakeUps, c.Last)
		}
	}
}

func TestAnUnreachableSidePausesTheCheck(t *testing.T) {
	ctx := context.Background()
	r, _, right := syncedPair(t)
	tomorrow := known(t, r)
	if err := os.Rename(right, right+"-away"); err != nil {
		t.Fatalf("rename: %v", err)
	}
	if run := r.RunCheck(ctx, tomorrow); run.Finished {
		t.Errorf("the check reported %+v with a side gone", run)
	}
	if err := os.Rename(right+"-away", right); err != nil {
		t.Fatalf("rename: %v", err)
	}
	if key := r.CheckDue(ctx, tomorrow.Add(time.Minute)); key != "" {
		t.Error("the check tries again at once")
	}
	if run := r.RunCheck(ctx, tomorrow.Add(checkRetry)); !run.Finished {
		t.Errorf("the check did not go on: %+v", run)
	}
}

func damage(t *testing.T, r *Runner) (open, closed []anomaly.Finding) {
	t.Helper()
	is := func(f anomaly.Finding) bool { return f.Kind != anomaly.Damaged }
	open, closed = r.Findings(context.Background())
	return slices.DeleteFunc(open, is), slices.DeleteFunc(closed, is)
}

func TestDamagedFilesAreToldOnceEvenWithTheNotesOff(t *testing.T) {
	ctx := context.Background()
	r, left, right := syncedPair(t)
	changed(r, func(cfg *job.Config) { cfg.Anomalies.Off = true })
	in := newInbox(t)
	notifying(r, slack("chat", in.url("/chat"), notify.OnFailure))
	at := known(t, r)

	r.RunCheck(ctx, at)
	if got := in.all(); len(got) != 0 {
		t.Fatalf("a clean check said %v", got)
	}

	for _, name := range []string{"datei-01.txt", "datei-02.txt", "datei-03.txt", "datei-04.txt", "datei-05.txt", "datei-06.txt"} {
		rot(t, right, name)
	}
	at = at.Add(checkEvery)
	if run := r.RunCheck(ctx, at); len(run.Found) != 1 {
		t.Errorf("a phone hears %+v", run.Found)
	}
	got := in.all()
	if len(got) != 1 || !strings.Contains(got[0], "6 files") || !strings.Contains(got[0], "datei-05.txt") || strings.Contains(got[0], "datei-06.txt") || !strings.Contains(got[0], "and 1 more") {
		t.Fatalf("the channel got %v, want one message with the number and the first names", got)
	}
	open, _ := damage(t, r)
	if len(open) != 1 || open[0].Count != 6 || len(open[0].Paths) != 6 || open[0].Paths[5] != "datei-06.txt" || !strings.Contains(open[0].Detail, "6 files") {
		t.Fatalf("the open findings are %+v", open)
	}

	if err := r.Acknowledge(open[0].ID); err != nil {
		t.Fatal(err)
	}
	at = at.Add(checkEvery)
	if run := r.RunCheck(ctx, at); len(run.Found) != 0 || len(in.all()) != 1 {
		t.Errorf("files somebody has seen were told again: %+v, %v", run.Found, in.all())
	}

	rot(t, left, "datei-09.txt")
	if run := r.RunCheck(ctx, at.Add(checkEvery)); len(run.Found) != 1 || len(in.all()) != 2 {
		t.Errorf("another damaged file was not told: %+v, %v", run.Found, in.all())
	}
}

func TestARunThatCopiesTheFileAnewClearsItsFinding(t *testing.T) {
	ctx := context.Background()
	r, left, right := syncedPair(t)
	rot(t, right, "datei-07.txt")
	rot(t, right, "datei-08.txt")
	r.RunCheck(ctx, known(t, r))
	if _, files := found(t, r); len(files) != 2 {
		t.Fatalf("found %v", files)
	}

	write(t, filepath.Join(left, "datei-07.txt"), "a new version")
	if _, err := r.Run(ctx, "test"); err != nil {
		t.Fatalf("run: %v", err)
	}
	c, files := found(t, r)
	if c.Last.Found != 1 || len(files) != 1 || files[0] != "contentChanged datei-08.txt" {
		t.Errorf("left with %d findings: %v", c.Last.Found, files)
	}
	if open, _ := damage(t, r); len(open) != 1 || open[0].Count != 1 || len(open[0].Paths) != 1 || !strings.Contains(open[0].Detail, "1 file differs") {
		t.Errorf("the open findings are %+v, want the one file left", open)
	}

	write(t, filepath.Join(left, "datei-08.txt"), "a new version")
	if _, err := r.Run(ctx, "test"); err != nil {
		t.Fatalf("run: %v", err)
	}
	if open, closed := damage(t, r); len(open) != 0 || len(closed) != 1 || closed[0].Outcome != anomaly.Resolved {
		t.Errorf("open %+v, closed %+v, want it resolved", open, closed)
	}
}

func TestACleanCheckResolvesTheDamage(t *testing.T) {
	ctx := context.Background()
	r, _, right := syncedPair(t)
	at := known(t, r)
	path := filepath.Join(right, "datei-07.txt")
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	whole, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	rot(t, right, "datei-07.txt")
	r.RunCheck(ctx, at)
	if open, _ := damage(t, r); len(open) != 1 {
		t.Fatalf("the open findings are %+v", open)
	}

	write(t, path, string(whole))
	if err := os.Chtimes(path, info.ModTime(), info.ModTime()); err != nil {
		t.Fatalf("chtimes: %v", err)
	}
	r.RunCheck(ctx, at.Add(checkEvery))
	if c, files := found(t, r); c.Last.Found != 0 || len(files) != 0 {
		t.Errorf("a clean check left %v", files)
	}
	if open, closed := damage(t, r); len(open) != 0 || len(closed) != 1 || closed[0].Outcome != anomaly.Resolved {
		t.Errorf("open %+v, closed %+v, want it resolved", open, closed)
	}
}

func TestChecksAreForgottenWithTheJobAndItsRecord(t *testing.T) {
	ctx := context.Background()
	for name, end := range map[string]func(r *Runner){
		"removed job": func(r *Runner) { changed(r, func(cfg *job.Config) { cfg.Jobs = nil }) },
		"other folder": func(r *Runner) {
			changed(r, func(cfg *job.Config) { cfg.Jobs[0].Left = filepath.Join(cfg.Jobs[0].Left, "deeper") })
		},
		"record started over": func(r *Runner) { r.ForgetChecks(ctx, keyOfTest(r)) },
	} {
		t.Run(name, func(t *testing.T) {
			r, _, right := syncedPair(t)
			tomorrow := known(t, r)
			rot(t, right, "datei-07.txt")
			r.RunCheck(ctx, tomorrow)
			if open, _ := damage(t, r); len(open) != 1 {
				t.Fatalf("the open findings are %+v", open)
			}
			end(r)
			if got := r.Checks(ctx); len(got) != 0 {
				t.Errorf("left with %+v", got)
			}
			if open, _ := damage(t, r); len(open) != 0 {
				t.Errorf("the findings %+v outlived the check", open)
			}
		})
	}

	r, _, right := syncedPair(t)
	tomorrow := known(t, r)
	rot(t, right, "datei-07.txt")
	r.RunCheck(ctx, tomorrow)
	changed(r, func(cfg *job.Config) { cfg.Jobs[0].Schedule = "0 3 * * *" })
	if open, _ := damage(t, r); len(r.Checks(ctx)) != 1 || len(open) != 1 {
		t.Error("an edit that leaves the folders alone dropped the check")
	}
}

func TestAStoppedEngineTakesItsCheckAlong(t *testing.T) {
	r, _, _ := syncedPair(t)
	ctx, stop := context.WithCancel(context.Background())
	c := &checking{key: keyOfTest(r), stop: stop, ended: make(chan struct{})}
	r.mu.Lock()
	r.checking = c
	r.mu.Unlock()
	go func() {
		<-ctx.Done()
		r.mu.Lock()
		r.checking = nil
		r.mu.Unlock()
	}()
	wait, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	r.StopAll(wait)
	if ctx.Err() == nil || wait.Err() != nil {
		t.Error("the check outlived the engine")
	}
}
