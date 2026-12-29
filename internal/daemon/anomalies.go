package daemon

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/notify"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// ErrHeld is returned when a safety brake refused a run. The job stays held
// until somebody lets the change run or takes it back, or until a later run
// finds the cause gone. It is not a failure.
var ErrHeld = errors.New("held by a safety brake until somebody decides")

// brakes are the findings that hold a job.
var brakes = []anomaly.Kind{anomaly.Delete, anomaly.Change, anomaly.Empty}

// answer is how a run closes the findings whose brakes its plan got past.
type answer struct {
	outcome string
	kinds   []anomaly.Kind
}

// passed is the answer of an ordinary run: whatever held the job went away by
// itself.
var passed = answer{outcome: anomaly.Resolved, kinds: brakes}

// refusal turns a brake's refusal into the finding it makes.
func refusal(j job.Job, err error) (anomaly.Finding, bool) {
	var brake *plan.BrakeError
	if errors.As(err, &brake) {
		return anomaly.Finding{
			JobID: j.Key(), Job: j.Name, Kind: anomaly.Kind(brake.Kind),
			Count: brake.Count, Known: brake.Known, Limit: brake.Percent,
			OnLeft: brake.OnLeft, OnRight: brake.OnRight,
			Paths: brake.Paths, Mark: brake.Mark, Detail: brake.Error(),
		}, true
	}
	var empty *plan.EmptySideError
	if errors.As(err, &empty) {
		return anomaly.Finding{
			JobID: j.Key(), Job: j.Name, Kind: anomaly.Empty, Side: empty.Side.String(),
			Known: max(empty.Known, empty.Held), Mark: empty.Mark(), Detail: empty.Error(),
		}, true
	}
	return anomaly.Finding{}, false
}

// noted publishes a change to the findings and sends the message a new one is
// worth. A finding confirmed as it was is not published: the page asks for the
// findings on every such event, and asking confirms the overdue ones again.
func (r *Runner) noted(ctx context.Context, f anomaly.Finding, change anomaly.Raised) {
	switch change {
	case anomaly.Unchanged:
		return
	case anomaly.Updated:
		r.publish(Event{Job: f.Job, JobID: f.JobID, Phase: "anomaly"})
		return
	}
	r.log("%s: %s", f.Job, f.Detail)
	cfg := r.config()
	// Damaged files are what the check exists for, so they are told of even
	// with the notes off.
	tells := cfg.Anomalies.Tells(f.Held) || f.Kind == anomaly.Damaged
	ev := Event{Job: f.Job, JobID: f.JobID, Phase: "anomaly"}
	if tells {
		ev.Told = f.ID
		found := Found{Job: f.Job, JobID: f.JobID, Kind: string(f.Kind), Held: f.Held}
		r.mu.Lock()
		r.told = append(slices.DeleteFunc(r.told, func(o Found) bool { return o == found }), found)
		r.mu.Unlock()
	}
	r.publish(ev)
	if !tells {
		return
	}
	// A note goes out as a warning, which a channel set to failures carries,
	// since somebody who switched notes on wants to hear of them.
	e := notify.Event{Kind: "job.note", Severity: notify.SeverityWarning, Title: fmt.Sprintf("ArrowLoop: a note about %s", f.Job), Body: f.Detail, Key: f.Job}
	if f.Held {
		e.Kind, e.Severity, e.Title = "job.held", notify.SeverityFailure, fmt.Sprintf("ArrowLoop: %s is held", f.Job)
		if f.Kind.Severity() == "critical" {
			e.Severity = notify.SeverityCritical
		}
	}
	if f.Kind == anomaly.Damaged {
		e.Kind, e.Severity, e.Title = "check.found", notify.SeverityFailure, fmt.Sprintf("ArrowLoop: the check of %s found problems", f.Job)
		first := f.Paths[:min(len(f.Paths), 5)]
		e.Body += "\n  " + strings.Join(first, "\n  ")
		if more := f.Count - len(first); more > 0 {
			e.Body += fmt.Sprintf("\n  and %d more", more)
		}
	}
	r.tell(ctx, f.Job, e)
}

// Found is a new finding somebody should hear of.
type Found struct {
	Job   string `json:"job"`
	JobID string `json:"jobId,omitempty"`
	Kind  string `json:"kind"`
	Held  bool   `json:"held"`
}

// drainTold hands over the findings made since the last call that are still
// open. One answered in the meantime needs no telling.
func (r *Runner) drainTold() []Found {
	r.mu.Lock()
	told := r.told
	r.told = nil
	r.mu.Unlock()
	return slices.DeleteFunc(told, func(f Found) bool {
		return !r.anomalies.Has(f.JobID, anomaly.Kind(f.Kind))
	})
}

