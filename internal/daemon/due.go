package daemon

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/robfig/cron/v3"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// Due is the jobs whose schedule has come round since they last succeeded. On
// a phone the engine is not running at night, so Android wakes it and this
// works out which jobs are due from the cron expressions, leaving one
// definition of the schedule. A scheduled job that has never run is due.
//
// It and Retrying list the jobs by their Key.
func (r *Runner) Due(ctx context.Context, now time.Time) []string {
	var due []string
	for _, j := range r.config().Jobs {
		if r.owed(ctx, j, now) {
			due = append(due, j.Key())
		}
	}
	return due
}

// owed reports whether a job is due, which Due describes.
func (r *Runner) owed(ctx context.Context, j job.Job, now time.Time) bool {
	if !r.config().RunsOnItsOwn(j) || j.Schedule == "" {
		return false
	}
	parsed, err := job.ParseSchedule(j.Schedule)
	if err != nil {
		r.log("%s: unusable schedule %q: %v", j.Name, j.Schedule, err)
		return false
	}
	key := j.Key()
	last, _, err := r.lastSuccess(ctx, key)
	if err != nil {
		// A broken log must not stop every schedule: a run too many costs
		// a comparison, a run too few a night's backup.
		r.log("%s: cannot read when it last succeeded (%v), treating it as due", j.Name, err)
		return true
	}
	// A next tick after the last turn that has already passed is a tick
	// this job missed.
	if turn, ok := r.LastTurn(ctx, key); ok {
		if next := parsed.Next(turn); next.After(now) {
			return false
		}
	}
	// For a job that never worked, last is the zero time and every failure
	// counts.
	if r.backingOff(ctx, j, last, parsed, now) {
		return false
	}
	// A held job is looked at once per scheduled turn, to see whether what
	// held it has gone. It never succeeds while held, and without this a
	// phone would list both sides at every wake-up.
	if seen, held := r.Held(key); held && parsed.Next(seen).After(now) {
		return false
	}
	return true
}

// backingOff reports whether a job that is otherwise due should be left alone
// because it has just failed: it is still inside the wait after a failure, or
// out of attempts until its next scheduled time. A failed job stays owed until
// it works, and without this limit a phone would wake all night for a remote
// that is down. An unreadable history does not back off.
func (r *Runner) backingOff(ctx context.Context, j job.Job, since time.Time, parsed cron.Schedule, now time.Time) bool {
	if r.hist == nil {
		return false
	}
	fails, lastFail, err := r.hist.FailuresSince(ctx, j.Key(), since)
	if err != nil {
		r.log("%s: cannot read its failures (%v), trying it", j.Name, err)
		return false
	}
	if fails == 0 {
		return false
	}
	policy := r.config().Retry
	if fails > policy.AttemptCount() {
		// Out of tries: a nightly job that failed tonight tries again
		// tomorrow night.
		return parsed.Next(lastFail).After(now)
	}
	return lastFail.Add(policy.WaitFor(fails)).After(now)
}

// Retrying is the scheduled jobs whose last run failed, that have tries left
// and whose wait after the failure is over. A computer or a container that
// stays up has no wake-up asking Due and its clock fires only on each job's own
// turns, so the scheduler asks this every minute.
func (r *Runner) Retrying(ctx context.Context, now time.Time) []string {
	if r.hist == nil {
		return nil
	}
	cfg := r.config()
	policy := cfg.Retry
	running := r.Running()
	var due []string
	for _, j := range cfg.Jobs {
		key := j.Key()
		if !cfg.RunsOnItsOwn(j) || j.Schedule == "" || running[j.Name] {
			continue
		}
		// An unreadable log is no reason to run, and the scheduled turns
		// report it.
		last, _, err := r.lastSuccess(ctx, key)
		if err != nil {
			continue
		}
		fails, lastFail, err := r.hist.FailuresSince(ctx, key, last)
		if err != nil || fails == 0 || fails > policy.AttemptCount() {
			continue
		}
		if lastFail.Add(policy.WaitFor(fails)).After(now) {
			continue
		}
		if r.retryAtWakeUps && r.lastOutOfReach(ctx, key) {
			continue
		}
		due = append(due, key)
	}
	return due
}

