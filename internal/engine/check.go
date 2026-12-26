package engine

import (
	"context"
	"slices"
	"strconv"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// KindCheck is the kind of the line a run writes about the check after it,
// which names no file. Its Code is afterCheckSame, afterCheckCarried,
// afterCheckWaiting, afterCheckDiffer or afterCheckFailed.
const KindCheck = "check"

// Found is what the check after a run found: whether it could compare the
// sides at all, and the paths that still differ.
type Found struct {
	Compared bool
	Differ   []string
}

// CheckAfter lists both sides again once a run is done and plans as a run
// would. A file saved while the run copied is still to do, since the run
// planned from its first listing; that work is carried in one more pass, and
// what still differs after it is left for later by name, apart from a file
// being written, which keeps its own line and count. A check that cannot plan,
// such as one a safety brake refuses, changes nothing and says why.
func CheckAfter(ctx context.Context, ends apply.Ends, db *state.DB, opt Options, watcher apply.Progress, done apply.Result) (apply.Result, Found, error) {
	logger, _ := watcher.(apply.Logger)
	say := func(e apply.Entry) {
		done.Entries = append(done.Entries, e)
		if logger != nil {
			logger.Logged(e)
		}
	}
	line := func(code string, pairs ...string) {
		r := plan.Because(code, pairs...)
		say(apply.Entry{Kind: KindCheck, Note: r.String(), Code: r.Code, Vars: r.Vars})
	}

	p, compare, err := Prepare(ctx, ends, db, opt)
	if err != nil {
		if ctx.Err() != nil {
			return done, Found{}, ctx.Err()
		}
		line("afterCheckFailed", "error", err.Error())
		return done, Found{}, nil
	}
	// A file written to while the run copied it has its line and has been
	// counted for this run. Copying it again at once would count it twice.
	writing := inFlux(done)
	todo := pending(p)
	p.Actions = slices.DeleteFunc(p.Actions, func(a plan.Action) bool { return writing[a.Path] })
	ran := 0
	if len(pending(p)) > 0 {
		// The plan's own skips were the first pass's too, and it named them.
		p.Skipped = nil
		again, err := ExecuteWatched(ctx, ends, db, p, compare, watcher)
		done = merged(done, again, carried(again, p))
		if err != nil {
			return done, Found{}, err
		}
		ran = len(pending(p))
		if p, _, err = Prepare(ctx, ends, db, opt); err != nil {
			if ctx.Err() != nil {
				return done, Found{}, ctx.Err()
			}
			line("afterCheckFailed", "error", err.Error())
			return done, Found{}, nil
		}
		todo = pending(p)
	}
	differ := append(todo, settling(p)...)
	if len(differ) == 0 {
		switch {
		case len(p.Waiting) > 0:
			line("afterCheckWaiting", "count", strconv.Itoa(len(p.Waiting)))
		case ran > 0:
			line("afterCheckCarried", "count", strconv.Itoa(ran))
		default:
			line("afterCheckSame")
		}
		return done, Found{Compared: true}, nil
	}

	// A file being written is named by its own line.
	left := writing
	for _, s := range done.Skipped {
		left[s.Path] = true
	}
	for _, path := range differ {
		if left[path] {
			continue
		}
		left[path] = true
		r := plan.Because("stillDiffers")
		done.Skipped = append(done.Skipped, plan.Skip{Path: path, Reason: r})
		say(apply.Entry{Kind: "skip", Path: path, Note: r.String(), Code: r.Code, Vars: r.Vars})
	}
	line("afterCheckDiffer", "count", strconv.Itoa(len(differ)))
	return done, Found{Compared: true, Differ: differ}, nil
}

// inFlux names the files a run found being written while it copied them.
func inFlux(res apply.Result) map[string]bool {
	out := map[string]bool{}
	for _, e := range res.Entries {
		if e.Kind == apply.KindChanging || e.Code == "inFlux" {
			out[e.Path] = true
		}
	}
	return out
}

// pending names the paths a plan would change on either side. A row to write
// or drop is not a difference between the sides.
func pending(p *plan.Plan) []string {
	var out []string
	for _, a := range p.Actions {
		if a.Kind == plan.Delete && a.LeftNow == nil && a.RightNow == nil {
			continue
		}
		out = append(out, a.Path)
	}
	for _, d := range p.Dirs {
		if d.Kind != plan.RecordDir && d.DstPath != "" {
			out = append(out, d.Path)
		}
	}
	return out
}

// settling names the files a plan waits on because they are still being
// written, which differ between the sides as much as any other.
func settling(p *plan.Plan) []string {
	var out []string
	for _, s := range p.Skipped {
		if s.Reason.Code == "settling" {
			out = append(out, s.Path)
		}
	}
	return out
}

// carried is the paths a pass did its work on, and did not leave for later.
func carried(res apply.Result, p *plan.Plan) map[string]bool {
	out := map[string]bool{}
	for _, path := range pending(p) {
		out[path] = true
	}
	for _, s := range res.Skipped {
		delete(out, s.Path)
	}
	return out
}

// merged adds a second pass to the first. A file the first pass left for later
// and the second carried is no longer left.
func merged(first, again apply.Result, carried map[string]bool) apply.Result {
	first.Copied += again.Copied
	first.Moved += again.Moved
	first.Trashed += again.Trashed
	first.Conflicts += again.Conflicts
	first.Undecided += again.Undecided
	first.DirsMade += again.DirsMade
	first.DirsRemoved += again.DirsRemoved
	var left []plan.Skip
	for _, s := range first.Skipped {
		if !carried[s.Path] {
			left = append(left, s)
		}
	}
	first.Skipped = append(left, again.Skipped...)
	first.Entries = append(first.Entries, again.Entries...)
	return first
}
