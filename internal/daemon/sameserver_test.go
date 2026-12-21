package daemon

import (
	"context"
	"errors"
	"fmt"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/rclone/rclone/fs/config/obscure"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// dueToEach is a phone's runner with one nightly job from a local folder to
// each of remotes, in that order, on a network that lets every run start.
func dueToEach(t *testing.T, remotes ...string) *Runner {
	t.Helper()
	dir := t.TempDir()
	hist, err := history.Open(context.Background(), filepath.Join(dir, "history.db"))
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	t.Cleanup(func() { hist.Close() })
	cfg := &job.Config{ParallelJobs: 1}
	for i, remote := range remotes {
		name := fmt.Sprintf("job%d", i)
		cfg.Jobs = append(cfg.Jobs, job.Job{
			Name: name, Left: t.TempDir(), Right: remote,
			State: filepath.Join(dir, name+".db"), Schedule: "0 3 * * *", QuietPeriod: "0s",
		})
	}
	r := New(cfg, hist, t.Logf)
	r.SetCondition(func(context.Context, job.Job) error { return nil })
	return r
}

// atHost is a folder on an SFTP server under a name no resolver answers.
func atHost(host, folder string) string {
	return fmt.Sprintf(":sftp,host=%s,user=someone,pass=%s:%s", host, obscure.MustObscure("secret"), folder)
}

// Once a wake-up found the NAS out of reach, the other jobs on it wait for the
// next wake-up instead of each waiting out the server again, while a job on
// another server still gets its try.
func TestAWakeUpLeavesTheOtherJobsOnAServerOutOfReachForTheNext(t *testing.T) {
	r := dueToEach(t, atHost("nas.invalid", "photos"), atHost("nas.invalid", "music"), atHost("cloud.invalid", "docs"))
	photos, music, docs := r.config().Jobs[0].Key(), r.config().Jobs[1].Key(), r.config().Jobs[2].Key()

	due := r.RunDue(context.Background())

	if len(due.Jobs) != 3 {
		t.Fatalf("wake-up %+v, want all three jobs looked at", due)
	}
	for _, o := range []Outcome{due.Jobs[0], due.Jobs[2]} {
		if f := failure.OfError(o.Err); f == nil || f.Code != failure.Unreachable {
			t.Errorf("%s ended with %v, want its server tried and out of reach", o.Job, o.Err)
		}
	}
	if !errors.Is(due.Jobs[1].Err, ErrServerAway) {
		t.Errorf("the second job on the NAS ended with %v, want it held for the server", due.Jobs[1].Err)
	}
	if due.Failed != 0 || due.Held != 3 {
		t.Errorf("held %d, failed %d, want every job held", due.Held, due.Failed)
	}
	runs, err := r.hist.Recent(context.Background(), music, history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 0 {
		t.Errorf("the held job has %d runs in its history, want none", len(runs))
	}
	next := time.Now().Add(16 * time.Minute)
	if owed := r.Due(context.Background(), next); !slices.Contains(owed, music) || !slices.Contains(owed, photos) || !slices.Contains(owed, docs) {
		t.Errorf("due at the next wake-up: %v, want the held job owed with the others", owed)
	}
}

// recordRun writes a run of the runner's first job into its history: an error
// means it failed.
func recordRun(t *testing.T, r *Runner, at time.Time, err string) {
	t.Helper()
	j := r.config().Jobs[0]
	if writeErr := r.hist.Record(context.Background(), history.Run{JobID: j.ID, Job: j.Name, Started: at, Finished: at, Err: err}, nil); writeErr != nil {
		t.Fatalf("record: %v", writeErr)
	}
}

const outOfReachText = "the right side could not be opened: no answer within 1m15s"

// A phone's wake-up ends once its due jobs are done, so trying a server out of
// reach again within it only keeps the phone awake. The next wake-up tries.
func TestAPhoneLeavesAServerOutOfReachToItsNextWakeUp(t *testing.T) {
	r := dueTo(t, homeNAS())
	r.RetryOutOfReachAtWakeUps()
	key := r.config().Jobs[0].Key()
	failed := time.Now().Add(-time.Hour)
	recordRun(t, r, failed, outOfReachText)

	if slices.Contains(r.Retrying(context.Background(), failed.Add(6*time.Minute)), key) {
		t.Error("the minute check tried the server out of reach again within the wake-up")
	}
	if !slices.Contains(r.Due(context.Background(), failed.Add(16*time.Minute)), key) {
		t.Error("the next wake-up does not try the server out of reach again")
	}
}

func TestAPhoneStillRetriesAFailureThatIsNotAServerOutOfReach(t *testing.T) {
	r := dueTo(t, homeNAS())
	r.RetryOutOfReachAtWakeUps()
	key := r.config().Jobs[0].Key()
	failed := time.Now().Add(-time.Hour)
	recordRun(t, r, failed, "permission denied")

	if !slices.Contains(r.Retrying(context.Background(), failed.Add(6*time.Minute)), key) {
		t.Error("the minute check left a failure other than an unreachable server to the next wake-up")
	}
}

func TestAComputerRetriesAServerOutOfReachAfterTheWait(t *testing.T) {
	r := dueTo(t, homeNAS())
	key := r.config().Jobs[0].Key()
	failed := time.Now().Add(-time.Hour)
	recordRun(t, r, failed, outOfReachText)

	if !slices.Contains(r.Retrying(context.Background(), failed.Add(6*time.Minute)), key) {
		t.Error("a computer did not retry the server out of reach after the wait")
	}
}

// A job whose own VPN did not come up learned nothing about the server, so a
// job that reaches it without the VPN still gets its try.
func TestAJobWhoseVPNDidNotComeUpHoldsNoOtherJobOnItsServer(t *testing.T) {
	r := dueToEach(t, atHost("nas.invalid", "photos"))
	tunnel := fmt.Errorf("%w: no handshake with the provider", ErrVPNDown)
	if server := r.unreachedServer(r.config().Jobs[0].Key(), tunnel); server != "" {
		t.Errorf("a VPN that did not come up marked %q as out of reach", server)
	}
	reached := fmt.Errorf("the right side could not be opened: %w", errors.New("no answer within 1m15s"))
	if server := r.unreachedServer(r.config().Jobs[0].Key(), reached); server == "" {
		t.Error("a server that did not answer was not marked as out of reach")
	}
}