// catchUp runs the jobs whose drive is back, once each, for the turn they lost
// while it was away; after that they keep to their schedule. A computer's
// clock only fires on each job's own turns, so the scheduler asks this every
// minute, which is how often a drive coming back is noticed.
func (r *Runner) catchUp(ctx context.Context) {
	for _, key := range r.returned() {
		if ctx.Err() != nil {
			return
		}
		r.log("%s: its drive is back, catching up the run it missed", r.nameOf(key))
		r.runAndReport(ctx, key)
	}
}

// returned is the jobs waiting for a drive that is there again. A job with a
// before command is left to its turn, since the command may be what attaches
// the drive.
func (r *Runner) returned() []string {
	cfg := r.config()
	running := r.Running()
	var back []string
	for _, j := range cfg.Jobs {
		if _, waits := r.waiting.Since(j.Key()); !waits {
			continue
		}
		if !cfg.RunsOnItsOwn(j) || j.Before != "" || running[j.Name] || r.away(j) != nil {
			continue
		}
		back = append(back, j.Key())
	}
	return back
}

// RunDue runs the due jobs one at a time and reports what happened. It blocks,
// because the wake-up calling it has to know when the phone may sleep again.
func (r *Runner) RunDue(ctx context.Context) Due { return r.runDue(ctx, false) }

// RunChanged is RunDue for a phone whose media just changed. The engine was
// not up to watch, so the jobs that watch a local folder run as well, as
// their watcher would have started them.
func (r *Runner) RunChanged(ctx context.Context) Due { return r.runDue(ctx, true) }

func (r *Runner) runDue(ctx context.Context, changed bool) Due {
	// A phone's engine has no clock ticking between wake-ups, so the look at
	// the schedules happens here.
	r.overdue(ctx, time.Now())
	r.backUpIfDue(time.Now())
	due := r.Due(ctx, time.Now())
	if changed {
		for _, key := range r.watching() {
			if !slices.Contains(due, key) {
				due = append(due, key)
			}
		}
	}
	if len(due) == 0 {
		r.log("nothing is due")
		return Due{Found: r.drainTold()}
	}
	names := make([]string, len(due))
	for i, key := range due {
		names[i] = r.nameOf(key)
	}
	r.log("due now: %s", strings.Join(names, ", "))
	var out Due
	// A job a run hands on to joins the round, so the wake-up lasts until the
	// chain is through.
	round := context.WithValue(ctx, wakeUp{}, true)
	// The servers a run of this wake-up found out of reach. Each further job
	// on one of them would only wait out the connect timeout again.
	away := map[string]bool{}
	for i := 0; i < len(due); i++ {
		if ctx.Err() != nil {
			break
		}
		key, name := due[i], names[i]
		var rec history.Run
		var err error
		if r.onServerAway(key, away) {
			err = ErrServerAway
			r.log("%s: %v", name, err)
		} else {
			rec, err = r.runAndReport(round, key)
			if next := r.nextAfter(key, rec, err); next != "" && !slices.Contains(due[i+1:], next) {
				due = append(due, next)
				names = append(names, r.nameOf(next))
			}
		}
		out.Ran++
		o := Outcome{Job: name, Run: rec, Err: err}
		out.Jobs = append(out.Jobs, o)
		if rec.Stopped {
			// Whoever stopped the run knows, and what it moved before did move.
			err = nil
		}
		switch {
		case errors.Is(err, ErrWithdrawn):
			// Removed or paused while it waited, so nothing ran.
		case errors.Is(err, ErrServerAway):
			out.Held++
			if since, gone := r.goneTooLong(ctx, key, time.Now()); gone {
				out.Gone = append(out.Gone, Gone{Job: name, Since: since})
			}
		case o.Skipped():
			out.Held++
		case err != nil && r.noNetwork(ctx, key):
			// The network went while the job ran, as on a phone switched to
			// flight mode for the night. Nobody has anything to fix, and the
			// job stays owed until a run works.
			out.Held++
		case err != nil && outOfReach(err):
			// The phone has a network, but not one the server can be reached
			// from, as with a NAS at home and a phone on mobile data. The job
			// stays owed and its retries go on, and a server that stays away
			// gets the note about a job that keeps failing.
			out.Held++
			if server := r.unreachedServer(key, err); server != "" {
				away[server] = true
			}
			if since, gone := r.goneTooLong(ctx, key, time.Now()); gone {
				out.Gone = append(out.Gone, Gone{Job: name, Since: since})
			}
		case err != nil:
			out.Failed++
			if out.Reason == "" {
				out.Reason = fmt.Sprintf("%s: %v", name, err)
			}
		default:
			if rec.Offline {
				out.Held++
			}
			out.Copied += rec.Copied
			out.Moved += rec.Moved
			if rec.NoTrash {
				out.Deleted += rec.Trashed
			} else {
				out.Trashed += rec.Trashed
			}
			out.Conflicts += rec.Conflicts
		}
	}
	out.Found = r.drainTold()
	return out
}