// settle closes a job's findings of the given kinds and says so.
func (r *Runner) settle(key, outcome string, kinds ...anomaly.Kind) {
	if r.anomalies.Settle(key, outcome, kinds...) {
		r.publish(Event{Job: r.nameOf(key), JobID: key, Phase: "anomaly"})
	}
}

// review makes or clears the notes about a job that keeps failing and about a
// run far outside its usual range, once a run has been recorded. A stopped run
// and one the network left did part of their work, which says nothing either
// way.
func (r *Runner) review(ctx context.Context, rec history.Run) {
	if rec.Stopped || rec.Offline {
		return
	}
	key := rec.Key()
	if !rec.Failed() {
		r.settle(key, anomaly.Resolved, anomaly.Failing, anomaly.Overdue)
		// An answered run did what somebody just allowed, however far that is
		// from the usual.
		if !rec.Answered {
			r.judge(ctx, rec)
		}
		return
	}
	after := r.config().Anomalies.FailingCount()
	if after == 0 || r.hist == nil {
		return
	}
	last, _, err := r.lastSuccess(ctx, key)
	if err != nil {
		return
	}
	fails, _, err := r.hist.FailuresSince(ctx, key, last)
	if err != nil || fails < after {
		return
	}
	stored, change := r.anomalies.Raise(anomaly.Finding{
		JobID: key, Job: rec.Job, Kind: anomaly.Failing, Count: fails,
		Detail: fmt.Sprintf("the last %d runs failed: %s", fails, rec.Err),
	})
	r.noted(ctx, stored, change)
}

// judge holds a successful run against what the job's earlier successful runs
// taught, and makes the note when it stands out or clears it when it does not.
// A job still learning is not judged.
func (r *Runner) judge(ctx context.Context, rec history.Run) {
	if !r.config().Anomalies.ReportsUnusual() || r.hist == nil {
		return
	}
	learned, err := r.learn(ctx, rec.Key(), rec.Started)
	if err != nil || !learned.Learned() {
		return
	}
	odd := learned.Unusual(sample(rec))
	if len(odd) == 0 {
		r.settle(rec.Key(), anomaly.Resolved, anomaly.Unusual)
		return
	}
	said := make([]string, len(odd))
	for i, m := range odd {
		said[i] = m.Say()
	}
	stored, change := r.anomalies.Raise(anomaly.Finding{
		JobID: rec.Key(), Job: rec.Job, Kind: anomaly.Unusual, Figures: odd,
		Detail: "an unusual run: " + strings.Join(said, ", "),
	})
	r.noted(ctx, stored, change)
}

// learn learns a job's habits from its latest successful runs that nobody
// answered, leaving out the run started at skip, which is the one being judged.
func (r *Runner) learn(ctx context.Context, key string, skip time.Time) (anomaly.Learning, error) {
	runs, err := r.hist.Recent(ctx, key, history.ShowUsual, anomaly.LearnFrom+1)
	if err != nil {
		return anomaly.Learning{}, err
	}
	samples := make([]anomaly.Sample, 0, len(runs))
	for _, run := range runs {
		if !run.Started.Equal(skip) {
			samples = append(samples, sample(run))
		}
	}
	return anomaly.Learn(samples), nil
}

func sample(run history.Run) anomaly.Sample {
	return anomaly.Sample{Deleted: run.Trashed, Copied: run.Copied, Took: run.Finished.Sub(run.Started)}
}

// JobLearning is how far the engine has learned one job's habits.
type JobLearning struct {
	Job   string `json:"job"`
	JobID string `json:"jobId,omitempty"`
	anomaly.Learning
}

// Learning lists every job with how many runs it has learned from and, once
// learned, its usual ranges.
func (r *Runner) Learning(ctx context.Context) []JobLearning {
	var out []JobLearning
	for _, j := range r.config().Jobs {
		var l anomaly.Learning
		if r.hist != nil {
			l, _ = r.learn(ctx, j.Key(), time.Time{})
		}
		out = append(out, JobLearning{Job: j.Name, JobID: j.Key(), Learning: l})
	}
	return out
}

