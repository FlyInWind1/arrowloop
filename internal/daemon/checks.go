package daemon

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/rclone/rclone/fs/accounting"

	"github.com/junkerderprovinz/parleyport/kit/notify"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/pathid"
	"github.com/junkerderprovinz/arrowloop/internal/verify"
)

const (
	// checkEvery is how long after the start of its last check a job is due
	// for the next one.
	checkEvery = 30 * 24 * time.Hour
	// checkFirst is how long a job that was never checked waits, so that an
	// update does not start reading every disk at once.
	checkFirst = 24 * time.Hour
	// checkRetry is how long a check leaves a side alone that it could not
	// reach or read.
	checkRetry = time.Hour
	// checkSave is how often a check writes down how far it is.
	checkSave = 10 * time.Second
	// checkGrace is how long whoever stops a check waits for it to end.
	checkGrace = 10 * time.Second
)

// checking is the check in progress. There is one at a time, and never one
// beside a run.
type checking struct {
	key   string
	stop  context.CancelFunc
	ended chan struct{}
	// done and total are guarded by the runner's mu.
	done, total int
}

// Check is what is known about the checks of one job's files.
type Check struct {
	Last  *LastCheck  `json:"last,omitempty"`
	Going *GoingCheck `json:"going,omitempty"`
}

// LastCheck is a finished check. Compared counts the files whose content was
// compared, and Unread those that went by size and time.
type LastCheck struct {
	Began    time.Time `json:"began"`
	Finished time.Time `json:"finished"`
	Compared int       `json:"compared"`
	Unread   int       `json:"unread"`
	Found    int       `json:"found"`
}

// GoingCheck is a check that has begun. Running is false while it waits to go
// on, as for the end of a run.
type GoingCheck struct {
	Began   time.Time `json:"began"`
	Running bool      `json:"running"`
	Done    int       `json:"done"`
	Total   int       `json:"total"`
}

// CheckRun is what became of one call to RunCheck, for a phone to tell its
// user. Job is empty when nothing was due.
type CheckRun struct {
	Job   string `json:"job,omitempty"`
	JobID string `json:"jobId,omitempty"`
	// Finished is false for a check that was stopped and goes on later.
	Finished bool `json:"finished"`
	Found    int  `json:"found"`
	// Tell says the findings are news, and Files names the first of them.
	Tell  bool     `json:"tell"`
	Files []string `json:"files,omitempty"`
}

// CheckDue names the job whose files are due for a check by its Key, or none.
// A check that has begun goes first, then the one due the longest. Like Due it
// is asked by a phone's wake-up, and by the scheduler everywhere else.
func (r *Runner) CheckDue(ctx context.Context, now time.Time) string {
	cfg := r.config()
	if r.hist == nil || !cfg.AutoCheck.On() || !r.idle() {
		return ""
	}
	known, err := r.hist.AllChecked(ctx)
	if err != nil {
		return ""
	}
	var next string
	var since time.Time
	for _, j := range cfg.Jobs {
		key := j.Key()
		if !cfg.RunsOnItsOwn(j) || j.Left == "" || j.Right == "" || j.Refused() != nil {
			continue
		}
		c, ok := known[key]
		if !ok {
			r.awaitCheck(ctx, j, now)
			continue
		}
		due := dueForCheck(c)
		// A clock that was set back leaves a check in the future.
		if due.After(now) && !due.After(now.Add(checkEvery)) || next != "" && !due.Before(since) {
			continue
		}
		if r.mayCheck(ctx, j, now) {
			next, since = key, due
		}
	}
	return next
}

func dueForCheck(c history.Checked) time.Time {
	switch {
	case c.Going != nil:
		return time.Time{}
	case c.Last != nil:
		return c.Last.Began.Add(checkEvery)
	}
	return c.Seen.Add(checkFirst)
}

// awaitCheck notes a job once it has a record to check against.
func (r *Runner) awaitCheck(ctx context.Context, j job.Job, now time.Time) {
	if _, err := os.Stat(j.State); err != nil {
		return
	}
	if _, ran, err := r.hist.LastSuccess(ctx, j.Key()); err != nil || !ran {
		return
	}
	if err := r.hist.AwaitCheck(ctx, j.Key(), checkedSides(j), now); err != nil {
		r.log("%s: %v", j.Name, err)
	}
}

// checkedSides stands for what a check of the job compares. It is a sum, since
// a side can hold a password.
func checkedSides(j job.Job) string {
	sum := sha256.Sum256([]byte(j.Left + "\n" + j.Right + "\n" + j.State))
	return hex.EncodeToString(sum[:])
}

// mayCheck asks what an automatic run is asked: that nothing holds the job,
// its drives are there and the machine is in a condition to run it.
func (r *Runner) mayCheck(ctx context.Context, j job.Job, now time.Time) bool {
	key := j.Key()
	r.mu.Lock()
	wait := r.checkRetry[key]
	r.mu.Unlock()
	if now.Before(wait) {
		return false
	}
	if _, err := os.Stat(j.State); err != nil {
		return false
	}
	if _, held := r.Held(key); held || r.away(j) != nil {
		return false
	}
	cond := r.condition()
	return cond == nil || cond(ctx, j) == nil
}

