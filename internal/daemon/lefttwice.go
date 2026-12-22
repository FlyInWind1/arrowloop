package daemon

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// leftAgain names the paths this run left for later that the job's previous
// run had left for later too, or returns "" when there are none. Leaving a file
// once is routine, since the next run tries again; leaving it twice means the
// retry did not help and somebody has to look, unless the job was told to
// ignore files it has no permission for. A file that is still being written
// gets longer, see withoutBusy. A symlink or another entry the engine
// never carries is left alone by every run, so it stays in the list without
// failing the job. The same few come back with their reasons as codes, for an
// interface to word.
func (r *Runner) leftAgain(ctx context.Context, j job.Job, skipped []plan.Skip) (string, *failure.Twice) {
	if r.hist == nil || len(skipped) == 0 {
		return "", nil
	}
	before, err := r.hist.LeftLastTime(context.WithoutCancel(ctx), j.Key())
	if err != nil {
		r.log("%s: could not read what the last run left for later: %v", j.Name, err)
		return "", nil
	}
	again := slices.DeleteFunc(slices.Clone(skipped), func(s plan.Skip) bool {
		return !before[s.Path] || s.Reason.Code == "unsupported" || j.IgnoreDenied && denied(s.Reason)
	})
	again = r.withoutBusy(ctx, j, again)
	if len(again) == 0 {
		return "", nil
	}
	// The run's log holds the whole list, so the sentence names a few.
	const named = 3
	twice := &failure.Twice{More: max(len(again)-named, 0), Denied: slices.ContainsFunc(again, func(s plan.Skip) bool { return denied(s.Reason) })}
	var b strings.Builder
	b.WriteString("left for later in two runs in a row: ")
	for i, s := range again[:min(len(again), named)] {
		if i > 0 {
			b.WriteString("; ")
		}
		fmt.Fprintf(&b, "%s (%s)", s.Path, s.Reason)
		twice.Files = append(twice.Files, failure.Left{Path: s.Path, Code: s.Reason.Code, Vars: s.Reason.Vars, Text: s.Reason.Text})
	}
	if twice.More > 0 {
		fmt.Fprintf(&b, "; and %d more", twice.More)
	}
	return b.String(), twice
}

// busyLimit is how long a file may keep changing before leaving it for later
// fails the run. A job that watches its folder runs again within a minute, so
// a long copy or a recording would otherwise fail it.
const busyLimit = time.Hour

// withoutBusy drops the files that are left only because they are still being
// written, unless every run of the last hour left them. A job that waits longer
// than that for a file to settle has its own quiet period as the limit.
func (r *Runner) withoutBusy(ctx context.Context, j job.Job, again []plan.Skip) []plan.Skip {
	limit := busyLimit
	busy := false
	for _, s := range again {
		if s.Reason.Code == "settling" {
			busy = true
			if quiet, err := time.ParseDuration(s.Reason.Vars["period"]); err == nil {
				limit = max(limit, quiet)
			}
		}
	}
	if !busy {
		return again
	}
	long, err := r.hist.LeftSince(context.WithoutCancel(ctx), j.Key(), time.Now().Add(-limit))
	if err != nil {
		r.log("%s: could not read how long files have been left for later: %v", j.Name, err)
	}
	return slices.DeleteFunc(again, func(s plan.Skip) bool {
		return s.Reason.Code == "settling" && !long[s.Path]
	})
}

// denied reports whether a step failed because the backend refused access to
// the file, or a folder could not be listed, which the scan only reports for a
// refusal. A refused SSH key reads "permission denied" too, but failure.Of
// sorts it under the sign-in, which says nothing about the file. A step names
// its kind of failure as well, since Windows words the denial in the system's
// language. A source file that was listed and is then reported missing on
// opening is one the system keeps from ArrowLoop, as Android does with what
// other apps keep on a card, since a file deleted in between is not listed by
// the next run.
func denied(r plan.Reason) bool {
	if r.Code == "unreadable" {
		return true
	}
	if r.Code != "stepFailed" {
		return false
	}
	if r.Vars["failure"] == failure.PermissionDenied {
		return true
	}
	f := failure.Of(r.Vars["error"])
	if f == nil {
		return false
	}
	return f.Code == failure.PermissionDenied ||
		f.Code == failure.NotFound && strings.HasPrefix(r.Vars["error"], "failed to open source object: ")
}
