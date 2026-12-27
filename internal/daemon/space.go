package daemon

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/precheck"
)

// ErrNotEnoughSpace stops a run that would not fit. It is its own error because
// a run refused before it started left everything as it was.
var ErrNotEnoughSpace = errors.New("not enough room on the destination")

// roomFor refuses an automatic run whose plan would not fit. A full destination
// leaves a partial file behind and a state database that disagrees with the
// disk. A job started by hand is not checked: the estimate can be wrong either
// way, and a person will read the error. The run finds out by itself whether it
// may write.
func (r *Runner) roomFor(ctx context.Context, j job.Job) error {
	return refusalFrom(checkSpace(ctx, j, precheck.Opts{NoProbe: true}))
}

// checkSpace is a variable so tests can make a destination look full, which
// cannot be staged on a real disk.
var checkSpace = precheck.Check

// refusalFrom decides which of a report's findings stops a run: the space
// finding, and a server out of reach, which the run would only wait for once
// more. The run reports any other side it cannot open better itself, and
// creates a side that does not exist yet, so refusing over those would fail the
// first run of every new job.
func refusalFrom(report precheck.Report) error {
	if report.OK {
		return nil
	}
	var tight []string
	for _, f := range report.Findings {
		switch f.Code {
		case "notEnoughSpace":
			tight = append(tight, f.Text)
		case "sideUnreachable":
			if why := failure.Of(f.Vars["error"]); why != nil && why.Code == failure.Unreachable {
				return errors.New(f.Text)
			}
		}
	}
	if len(tight) == 0 {
		return nil
	}
	return fmt.Errorf("%w: %s", ErrNotEnoughSpace, strings.Join(tight, "; "))
}