// overdue makes the note about a scheduled job whose turn came and went. A
// job that is held or keeps failing already says why it does not run, and one
// that never ran has no turn to have missed.
func (r *Runner) overdue(ctx context.Context, now time.Time) {
	cfg := r.config()
	after := cfg.Anomalies.OverdueAfter()
	if after == 0 || r.hist == nil {
		return
	}
	running := r.Running()
	for _, j := range cfg.Jobs {
		key := j.Key()
		if !cfg.RunsOnItsOwn(j) || j.Schedule == "" {
			r.settle(key, anomaly.Resolved, anomaly.Overdue)
			continue
		}
		if running[j.Name] || r.anomalies.Has(key, anomaly.Failing) {
			continue
		}
		if _, held := r.anomalies.Holding(key); held {
			continue
		}
		parsed, err := job.ParseSchedule(j.Schedule)
		if err != nil {
			continue
		}
		last, ok, err := r.lastSuccess(ctx, key)
		if err != nil || !ok {
			continue
		}
		missed := now.Sub(parsed.Next(last))
		if missed <= after {
			continue
		}
		stored, change := r.anomalies.Raise(anomaly.Finding{
			JobID: key, Job: j.Name, Kind: anomaly.Overdue, Count: int(now.Sub(last).Hours() / 24),
			Detail: fmt.Sprintf("has not run since %s, though its schedule is %s", last.Format("2006-01-02 15:04"), j.Schedule),
		})
		r.noted(ctx, stored, change)
	}
}

// Findings lists what is open and what was closed lately, after a look at the
// schedules. A phone's engine has no clock ticking between wake-ups, so the
// look happens when somebody asks.
func (r *Runner) Findings(ctx context.Context) (open, closed []anomaly.Finding) {
	r.overdue(ctx, time.Now())
	cfg := r.config()
	open, closed = r.anomalies.List(func(key string) bool {
		_, ok := cfg.Find(key)
		return ok
	})
	if cfg.Anomalies.Off {
		// What still holds a job or a deletion has to stay answerable, and
		// damaged files are told of anyway; the notes made before the switch
		// wait unseen until it is on again.
		return slices.DeleteFunc(open, func(f anomaly.Finding) bool {
			return !f.Held && f.Kind != anomaly.Waiting && f.Kind != anomaly.Damaged
		}), nil
	}
	return open, closed
}

// Finding returns the open finding with this id.
func (r *Runner) Finding(id string) (anomaly.Finding, bool) { return r.anomalies.Find(id) }

// Held reports whether a brake holds this job, and since when its finding was
// last confirmed.
func (r *Runner) Held(ref string) (time.Time, bool) {
	f, ok := r.anomalies.Holding(r.keyOf(ref))
	return f.Seen, ok
}

// Approve lets the change a brake refused run now. The permission covers the
// change with this mark, or the one the finding holds when mark is empty: if
// more has happened since, the brake refuses again and the finding shows the
// new figures. A run that overwrites in bulk keeps the content it replaces.
func (r *Runner) Approve(ctx context.Context, id, mark string) (history.Run, error) {
	f, ok := r.anomalies.Find(id)
	if !ok || !f.Held {
		return history.Run{}, anomaly.ErrUnknown
	}
	marks, err := r.anomalies.Allow(id, cmp.Or(mark, f.Mark))
	if err != nil {
		return history.Run{}, err
	}
	how := decided{approved: marks, keepOne: true, passed: func() { r.settle(f.JobID, anomaly.Ran, brakes...) }}
	return r.runAnswering(ctx, f.JobID, false, answer{outcome: anomaly.Ran, kinds: brakes},
		func(ctx context.Context, j job.Job, live *history.Live) (apply.Result, *plan.Plan, error) {
			return r.executeAs(ctx, j, nil, nil, nil, nil, how, live)
		})
}

// TakeBack undoes the change a brake refused, where it was made: the files one
// side lost are copied back from the other, and the files one side rewrote get
// the other side's version again, with the rewritten content kept as a
// version. Nothing is deleted.
func (r *Runner) TakeBack(ctx context.Context, id string) (history.Run, error) {
	f, ok := r.anomalies.Find(id)
	if !ok || !f.Held {
		return history.Run{}, anomaly.ErrUnknown
	}
	how := decided{back: plan.Brake(f.Kind), keepOne: true, passed: func() { r.settle(f.JobID, anomaly.TakenBack, f.Kind) }}
	return r.runAnswering(ctx, f.JobID, false, answer{outcome: anomaly.TakenBack, kinds: []anomaly.Kind{f.Kind}},
		func(ctx context.Context, j job.Job, live *history.Live) (apply.Result, *plan.Plan, error) {
			return r.executeAs(ctx, j, nil, nil, nil, nil, how, live)
		})
}

// Acknowledge closes a note somebody has seen.
func (r *Runner) Acknowledge(id string) error {
	f, ok := r.anomalies.Find(id)
	if !ok {
		return anomaly.ErrUnknown
	}
	if err := r.anomalies.Acknowledge(id); err != nil {
		return err
	}
	r.publish(Event{Job: f.Job, JobID: f.JobID, Phase: "anomaly"})
	return nil
}