func (r *Runner) idle() bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return len(r.inflight) == 0 && r.checking == nil
}

// RunCheck compares the content of every file of the job CheckDue names, for
// as long as ctx lives and no run wants to start. What it did not get to it
// goes on with at the next call.
func (r *Runner) RunCheck(ctx context.Context, now time.Time) CheckRun {
	key := r.CheckDue(ctx, now)
	if key == "" {
		return CheckRun{}
	}
	ctx, stop := context.WithCancel(accounting.WithStatsGroup(ctx, "check/"+key))
	defer stop()
	c := &checking{key: key, stop: stop, ended: make(chan struct{})}
	r.mu.Lock()
	if len(r.inflight) > 0 || r.checking != nil {
		r.mu.Unlock()
		return CheckRun{}
	}
	r.checking = c
	// Read once the check can be stopped, so that a reload either is in here
	// or stops it.
	j, ok := r.cfg.Find(key)
	r.mu.Unlock()

	var out CheckRun
	if ok {
		r.publish(Event{Phase: "check"})
		out = r.check(ctx, j, c, now)
	}
	r.mu.Lock()
	r.checking = nil
	r.mu.Unlock()
	close(c.ended)
	r.publish(Event{Phase: "check"})
	if out.Tell {
		r.tellFound(ctx, out)
	}
	return out
}

func (r *Runner) check(ctx context.Context, j job.Job, c *checking, now time.Time) CheckRun {
	key := j.Key()
	out := CheckRun{Job: j.Name, JobID: j.ID}
	known, _, err := r.hist.Checked(ctx, key)
	if err != nil {
		r.pauseCheck(j, now, err)
		return out
	}
	state := history.Check{Began: now}
	if known.Going != nil {
		state = *known.Going
	} else {
		r.log("%s: checking the content of its files", j.Name)
	}

	// A stopped check is written down too.
	later := context.WithoutCancel(ctx)
	keep := func(at verify.Progress) {
		state = checkAt(state.Began, at)
		if err := r.hist.SaveCheck(later, key, state); err != nil {
			r.log("%s: %v", j.Name, err)
		}
	}
	saved := time.Now()
	from := progressOf(state)
	at, err := r.checkContent(ctx, j, from, func(at verify.Progress) {
		r.mu.Lock()
		c.done, c.total = at.Done, at.Total
		r.mu.Unlock()
		if time.Since(saved) < checkSave {
			return
		}
		keep(at)
		saved = time.Now()
		if !r.mayCheck(ctx, j, time.Now()) {
			c.stop()
		}
	})
	if err != nil {
		if at.After != from.After || at.Tries != from.Tries {
			keep(at)
		}
		if ctx.Err() == nil {
			r.pauseCheck(j, now, err)
		}
		return out
	}

	state = checkAt(state.Began, at)
	state.Finished = time.Now()
	if err := r.hist.SaveCheck(later, key, state); err != nil {
		r.pauseCheck(j, now, err)
		return out
	}
	r.log("%s: compared the content of %d files, %d more by size and time only, and found %d", j.Name, at.Compared, at.Unread, at.Found)
	out.Finished, out.Found = true, at.Found
	for _, f := range at.Findings[:min(len(at.Findings), 5)] {
		out.Files = append(out.Files, f.Path)
	}
	out.Tell = at.Found > 0 && (known.Last == nil || known.Last.Found != at.Found || !sameFiles(findingsOf(*known.Last), at.Findings))
	return out
}

func (r *Runner) checkContent(ctx context.Context, j job.Job, from verify.Progress, saw func(verify.Progress)) (verify.Progress, error) {
	left, right, err := resolve(j)
	if err != nil {
		return from, err
	}
	if err := r.readable(left, right); err != nil {
		return from, err
	}
	ctx, done, err := r.ThroughVPN(ctx, j)
	if err != nil {
		return from, err
	}
	defer done()
	return verify.CheckContent(ctx, j, from, saw)
}

// pauseCheck leaves a job's check alone for a while after an error.
func (r *Runner) pauseCheck(j job.Job, now time.Time, err error) {
	r.mu.Lock()
	r.checkRetry[j.Key()] = now.Add(checkRetry)
	r.mu.Unlock()
	r.log("%s: the check of its files pauses and goes on later: %v", j.Name, err)
}

