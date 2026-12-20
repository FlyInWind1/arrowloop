package daemon

import (
	"context"
	"fmt"

	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// preview is a plan being worked out for a job, shared by everybody who asks
// for it before it is done. Its fields other than done, plan and err are
// guarded by Runner.mu.
type preview struct {
	done chan struct{}
	plan *plan.Plan
	err  error

	// waiting counts the callers still waiting for the plan. The last one to
	// leave stops the work, which is then stopped until it has wound down.
	waiting int
	stop    context.CancelFunc
	stopped bool

	// at is the last "previewing" event, how far the preview has read.
	at Event
}

// Preview works out what a job would do and changes nothing. It plans afresh,
// so the preview describes the tree as it is now. A job is previewed once at a
// time: a caller who asks while a preview is under way waits for that one, and
// the work stops when the last caller waiting for it has gone. Its reading goes
// out on the event stream as "previewing", ending with "previewed". Like every
// method here that takes a job, it takes the job's id or its name.
func (r *Runner) Preview(ctx context.Context, name string) (*plan.Plan, error) {
	cfg, err := r.FreshConfig()
	if err != nil {
		return nil, err
	}
	j, ok := cfg.Find(name)
	if !ok {
		return nil, fmt.Errorf("no job called %q", name)
	}
	if j.Left == "" || j.Right == "" {
		return nil, fmt.Errorf("%w: %s", ErrHalfWritten, j.Name)
	}
	if err := j.Refused(); err != nil {
		return nil, err
	}
	for {
		r.mu.Lock()
		p := r.previews[j.Key()]
		if p != nil && p.stopped {
			r.mu.Unlock()
			select {
			case <-p.done:
				continue
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
		if p == nil {
			p = r.startPreview(ctx, j)
		}
		p.waiting++
		r.mu.Unlock()
		return r.awaitPreview(ctx, p)
	}
}

// startPreview sets the preview of j going on a context of its own, so the
// caller who asked first can leave without taking it from the others. r.mu is
// held.
func (r *Runner) startPreview(ctx context.Context, j job.Job) *preview {
	ctx, stop := context.WithCancel(context.WithoutCancel(ctx))
	p := &preview{done: make(chan struct{}), stop: stop}
	if r.previews == nil {
		r.previews = map[string]*preview{}
	}
	key := j.Key()
	r.previews[key] = p
	r.publishLocked(Event{Job: j.Name, JobID: key, Phase: "previewing"})
	go func() {
		defer stop()
		for {
			p.plan, p.err = r.preview(ctx, j)
			if !r.fewerLogins(j, p.err) {
				break
			}
		}
		r.mu.Lock()
		delete(r.previews, key)
		r.publishLocked(Event{Job: j.Name, JobID: key, Phase: "previewed"})
		r.mu.Unlock()
		close(p.done)
	}()
	return p
}

func (r *Runner) awaitPreview(ctx context.Context, p *preview) (*plan.Plan, error) {
	select {
	case <-p.done:
		return p.plan, p.err
	case <-ctx.Done():
		r.mu.Lock()
		p.waiting--
		if p.waiting == 0 {
			p.stopped = true
			p.stop()
		}
		r.mu.Unlock()
		return nil, ctx.Err()
	}
}

func (r *Runner) preview(ctx context.Context, j job.Job) (*plan.Plan, error) {
	opt, err := j.Options()
	if err != nil {
		return nil, err
	}
	opt.Compare.Confirming = true
	reading := &readingFor{runner: r, job: j, preview: true}
	defer reading.stop()
	ctx = scan.WithWatch(engine.Configure(ctx, opt), reading.report)
	ctx, done, err := r.ThroughVPN(ctx, j)
	if err != nil {
		return nil, err
	}
	defer done()

	ends, db, err := r.open(ctx, j)
	if err != nil {
		return nil, err
	}
	defer ends.Close(context.WithoutCancel(ctx))
	defer db.Close()

	p, _, err := engine.Prepare(ctx, ends, db, opt)
	return p, awayFrom(err)
}

// Previewing is how far each preview under way has read, by the key of its
// job, as its last "previewing" event said. A preview nobody waits for any
// more is left out.
func (r *Runner) Previewing() map[string]Event {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make(map[string]Event, len(r.previews))
	for key, p := range r.previews {
		if p.stopped {
			continue
		}
		at := p.at
		if j, ok := r.cfg.Find(key); ok {
			at.Job = j.Name
		}
		out[key] = at
	}
	return out
}
