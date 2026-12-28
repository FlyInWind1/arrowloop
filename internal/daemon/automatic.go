package daemon

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// RunAutomatically is what the clock and the watcher call. Everything in it is
// a restraint on work nobody is watching; a person pressing the button has
// already decided, so Run does none of this.
func (r *Runner) RunAutomatically(ctx context.Context, name string) (history.Run, error) {
	j, ok := r.config().Find(name)
	if !ok {
		return history.Run{}, fmt.Errorf("no job called %q", name)
	}
	if err := r.heldBack(ctx, j); err != nil {
		return history.Run{}, err
	}
	// A drive in a drawer is remembered rather than logged as a failure, so
	// the interface can say it is waiting. A before command may be what
	// mounts it, so such a job finds out from the run.
	if j.Before == "" {
		if err := r.away(j); err != nil {
			r.waitForDrive(j.Key(), err)
			return history.Run{}, err
		}
	}
	r.waiting.clear(j.Key())

	// The space check lists both sides, so it waits for the job's claim, and
	// a refusal is recorded like any failure so the retry policy sees it.
	rec, err := r.runAs(ctx, j.Key(), true, func(ctx context.Context, j job.Job, live *history.Live) (apply.Result, *plan.Plan, error) {
		if err := r.roomFor(ctx, j); err != nil {
			return apply.Result{}, nil, err
		}
		var only []string
		if j.ReportOnly {
			// An empty selection, not nil: nil means everything, while an
			// empty list plans in full, records the run and filters every
			// action away.
			only = []string{}
		}
		return r.execute(ctx, j, only, nil, nil, nil, live)
	})
	return rec, err
}

// heldBack asks this machine's condition about an automatic run of j, and
// remembers a job the network holds so it runs once the network allows it.
func (r *Runner) heldBack(ctx context.Context, j job.Job) error {
	if cond := r.condition(); cond != nil {
		if err := cond(ctx, j); err != nil {
			var hold job.NetworkHold
			if errors.As(err, &hold) {
				r.offNetwork.note(j.Key(), time.Now())
			}
			return fmt.Errorf("%w: %w", ErrHeldBack, err)
		}
	}
	r.offNetwork.clear(j.Key())
	return nil
}
