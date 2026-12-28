package daemon

import (
	"context"
	"slices"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/notify"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// A phone that loses its network halfway through a run leaves files for
// later. The run is no failure, and the job is owed again at the next wake-up
// that has a network rather than at its next scheduled turn.
func TestARunTheNetworkLeftIsOwedAgainOnceTheNetworkIsBack(t *testing.T) {
	r := runnerWithALink(t)
	r.config().Jobs[0].Schedule = "0 3 * * *"
	online := true
	asked := 0
	r.SetCondition(func(context.Context, job.Job) error {
		asked++
		// The first two come before the run starts.
		if asked > 2 && !online {
			return job.ErrNoNetwork
		}
		return nil
	})
	online = false

	due := r.RunDue(context.Background())
	if len(due.Jobs) != 1 || due.Jobs[0].Run.Skipped != 1 || due.Failed != 0 || due.Held != 1 {
		t.Fatalf("wake-up %+v, want the run held with its file left for later", due)
	}

	online = true
	if got := r.Due(context.Background(), time.Now()); !slices.Equal(got, []string{r.config().Jobs[0].Key()}) {
		t.Errorf("due %v once the network is back, want the job", got)
	}
}

func TestARunThatLeftAFileWithTheNetworkThereWaitsForItsTurn(t *testing.T) {
	r := runnerWithALink(t)
	r.config().Jobs[0].Schedule = "0 3 * * *"
	r.SetCondition(func(context.Context, job.Job) error { return nil })

	if due := r.RunDue(context.Background()); due.Held != 0 {
		t.Fatalf("wake-up %+v, want the run counted as one that ran", due)
	}
	if got := r.Due(context.Background(), time.Now()); len(got) != 0 {
		t.Errorf("due %v right after a run, want nothing until 3:00", got)
	}
}

// A run the network left is no success, so the failing note on the job stays
// open through it.
func TestARunTheNetworkLeftKeepsTheFailingNote(t *testing.T) {
	r := runnerWithASettlingFile(t)
	ctx := context.Background()
	key := r.config().Jobs[0].Key()
	for i := range job.DefaultFailingAfter {
		at := time.Now().Add(time.Duration(i-10) * time.Minute)
		rec := history.Run{JobID: key, Job: "test", Started: at, Finished: at.Add(time.Second), Err: "server unreachable"}
		if err := r.hist.Record(ctx, rec, nil); err != nil {
			t.Fatal(err)
		}
		r.review(ctx, rec)
	}
	if !r.anomalies.Has(key, anomaly.Failing) {
		t.Fatal("no note about failing to begin with")
	}

	r.SetCondition(func(context.Context, job.Job) error { return job.ErrNoNetwork })
	if rec, err := r.Run(ctx, "test"); err != nil || !rec.Offline {
		t.Fatalf("run %+v, %v: want one the network left", rec, err)
	}
	if !r.anomalies.Has(key, anomaly.Failing) {
		t.Error("the run the network left closed the note that the job keeps failing")
	}
}

// Nor does such a run close an overdue note, which would come back as new and
// tell somebody again what they have already seen.
func TestARunTheNetworkLeftKeepsASeenOverdueNoteQuiet(t *testing.T) {
	r := runnerWithASettlingFile(t)
	ctx := context.Background()
	yes := true
	r.config().Anomalies.NotifyNotes = &yes
	r.config().Jobs[0].Schedule = "0 3 * * *"
	key := r.config().Jobs[0].Key()

	long := time.Now().Add(-10 * 24 * time.Hour)
	if err := r.hist.Record(ctx, history.Run{JobID: key, Job: "test", Started: long, Finished: long.Add(time.Minute)}, nil); err != nil {
		t.Fatal(err)
	}
	open, _ := r.Findings(ctx)
	if len(open) != 1 || open[0].Kind != anomaly.Overdue {
		t.Fatalf("got %+v, want one overdue note", open)
	}
	if err := r.Acknowledge(open[0].ID); err != nil {
		t.Fatal(err)
	}
	r.drainTold()

	r.SetCondition(func(context.Context, job.Job) error { return job.ErrNoNetwork })
	if rec, err := r.Run(ctx, "test"); err != nil || !rec.Offline {
		t.Fatalf("run %+v, %v: want one the network left", rec, err)
	}
	r.overdue(ctx, time.Now())
	if told := r.drainTold(); len(told) != 0 {
		t.Errorf("a note somebody had seen is told again: %+v", told)
	}
}

func TestARunTheNetworkLeftTellsItsCheckNoSuccess(t *testing.T) {
	if got := ending(history.Run{Copied: 2, Skipped: 40, Offline: true}); got != notify.PingLog {
		t.Errorf("the check hears %v, want only a log line", got)
	}
}