// tellFound sends the one message a check is worth that found something. It
// is as serious as a failed run.
func (r *Runner) tellFound(ctx context.Context, run CheckRun) {
	var b strings.Builder
	if run.Found == 1 {
		b.WriteString("1 file differs between the sides or cannot be read")
	} else {
		fmt.Fprintf(&b, "%d files differ between the sides or cannot be read", run.Found)
	}
	for _, path := range run.Files {
		b.WriteString("\n  " + path)
	}
	if more := run.Found - len(run.Files); more > 0 {
		fmt.Fprintf(&b, "\n  and %d more", more)
	}
	r.tell(ctx, run.Job, notify.Event{
		Kind:     "check.found",
		Severity: notify.SeverityFailure,
		Title:    fmt.Sprintf("ArrowLoop: the check of %s found problems", run.Job),
		Body:     b.String(),
		Key:      run.Job,
	})
}

func sameFiles(a, b []verify.Finding) bool {
	return slices.EqualFunc(a, b, func(a, b verify.Finding) bool { return a.Path == b.Path })
}

func checkAt(began time.Time, at verify.Progress) history.Check {
	c := history.Check{
		Began: began, After: at.After, Tries: at.Tries, Done: at.Done, Total: at.Total,
		Compared: at.Compared, Unread: at.Unread, Found: at.Found,
	}
	if len(at.Findings) > 0 {
		// Strings and booleans always marshal.
		c.Findings, _ = json.Marshal(at.Findings)
	}
	return c
}

func progressOf(c history.Check) verify.Progress {
	return verify.Progress{
		After: c.After, Tries: c.Tries, Done: c.Done, Total: c.Total,
		Compared: c.Compared, Unread: c.Unread, Found: c.Found, Findings: findingsOf(c),
	}
}

func findingsOf(c history.Check) []verify.Finding {
	var out []verify.Finding
	_ = json.Unmarshal(c.Findings, &out)
	return out
}

// Checks is what is known about the checks of every job, by its Key.
func (r *Runner) Checks(ctx context.Context) map[string]Check {
	if r.hist == nil {
		return nil
	}
	known, err := r.hist.AllChecked(ctx)
	if err != nil {
		r.log("%v", err)
		return nil
	}
	out := make(map[string]Check, len(known))
	for key, c := range known {
		out[key] = r.checkOf(key, c)
	}
	return out
}

func (r *Runner) checkOf(key string, c history.Checked) Check {
	var out Check
	if l := c.Last; l != nil {
		out.Last = &LastCheck{Began: l.Began, Finished: l.Finished, Compared: l.Compared, Unread: l.Unread, Found: l.Found}
	}
	if g := c.Going; g != nil {
		out.Going = &GoingCheck{Began: g.Began, Done: g.Done, Total: g.Total}
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if now := r.checking; now != nil && now.key == key {
		if out.Going == nil {
			out.Going = &GoingCheck{Began: time.Now()}
		}
		out.Going.Running = true
		if now.total > 0 {
			out.Going.Done, out.Going.Total = now.done, now.total
		}
	}
	return out
}

// CheckFound is Checks for one job, with what its last check found.
func (r *Runner) CheckFound(ctx context.Context, key string) (Check, []verify.Finding, error) {
	if r.hist == nil {
		return Check{}, nil, nil
	}
	c, _, err := r.hist.Checked(ctx, key)
	if err != nil {
		return Check{}, nil, err
	}
	var found []verify.Finding
	if c.Last != nil {
		found = findingsOf(*c.Last)
	}
	return r.checkOf(key, c), found, nil
}

// StopCheck stops the check in progress, if any, and waits for it to end.
func (r *Runner) StopCheck() {
	r.mu.Lock()
	c := r.checking
	r.mu.Unlock()
	if c == nil {
		return
	}
	c.stop()
	select {
	case <-c.ended:
	case <-time.After(checkGrace):
	}
}

// ForgetChecks drops what the checks of some jobs found, for jobs whose record
// starts over or is replaced.
func (r *Runner) ForgetChecks(ctx context.Context, keys ...string) {
	if r.hist == nil {
		return
	}
	r.StopCheck()
	if err := r.hist.ForgetChecks(ctx, keys...); err != nil {
		r.log("%v", err)
	}
}

// settleFound drops the findings about files a run has just copied anew or
// removed.
func (r *Runner) settleFound(ctx context.Context, key string, entries []apply.Entry) {
	done := map[string]bool{}
	for _, e := range entries {
		if e.Kind == "copy" || e.Kind == "trash" {
			done[pathid.Key(e.Path, true)] = true
		}
	}
	if len(done) == 0 {
		return
	}
	// The check this run stopped may still be writing down how far it is.
	r.StopCheck()
	known, _, err := r.hist.Checked(ctx, key)
	if err != nil {
		r.log("%v", err)
		return
	}
	for _, c := range []*history.Check{known.Last, known.Going} {
		if c == nil || c.Found == 0 {
			continue
		}
		found := findingsOf(*c)
		left := slices.DeleteFunc(slices.Clone(found), func(f verify.Finding) bool { return done[pathid.Key(f.Path, true)] })
		if len(left) == len(found) {
			continue
		}
		c.Found -= len(found) - len(left)
		c.Findings, _ = json.Marshal(left)
		if err := r.hist.ReplaceFindings(ctx, key, *c); err != nil {
			r.log("%v", err)
		}
	}
}