// watching is the jobs that watch a local folder which is there.
func (r *Runner) watching() []string {
	cfg := r.config()
	var keys []string
	for _, j := range cfg.Jobs {
		if !cfg.RunsOnItsOwn(j) || !j.Watch {
			continue
		}
		for _, s := range localSides(j) {
			if s.root != "" {
				keys = append(keys, j.Key())
				break
			}
		}
	}
	return keys
}

// goneTooLong reports whether a job whose server is out of reach has missed
// its turn by more than it may be overdue, and when it last succeeded. Such a
// server is probably gone, so it answers yes once per last good run rather
// than at every wake-up.
func (r *Runner) goneTooLong(ctx context.Context, key string, now time.Time) (time.Time, bool) {
	cfg := r.config()
	after := cfg.Anomalies.OverdueAfter()
	j, ok := cfg.Find(key)
	if after == 0 || !ok {
		return time.Time{}, false
	}
	parsed, err := job.ParseSchedule(j.Schedule)
	if err != nil {
		return time.Time{}, false
	}
	last, ok, err := r.lastSuccess(ctx, key)
	if err != nil || !ok || now.Sub(parsed.Next(last)) <= after {
		return time.Time{}, false
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.toldGone[key].Equal(last) {
		return time.Time{}, false
	}
	if r.toldGone == nil {
		r.toldGone = map[string]time.Time{}
	}
	r.toldGone[key] = last
	return last, true
}

// noNetwork reports whether the run conditions would now hold a job for want of
// a network.
func (r *Runner) noNetwork(ctx context.Context, key string) bool {
	cond := r.condition()
	j, ok := r.config().Find(key)
	return cond != nil && ok && errors.Is(cond(ctx, j), job.ErrNoNetwork)
}

// outOfReach reports whether a run failed for want of a way to its server,
// the failure a notification words as a server that could not be reached.
func outOfReach(err error) bool {
	f := failure.OfError(err)
	if errors.Is(err, ErrVPNDown) {
		// A tunnel that gets no handshake is mostly a network without
		// internet. A provider refusing the login is something to fix.
		return f == nil || f.Code != failure.SignInFailed
	}
	return f != nil && f.Code == failure.Unreachable
}

// Due is what a wake-up can tell somebody once it is over. Held counts jobs
// waiting for a drive, the charger, a network, a server out of reach or their
// own previous run, which are not failures.
type Due struct {
	Ran     int `json:"ran"`
	Failed  int `json:"failed"`
	Held    int `json:"held"`
	Copied  int `json:"copied"`
	Moved   int `json:"moved"`
	Trashed int `json:"trashed"`
	// Deleted is what jobs without a trash removed for good, which Trashed
	// leaves out.
	Deleted   int `json:"deleted"`
	Conflicts int `json:"conflicts"`
	// Gone names the held jobs whose server has been out of reach for longer
	// than they may be overdue, each once, for a notification that says so.
	Gone []Gone `json:"gone,omitempty"`
	// Reason is the first failure's message, which a notification shows.
	Reason string `json:"reason,omitempty"`
	// Found is what the wake-up found that somebody should hear of: a job a
	// brake holds, or a note where notes are reported.
	Found []Found `json:"found,omitempty"`
	// Jobs is what each job came to, in the order they ran.
	Jobs []Outcome `json:"-"`
}

// Gone is a job whose server a wake-up found gone, and when it last succeeded.
type Gone struct {
	Job   string    `json:"job"`
	Since time.Time `json:"since"`
}

// Outcome is what one job of a wake-up came to. Err is the reason a run
// failed or never started.
type Outcome struct {
	Job string
	Run history.Run
	Err error
}

// Skipped reports whether the job did not run for a reason that is not a
// failure: its drive is away, something holds it, it is already running, its
// server was out of reach for another job of the wake-up, or it was paused or
// removed while it waited.
func (o Outcome) Skipped() bool {
	for _, reason := range []error{ErrHeldBack, ErrVolumeMissing, ErrAlreadyRunning, ErrHeld, ErrWithdrawn, ErrServerAway} {
		if errors.Is(o.Err, reason) {
			return true
		}
	}
	return false
}

// Changed says whether anything moved, and so whether a notification is worth
// posting.
func (d Due) Changed() bool {
	return d.Copied+d.Moved+d.Trashed+d.Deleted+d.Conflicts > 0
}

// lastSuccess is the history lookup; a runner without a history has never
// succeeded.
// LastTurn is when the job's last scheduled turn ended: its last success, or a
// later run somebody stopped, which took its turn though its work is still
// owed at the next one. An unreadable history counts as no turn.
func (r *Runner) LastTurn(ctx context.Context, key string) (time.Time, bool) {
	if r.hist == nil {
		return time.Time{}, false
	}
	turn, ok, err := r.hist.LastSuccess(ctx, key)
	if err != nil {
		turn, ok = time.Time{}, false
	}
	if stopped, was, err := r.hist.LastStopped(ctx, key); err == nil && was && stopped.After(turn) {
		return stopped, true
	}
	return turn, ok
}

func (r *Runner) lastSuccess(ctx context.Context, key string) (time.Time, bool, error) {
	if r.hist == nil {
		return time.Time{}, false, nil
	}
	return r.hist.LastSuccess(ctx, key)
}

// ErrServerAway holds a job of a wake-up whose server another job of the same
// wake-up found out of reach.
var ErrServerAway = errors.New("waiting for its server, which was out of reach earlier in this wake-up")

// onServerAway reports whether a side of the job lies on one of the servers
// in away.
func (r *Runner) onServerAway(key string, away map[string]bool) bool {
	j, ok := r.config().Find(key)
	if !ok {
		return false
	}
	for _, side := range []string{j.Left, j.Right} {
		if server := job.Server(side); server != "" && away[server] {
			return true
		}
	}
	return false
}

// unreachedServer is the server a run that failed with err found out of reach:
// the one on the side the failure names, or else the job's only server. It is
// "" when that cannot be told, and no other job is held for it. A job's own VPN
// that did not come up says nothing about jobs that reach the server without it.
func (r *Runner) unreachedServer(key string, err error) string {
	j, ok := r.config().Find(key)
	f := failure.OfError(err)
	if !ok || f == nil || f.Code != failure.Unreachable {
		return ""
	}
	left, right := job.Server(j.Left), job.Server(j.Right)
	switch f.Params["side"] {
	case "left":
		return left
	case "right":
		return right
	}
	switch {
	case left == "":
		return right
	case right == "":
		return left
	}
	return ""
}

// lastOutOfReach reports whether the job's newest run failed for want of a way
// to its server.
func (r *Runner) lastOutOfReach(ctx context.Context, key string) bool {
	runs, err := r.hist.Recent(ctx, key, history.ShowAll, 1)
	if err != nil || len(runs) == 0 {
		return false
	}
	f := failure.Of(runs[0].Err)
	return f != nil && (f.Code == failure.Unreachable || f.Code == failure.VPNDown)
}

// RetryOutOfReachAtWakeUps leaves a run that found its server out of reach to
// the next wake-up instead of the minute check, for a phone, whose wake-up
// would otherwise stay awake for the tries. Call it before Serve.
func (r *Runner) RetryOutOfReachAtWakeUps() { r.retryAtWakeUps = true }
