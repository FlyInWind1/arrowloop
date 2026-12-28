package daemon

import (
	"context"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"github.com/rclone/rclone/fs/config/obscure"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// dueTo is a phone's runner with one nightly job from a local folder to
// remote, on a network that lets every run start.
func dueTo(t *testing.T, remote string) *Runner {
	t.Helper()
	dir := t.TempDir()
	hist, err := history.Open(context.Background(), filepath.Join(dir, "history.db"))
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	t.Cleanup(func() { hist.Close() })
	cfg := &job.Config{
		Jobs: []job.Job{{
			Name: "photos", Left: t.TempDir(), Right: remote,
			State: filepath.Join(dir, "photos.db"), Schedule: "0 3 * * *", QuietPeriod: "0s",
		}},
		ParallelJobs: 1,
	}
	r := New(cfg, hist, t.Logf)
	r.SetCondition(func(context.Context, job.Job) error { return nil })
	return r
}

// homeNAS is a server under a name only the router at home answers. No
// resolver answers this one, which Go words the same on every system, unlike a
// refused connection.
func homeNAS() string {
	return fmt.Sprintf(":sftp,host=nas.invalid,user=someone,pass=%s:", obscure.MustObscure("secret"))
}

// wakeLater is a wake-up after the clock has moved on. Windows can stamp several
// quick runs with the same time, and a retry is due only after its wait.
func wakeLater(r *Runner) Due {
	for start := time.Now().UnixNano(); time.Now().UnixNano() < start+int64(time.Microsecond); {
		time.Sleep(time.Microsecond)
	}
	return r.RunDue(context.Background())
}

// A phone away from home reaches the internet but not the NAS at home. The job
// is still owed, and nobody has anything to fix.
func TestAServerOutOfReachIsNoFailureOfTheWakeUp(t *testing.T) {
	due := dueTo(t, homeNAS()).RunDue(context.Background())

	if len(due.Jobs) != 1 || due.Jobs[0].Err == nil {
		t.Fatalf("wake-up %+v, want the one job tried and not reaching its server", due)
	}
	if due.Failed != 0 || due.Held != 1 || due.Reason != "" {
		t.Errorf("held %d, failed %d, reason %q, want the run counted as held", due.Held, due.Failed, due.Reason)
	}
}

// A server that stays out of reach is still noticed: its runs fail in the
// history, and a few in a row give the job the note the app shows.
func TestAServerThatStaysOutOfReachGetsTheNoteAboutAJobThatKeepsFailing(t *testing.T) {
	r := dueTo(t, homeNAS())
	r.config().Retry.Wait = "1ns"
	for range job.DefaultFailingAfter {
		if due := wakeLater(r); due.Held != 1 {
			t.Fatalf("wake-up %+v, want the run counted as held", due)
		}
	}

	open, _ := r.Findings(context.Background())
	if !slices.ContainsFunc(open, func(f anomaly.Finding) bool { return f.Kind == anomaly.Failing }) {
		t.Errorf("open findings %+v, want the note about a job that keeps failing", open)
	}
}

func TestAServerThatRefusesTheSignInFailsTheWakeUp(t *testing.T) {
	host := &slowHost{root: t.TempDir(), perSecond: 1 << 20}
	remote := strings.Replace(host.start(t), "user=tester", "user=stranger", 1)
	due := dueTo(t, remote).RunDue(context.Background())

	if due.Failed != 1 || due.Reason == "" {
		t.Errorf("held %d, failed %d, reason %q, want the failure told", due.Held, due.Failed, due.Reason)
	}
}

func TestTheReasonOfAWakeUpNamesTheJobAndHoldsNoLogin(t *testing.T) {
	host := &slowHost{root: t.TempDir(), perSecond: 1 << 20}
	r := dueTo(t, strings.Replace(host.start(t), "user=tester", "user=stranger", 1))
	due := r.RunDue(context.Background())

	if !strings.HasPrefix(due.Reason, r.config().Jobs[0].Name+": ") {
		t.Errorf("reason %q does not start with the job's name", due.Reason)
	}
	if strings.Contains(due.Reason, "stranger") || strings.Contains(due.Reason, "pass=") {
		t.Errorf("reason %q holds the login", due.Reason)
	}
}

// germanRefusal is a refused connection as a Windows set to German words it.
type germanRefusal struct{}

func (germanRefusal) Error() string {
	return "Es konnte keine Verbindung hergestellt werden, da der Zielcomputer die Verbindung verweigerte."
}

func (germanRefusal) Unwrap() error {
	if runtime.GOOS == "windows" {
		return syscall.Errno(10061) // WSAECONNREFUSED, which syscall does not name
	}
	return syscall.ECONNREFUSED
}

// The job card and History name a run from the text it kept.
func TestARunRefusedInTheSystemsLanguageIsNamedInTheHistory(t *testing.T) {
	r, _ := runnerFor(t, "0s")
	key := r.config().Jobs[0].Key()
	refused := fmt.Errorf("right side %q: %w", ":ftp,host=nas:", &net.OpError{Op: "dial", Net: "tcp", Err: os.NewSyscallError("connectex", germanRefusal{})})
	if _, err := r.runAs(context.Background(), key, false, func(context.Context, job.Job, *history.Live) (apply.Result, *plan.Plan, error) {
		return apply.Result{}, nil, refused
	}); err == nil {
		t.Fatal("the run did not fail")
	}

	runs, err := r.hist.Recent(context.Background(), key, history.ShowAll, 1)
	if err != nil || len(runs) != 1 {
		t.Fatalf("runs %+v, %v, want the failed run", runs, err)
	}
	if f := failure.Of(runs[0].Err); f == nil || f.Code != failure.Unreachable {
		t.Errorf("Of(%q) = %+v, want a server out of reach", runs[0].Err, f)
	}
}

// awayFor gives the runner's job a last good run that long ago.
func awayFor(t *testing.T, r *Runner, ago time.Duration) {
	t.Helper()
	j := r.config().Jobs[0]
	finished := time.Now().Add(-ago)
	if err := r.hist.Record(context.Background(), history.Run{JobID: j.Key(), Job: j.Name, Started: finished.Add(-time.Minute), Finished: finished}, nil); err != nil {
		t.Fatal(err)
	}
}

// A server that has been out of reach for longer than a job may be overdue is
// probably gone, so the wake-up names it, once.
func TestAServerGoneLongerThanTheJobMayBeOverdueIsNamedOnce(t *testing.T) {
	r := dueTo(t, homeNAS())
	r.config().Retry.Wait = "1ns"
	awayFor(t, r, 5*24*time.Hour)

	first := r.RunDue(context.Background())
	if first.Failed != 0 || first.Held != 1 || len(first.Gone) != 1 || first.Gone[0].Job != "photos" {
		t.Fatalf("held %d, failed %d, gone %+v, want photos named as gone", first.Held, first.Failed, first.Gone)
	}
	if since := time.Since(first.Gone[0].Since); since < 5*24*time.Hour-time.Minute || since > 5*24*time.Hour+time.Minute {
		t.Errorf("gone since %s, want the last good run five days ago", first.Gone[0].Since)
	}
	if again := wakeLater(r); len(again.Gone) != 0 || again.Held != 1 {
		t.Errorf("next wake-up held %d, gone %+v, want it quiet once told", again.Held, again.Gone)
	}
}

// A day away from home is not long enough to be told about.
func TestAServerOutOfReachForADayStaysQuiet(t *testing.T) {
	r := dueTo(t, homeNAS())
	awayFor(t, r, 24*time.Hour)

	if due := r.RunDue(context.Background()); due.Failed != 0 || due.Held != 1 || len(due.Gone) != 0 {
		t.Errorf("held %d, failed %d, gone %+v, want the run held", due.Held, due.Failed, due.Gone)
	}
}
