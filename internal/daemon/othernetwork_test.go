package daemon

import (
	"context"
	"errors"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// heldTurn is a job whose turn came while it was on another wifi, and the
// condition it is under from then on.
func heldTurn(t *testing.T) (*Runner, *error) {
	t.Helper()
	r, _, _ := syncedPair(t)
	var hold error = job.HeldOtherWifi
	r.SetCondition(func(context.Context, job.Job) error { return hold })
	if _, err := r.RunAutomatically(context.Background(), "test"); !errors.Is(err, job.HeldOtherWifi) {
		t.Fatalf("a turn on another wifi ended with %v", err)
	}
	return r, &hold
}

func TestATurnHeldForItsWifiRunsOnceTheMachineIsBackOnIt(t *testing.T) {
	r, hold := heldTurn(t)
	r.catchUp(context.Background())
	if n := len(runsOf(t, r, "test")); n != 1 {
		t.Fatalf("the job ran %d times on the other wifi", n-1)
	}

	*hold = errors.New("sync is paused")
	r.catchUp(context.Background())
	if n := len(runsOf(t, r, "test")); n != 1 {
		t.Fatalf("the job ran %d times while something else held it", n-1)
	}

	*hold = nil
	r.catchUp(context.Background())
	r.catchUp(context.Background())
	if n := len(runsOf(t, r, "test")); n != 2 {
		t.Errorf("back on its wifi the job ran %d times, want once", n-1)
	}
}

func TestARunByHandMakesUpForATurnHeldForItsWifi(t *testing.T) {
	r, hold := heldTurn(t)
	if _, err := r.Run(context.Background(), "test"); err != nil {
		t.Fatalf("run by hand: %v", err)
	}
	*hold = nil
	r.catchUp(context.Background())
	if n := len(runsOf(t, r, "test")); n != 2 {
		t.Errorf("the log holds %d runs, want the first and the one by hand", n)
	}
}

func TestATurnHeldForItsWifiLeavesACatchUpToThePhonesWakeUp(t *testing.T) {
	r, hold := heldTurn(t)
	r.RetryOutOfReachAtWakeUps()
	*hold = nil
	r.catchUp(context.Background())
	if n := len(runsOf(t, r, "test")); n != 1 {
		t.Errorf("the job ran %d times between wake-ups", n-1)
	}
}
