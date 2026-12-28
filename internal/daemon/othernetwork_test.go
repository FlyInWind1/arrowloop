package daemon

import (
	"context"
	"errors"
	"sync/atomic"
	"testing"
	"time"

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

// The wait for a slot can outlast the network the job was asked for on.
func TestAQueuedTurnIsHeldWhenTheNetworkChangedMeanwhile(t *testing.T) {
	r := smallRunner(t, smallConfig(t))
	startSlow(t, r)
	var away atomic.Bool
	r.SetCondition(func(context.Context, job.Job) error {
		if away.Load() {
			return job.HeldOtherWifi
		}
		return nil
	})
	done := make(chan error, 1)
	go func() {
		_, err := r.RunAutomatically(context.Background(), "quick")
		done <- err
	}()
	waitForClaim(t, r, "quick")
	away.Store(true)
	r.Cancel("slow")
	select {
	case err := <-done:
		if !errors.Is(err, ErrHeldBack) || !errors.Is(err, job.HeldOtherWifi) {
			t.Errorf("the turn ended with %v, want it held for its wifi", err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("the waiting run never had its turn")
	}
	if n := len(runsOf(t, r, "quick")); n != 0 {
		t.Errorf("the job ran %d times on the other wifi", n)
	}
	if _, held := r.offNetwork.Since(r.keyOf("quick")); !held {
		t.Error("the job is not marked to run once it is back on its wifi")
	}
}
