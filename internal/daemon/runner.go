// Package daemon runs jobs unattended: on a schedule or on a change, one run
// per job at a time, with each run recorded and failures reported.
package daemon

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/junkerderprovinz/parleyport/kit/notify"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/accounting"
	"github.com/robfig/cron/v3"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/hidden"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/hook"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/jobid"
	"github.com/junkerderprovinz/arrowloop/internal/joblock"
	"github.com/junkerderprovinz/arrowloop/internal/mediastore"
	alnotify "github.com/junkerderprovinz/arrowloop/internal/notify"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
	"github.com/junkerderprovinz/arrowloop/internal/shadow"
	"github.com/junkerderprovinz/arrowloop/internal/state"
	"github.com/junkerderprovinz/arrowloop/internal/systemlog"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
)

// ErrAlreadyRunning is returned when a job is asked for while the same job is
// still going. Two runs over one pair of folders would race through the same
// files and state database, so the tick is let go by.
var ErrAlreadyRunning = errors.New("this job is still running from last time")

// ErrRunningElsewhere is returned when another process is running the job,
// such as the desktop app when a scheduled run-due starts. It counts as
// ErrAlreadyRunning.
var ErrRunningElsewhere error = elsewhere{}

type elsewhere struct{}

func (elsewhere) Error() string        { return "another ArrowLoop is running this job right now" }
func (elsewhere) Is(target error) bool { return target == ErrAlreadyRunning }

// ErrVolumeMissing is returned when a job points at a removable drive or a
// share that is not attached right now. It is not recorded as a failure,
// because a disk in somebody's bag has not gone wrong.
var ErrVolumeMissing = errors.New("the volume this job points at is not attached")

// ErrWithdrawn is returned when a job waiting for its turn was removed, or
// paused before an automatic run, by the time the turn came.
var ErrWithdrawn = errors.New("the job was removed or paused while it waited for its turn")

// ErrHalfWritten is returned when a job without both sides is asked to run.
var ErrHalfWritten = errors.New("this job has not been given both sides yet")

// Runner executes jobs, one at a time by default.
type Runner struct {
	// cond is asked before every automatic run and never before a hand-started
	// one. The desktop and phone builds set it, since only they can tell the
	// battery and the network.
	condMu sync.Mutex
	cond   Condition
	// access is asked about the folders on this machine before a job opens
	// them. The phone build sets it, since only the app can tell whether
	// Android lets the engine read them.
	access Access

	// waiting remembers the jobs whose drive was not attached, so the interface
	// can say "waiting for a drive".
	waiting waiting
	// offNetwork remembers the jobs held for the network the machine was on.
	offNetwork waiting

	hist *history.DB
	log  func(format string, args ...any)

	// anomalies keeps what a brake refused and what else was found about a
	// job. It is never nil.
	anomalies *anomaly.Store
	// told collects the new findings worth a message, for a wake-up that has
	// nobody on the event stream to hear of them.
	told []Found
	// toldGone holds, per job, the last good run before a wake-up told that
	// its server was gone, so a server that stays away is told once.
	toldGone map[string]time.Time

	// shadows lists the shadow copies runs have taken and not yet removed.
	shadows string
	// taker gives each run the way to take shadow copies through another
	// process; nil takes them in this one.
	taker func() shadow.Taker

	slots slots

	// startReady and noStartRuns are set before Serve, by HoldStartRuns and
	// SkipStartRuns.
	startReady  <-chan struct{}
	noStartRuns bool

	retryAtWakeUps bool

	backups backupState
	pruning pruneState

	// reload carries one pending rebuild. Buffered by one and dropped when
	// full: two edits in quick succession need one rebuild, not two.
	reload chan struct{}

	mu sync.Mutex
	// cfg and note change together on a reload.
	cfg  *job.Config
	note *alnotify.Dispatcher
	// vpn brings the tunnel up for the jobs that go through it; nil where the
	// engine has none.
	vpn *vpnconn.Manager
	// system is where errors outside a run's files are noted; nil notes
	// nothing.
	system *systemlog.Log
	// wifi names the wifi this machine is on, or "" when that is not known;
	// nil where nothing can tell.
	wifi func() string
	// leaves are the addresses the machine's traffic leaves from, swapped in
	// tests. Nil means hold.Leaves.
	leaves func() []netip.Addr
	// inflight holds, per running job, the way to stop it. This map and the
	// others below are keyed by the job's Key, so a job renamed while it runs
	// is still the job that runs.
	inflight map[string]context.CancelCauseFunc
	// checking is the check of a job's files in progress, and checkRetry when
	// a check that could not go on is tried again, by the job's Key.
	checking   *checking
	checkRetry map[string]time.Time
	// prewrite holds the runs that have not started writing yet, so a
	// filesystem change can stop one and let the next see a whole tree.
	prewrite map[string]bool
	// requested holds the jobs another app asked for while they ran; see
	// Request.
	requested map[string]bool
	// going is how far each run has got, read off the events it publishes.
	going map[string]Working
	// previews holds the preview each job is working out; see Preview.
	previews map[string]*preview
	subs     map[chan Event]struct{}
	watchers map[string]*watched
	// groups holds the ids of the groups RunGroup is working through.
	groups map[string]bool
}

// logLine keeps a password in a side out of the log, which on a container is
// stored outside the settings folder, and a line break in the name of a file
// from starting a line that reads like one of ours.
func logLine(text string) string {
	return strings.Map(func(c rune) rune {
		if unicode.IsControl(c) || c == '\u2028' || c == '\u2029' {
			return ' '
		}
		return c
	}, scrub.Secrets(text))
}

// New builds a runner. hist may be nil, which turns off the run log. The
// notifications go where the configuration says, and follow it on a reload.
func New(cfg *job.Config, hist *history.DB, log func(string, ...any)) *Runner {
	if log == nil {
		log = func(string, ...any) {}
	}
	write := log
	log = func(format string, args ...any) { write("%s", logLine(fmt.Sprintf(format, args...))) }

	// Volumes are remembered beside the configuration, so a drive that is not
	// plugged in can still be named by its label. The registry is per process,
	// and so is the runner.
	volume.SetRegistry(filepath.Join(filepath.Dir(cfg.Path()), volumesFile))

	// A shadow copy a killed run left behind holds space on its volume until
	// somebody removes it, and nothing has started a run here yet.
	shadows := filepath.Join(filepath.Dir(cfg.Path()), "shadow-copies.json")
	if err := shadow.Sweep(context.Background(), shadows); err != nil {
		log("%v", err)
	}
	if err := sweepExports(cfg.Dir()); err != nil {
		log("%v", err)
	}

	// A configuration that was never read from a file has no place to keep
	// findings, so they live as long as the runner.
	kept := ""
	if cfg.Path() != "" {
		kept = filepath.Join(filepath.Dir(cfg.Path()), anomaliesFile)
	}
	found, err := anomaly.Open(kept)
	if err != nil {
		log("%v", err)
	}

	note, incomplete := dispatcher(cfg)
	for _, name := range incomplete {
		log("the notification channel %s is switched on but not complete, so it sends nothing", name)
	}
	r := &Runner{
		cfg:        cfg,
		hist:       hist,
		note:       note,
		log:        log,
		shadows:    shadows,
		anomalies:  found,
		inflight:   map[string]context.CancelCauseFunc{},
		prewrite:   map[string]bool{},
		requested:  map[string]bool{},
		checkRetry: map[string]time.Time{},
		reload:     make(chan struct{}, 1),
	}
	// The file may have been edited by hand while the engine was off.
	r.relabel(cfg)
	return r
}

// TakeShadowsThrough has every run take its shadow copies through the Taker
// that next returns, for a process without the rights to take them itself.
func (r *Runner) TakeShadowsThrough(next func() shadow.Taker) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.taker = next
}

// shadowSet returns the shadow copies of one run, or nil where there are none.
func (r *Runner) shadowSet() *shadow.Set {
	r.mu.Lock()
	next := r.taker
	r.mu.Unlock()
	if next != nil {
		return shadow.Through(next())
	}
	return shadow.New(r.shadows)
}

// relabel gives the runs and findings of every job the name it goes by in cfg,
// and drops the checks of jobs that are gone or have other folders.
func (r *Runner) relabel(cfg *job.Config) {
	names := make(map[string]string, len(cfg.Jobs))
	sides := make(map[string]string, len(cfg.Jobs))
	for _, j := range cfg.Jobs {
		names[j.Key()] = j.Name
		sides[j.Key()] = checkedSides(j)
	}
	r.anomalies.Relabel(names)
	if r.hist == nil {
		return
	}
	if err := r.hist.Relabel(context.Background(), names); err != nil {
		r.log("%v", err)
	}
	gone, err := r.hist.KeepChecks(context.Background(), sides)
	if err != nil {
		r.log("%v", err)
	}
	for _, key := range gone {
		r.settle(key, anomaly.Resolved, anomaly.Damaged)
	}
}

// nameOf is what the job with this key or name is called now, or the key
// itself for a job that is gone.
func (r *Runner) nameOf(ref string) string {
	if j, ok := r.config().Find(ref); ok {
		return j.Name
	}
	return ref
}

// keyOf is the key of the job a caller asked for by id or by name, or what
// it asked with for a job that is gone, since a run can outlive its job.
func (r *Runner) keyOf(ref string) string {
	if j, ok := r.config().Find(ref); ok {
		return j.Key()
	}
	return ref
}

// fewerLogins steps down the connections to an FTP or SMB server that turned
// one away for the ones already open, and reports whether that leaves
// anything to try again. A failure that names its side steps down that side
// alone.
func (r *Runner) fewerLogins(j job.Job, err error) bool {
	if err == nil {
		return false
	}
	f := failure.OfError(err)
	if f == nil || f.Code != failure.TooManyLogins {
		return false
	}
	stepped := false
	for _, s := range []struct{ name, side string }{{"left", j.Left}, {"right", j.Right}} {
		if named := f.Params["side"]; named != "" && named != s.name {
			continue
		}
		n, ok := j.StepDown(s.side)
		if !ok {
			continue
		}
		fewer := fmt.Sprintf("%d connections", n)
		if n == 1 {
			fewer = "one connection"
		}
		r.trouble(systemlog.Connection, "%s: the server on the %s side turned a connection away, trying again with %s", j.Name, s.name, fewer)
		stepped = true
	}
	return stepped
}

// Run executes one job by name and returns what it did. The record is written
// whatever happens, failures included.
func (r *Runner) Run(ctx context.Context, name string) (history.Run, error) {
	return r.RunOnly(ctx, name, nil)
}

// RunOnly executes a job but touches only the listed paths; nil means all of
// them. It plans afresh and then filters rather than replaying the plan the
// caller was shown, since a file can change between the preview and the run.
func (r *Runner) RunOnly(ctx context.Context, name string, only []string) (history.Run, error) {
	return r.RunChosen(ctx, name, only, nil, nil, nil)
}

// RunChosen executes a job with the paths somebody ticked and the conflicts
// they decided. shown holds what the preview said each ticked path would do,
// and a path whose fresh action no longer matches is left for the next run. A
// resolution only applies to a path that is still a conflict, so a stale one
// from an older preview is ignored. flip names the paths turned around, so the
// other side wins for them.
func (r *Runner) RunChosen(ctx context.Context, name string, only []string, shown map[string]plan.Shown, resolve map[string]plan.Resolution, flip []string) (history.Run, error) {
	return r.runAs(ctx, name, false, func(ctx context.Context, j job.Job, live *history.Live) (apply.Result, *plan.Plan, error) {
		return r.execute(ctx, j, only, shown, resolve, flip, live)
	})
}

// work is what a run does between claiming its job and recording the outcome.
// The plan may be nil for work that does not plan.
type work func(ctx context.Context, j job.Job, live *history.Live) (apply.Result, *plan.Plan, error)

// runAs claims a job, runs its commands around the work and records the
// outcome, so everything that touches a job's files is one run in its history
// and never overlaps another. auto is set for a run nobody asked for, which a
// paused job does not get.
func (r *Runner) runAs(ctx context.Context, name string, auto bool, do work) (history.Run, error) {
	return r.runAnswering(ctx, name, auto, passed, do)
}

// runAnswering is runAs for a run that answers a finding: once its plan is
// past the brakes, the job's findings of these kinds close with this outcome.
// The messages about the run go out once the job is free again, since a
// message service that is slow to answer would otherwise keep the job
// looking busy long after its run.
func (r *Runner) runAnswering(ctx context.Context, ref string, auto bool, ans answer, do work) (history.Run, error) {
	rec, tell, err := r.runClaimed(ctx, ref, auto, ans, do)
	if tell != nil {
		tell()
	}
	return rec, err
}

// runClaimed is runAnswering up to the end of the job's claim. It returns what
// is left to tell about the run, or nil when there is nothing.
func (r *Runner) runClaimed(ctx context.Context, ref string, auto bool, ans answer, do work) (history.Run, func(), error) {
	j, ok := r.config().Find(ref)
	if !ok {
		return history.Run{}, nil, fmt.Errorf("no job called %q", ref)
	}
	if j.Left == "" || j.Right == "" {
		return history.Run{}, nil, fmt.Errorf("%w: %s", ErrHalfWritten, j.Name)
	}
	// From here the job is asked for by its key, which a rename leaves alone.
	key := j.Key()
	// rclone keeps its live transfer map per stats group, so without a group
	// two jobs syncing at once would each report the other's files.
	ctx = accounting.WithStatsGroup(ctx, "job/"+key)

	// The run's own context, so it can be stopped.
	ctx, stop := context.WithCancelCause(ctx)
	defer stop(nil)
	if !r.claim(key, stop) {
		return history.Run{}, nil, ErrAlreadyRunning
	}
	// A run that never got its turn ends with this, so a screen that showed it
	// waiting learns it is over.
	ended := Event{Job: j.Name, JobID: key, Phase: "finished"}
	defer func() { r.end(key, ended) }()
	later := context.WithoutCancel(ctx)
	// Locked by key beside the state database, so another process that still
	// knows the job by its old name and state file finds the same lock.
	unlock, held, lockErr := joblock.Take(filepath.Dir(j.State), key)
	switch {
	case held:
		return history.Run{}, nil, ErrRunningElsewhere
	case lockErr != nil:
		// The claim above still keeps this process from overlapping itself,
		// and a lock that cannot be written is no reason to miss a backup.
		r.log("%s: %v", j.Name, lockErr)
	default:
		defer unlock()
	}

	if err := r.slots.take(ctx, func() int { return r.config().ParallelJobs }); err != nil {
		// Pausing or removing a job stops it, and one still waiting has not run.
		cfg := r.config()
		if now, ok := cfg.Find(key); !ok || now.Disabled || auto && !cfg.RunsOnItsOwn(now) {
			return history.Run{}, nil, ErrWithdrawn
		}
		return history.Run{}, nil, err
	}
	defer r.slots.give()

	// The turn can come long after the job was asked for, and the job may have
	// been edited, paused or removed meanwhile. A list file that no longer
	// reads fails the run, which then shows why, rather than filtering by
	// what the file said before.
	cfg, listsErr := r.FreshConfig()
	if listsErr != nil {
		cfg = r.config()
	}
	j, ok = cfg.Find(key)
	if !ok || auto && !cfg.RunsOnItsOwn(j) {
		return history.Run{}, nil, ErrWithdrawn
	}
	if j.Left == "" || j.Right == "" {
		return history.Run{}, nil, fmt.Errorf("%w: %s", ErrHalfWritten, j.Name)
	}
	// The machine may be on another network by now as well.
	if auto {
		if err := r.heldBack(ctx, j); err != nil {
			return history.Run{}, nil, err
		}
	}
	name := j.Name

	// The engine's own writes must not come back as a change.
	defer r.holdWatcher(key)()

	rec := history.Run{JobID: j.ID, Job: name, Started: time.Now(), Answered: ans.outcome != passed.outcome, NoTrash: j.NoTrash}
	// Begun before the start is announced, so a screen that looks at the log
	// on hearing it finds the run there.
	var live *history.Live
	if r.hist != nil {
		live = r.hist.Begin(rec)
	}
	r.publish(Event{Job: name, JobID: key, Phase: "started"})
	var res apply.Result
	var p *plan.Plan
	// Findings the run raises are told once it is recorded, so a message
	// service slow to answer does not lengthen the run.
	var notes []raised
	// A refused job runs neither command and is recorded as failed, so its
	// history says why. A before command may be what mounts the drive, so the
	// drive is looked for once it has run.
	err := j.Refused()
	if err == nil {
		err = listsErr
	}
	ranBefore := false
	if err == nil && j.Before != "" {
		if err = hook.Run(ctx, j.Before, hookEnv(j, nil)); err != nil {
			err = fmt.Errorf("%s: %w", hook.BeforeFailed, err)
		} else {
			ranBefore = true
		}
	}
	if err == nil {
		_, _, err = resolve(j)
	}
	// A drive that is away is no run and no failure, so the job's check hears
	// of every other way this ends and of that one not at all.
	checkOut := func(notify.Ping, string) {}
	if !errors.Is(err, ErrVolumeMissing) {
		checkOut = r.checkIn(ctx, name)
	}
	if err == nil {
		// Held from here, once the job has its turn and its drive, so a job
		// waiting for either keeps no tunnel up.
		runCtx, done, verr := r.through(ctx, j, ErrVPNDown)
		if err = verr; err == nil {
			res, p, err = do(plan.WithRenameLog(context.WithValue(runCtx, runNotes{}, &notes), r.log), j, live)
			done()
			if err != nil && errors.Is(context.Cause(runCtx), ErrLeftWifi) {
				err = ErrLeftWifi
			}
			err = awayFrom(err)
		}
	}

	// A plan a brake refused holds the job. It is not a failure, or the retries
	// would run it again within minutes and the note about failing runs would
	// count it.
	if found, braked := refusal(j, err); braked {
		// Raised while the job is still claimed, so no run gets in between
		// that does not know the job is held.
		stored, change := r.anomalies.Raise(found)
		notes = append(notes, raised{stored, change})
		err = fmt.Errorf("%w: %w", ErrHeld, err)
	} else if p != nil {
		r.settle(key, ans.outcome, ans.kinds...)
		// Taking a change back plans nothing but that, so it says nothing
		// about the deletions waiting beside it.
		if ans.outcome != anomaly.TakenBack {
			notes = append(notes, r.waitingDeletes(j, p.Waiting)...)
		}
	}
	noted := func() {
		for _, n := range notes {
			r.noted(later, n.finding, n.change)
		}
	}

	// Neither a drive that is not plugged in nor a held job is a run, so
	// nothing is recorded, not even the part of a run done before its drive
	// was pulled out.
	if errors.Is(err, ErrVolumeMissing) || errors.Is(err, ErrHeld) {
		// The drive may have gone between the check and the work. Whatever
		// the before command stopped still has to be started again.
		if ranBefore {
			gone := history.Run{JobID: j.ID, Job: name, Started: rec.Started, Finished: time.Now(), Err: err.Error()}
			if aErr := hook.Run(context.WithoutCancel(ctx), j.After, hookEnv(j, &gone)); aErr != nil {
				r.log("%s: %s: %v", name, hook.AfterFailed, aErr)
			}
		}
		if live != nil {
			live.Drop()
		}
		// Started by hand or on its own, the job then waits and carries on
		// once its drive is back.
		if errors.Is(err, ErrVolumeMissing) {
			r.waitForDrive(key, err)
		}
		ended = Event{Job: name, JobID: key, Phase: "finished", Error: scrub.Secrets(err.Error()), Held: errors.Is(err, ErrHeld)}
		return history.Run{}, func() {
			noted()
			checkOut(notify.PingFail, err.Error())
		}, err
	}

	// Whatever started it, a run that got this far found its drive and makes
	// up for a turn the network cost it.
	r.waiting.clear(key)
	r.offNetwork.clear(key)
	rec.Finished = time.Now()
	// A run cancelled by hand, by Pause or by the program ending has done
	// nothing wrong, whatever error its last step made of the cancel.
	rec.Stopped = err != nil && errors.Is(ctx.Err(), context.Canceled)
	if rec.Stopped {
		rec.StopReason = stopReason(ctx)
	}
	if err != nil && !rec.Stopped {
		rec.Err = scrub.Secrets(failure.Reason(err))
	}
	if p != nil {
		rec.Unchanged = p.Unchanged + len(p.Agreed)
	}
	rec.Copied, rec.Moved, rec.Trashed = res.Copied, res.Moved, res.Trashed
	rec.Conflicts, rec.Undecided = res.Conflicts, res.Undecided
	rec.DirsMade, rec.DirsRemoved = res.DirsMade, res.DirsRemoved
	rec.Skipped = len(res.Skipped)
	// Files the network took with it say nothing about the files, so they
	// do not count as left twice either.
	rec.Offline = rec.Err == "" && !rec.Stopped && rec.Skipped > 0 && r.noNetwork(ctx, key)
	if rec.Err == "" && !rec.Stopped && !rec.Offline {
		if again, twice := r.leftAgain(ctx, j, res.Skipped); again != "" {
			rec.Err, rec.Twice = again, twice
			err = errors.New(again)
		}
	}

	// Runs even when the run was stopped, since cleaning up after it is what
	// the command is usually for. A refused job never got that far.
	if j.Refused() == nil {
		if aErr := hook.Run(context.WithoutCancel(ctx), j.After, hookEnv(j, &rec)); aErr != nil && rec.Err == "" {
			rec.Err = fmt.Sprintf("%s: %v", hook.AfterFailed, aErr)
			rec.Stopped, rec.StopReason = false, ""
			err = errors.New(rec.Err)
		}
	}

	// The job may have been renamed while it ran, and the run goes into the
	// log under the name it has now.
	rec.Job = r.nameOf(key)
	name = rec.Job
	// A stopped run is recorded too, so the write cannot use the run's own
	// context, which the stop cancelled. The lines are the ones the run wrote
	// into live as it went, which are res.Entries.
	if live != nil {
		if hErr := live.Record(context.WithoutCancel(ctx), rec); hErr != nil {
			r.log("could not write the run record for %s: %v", name, hErr)
		}
	}
	if r.hist != nil {
		r.settleFound(later, key, res.Entries)
	}
	r.noteUnreached(rec)
	ended = Event{Job: name, JobID: key, Phase: "finished", Run: &rec}
	if rec.Failed() {
		ended.Error = scrub.Secrets(err.Error())
	}
	return rec, func() {
		noted()
		said := summary(rec, res)
		checkOut(ending(rec), said)
		r.announce(later, rec, said)
		r.review(later, rec)
		// A wake-up runs the next job itself, so the phone stays awake for it.
		if next := r.nextAfter(key, rec, err); next != "" && ctx.Value(wakeUp{}) == nil {
			// Asked for the way another app asks, so a next job that is
			// running already runs once more after it.
			if _, rErr := r.Request(next, name); rErr != nil {
				r.log("%s: the job it starts next did not start: %v", name, rErr)
			}
		}
	}, err
}

// runNotes is the context key under which a run collects the findings it
// raises, for runClaimed to tell once the run is recorded.
type runNotes struct{}

// raised is a finding held back with what raising it changed.
type raised struct {
	finding anomaly.Finding
	change  anomaly.Raised
}

// wakeUp marks the context of a run that RunDue or RunGroup started, which
// take the job it hands on to into their own row.
type wakeUp struct{}

// nextAfter is the key of the job a run hands on to, or "" when the run did
// not end well or there is no next job that may run on its own.
func (r *Runner) nextAfter(key string, rec history.Run, err error) string {
	if err != nil || rec.Stopped || rec.Offline {
		return ""
	}
	cfg := r.config()
	j, ok := cfg.Find(key)
	if !ok || j.Then == "" {
		return ""
	}
	next, ok := cfg.Find(j.Then)
	switch {
	case !ok:
		r.log("%s: the job it starts next is gone", j.Name)
		return ""
	case !cfg.RunsOnItsOwn(next):
		r.log("%s: %s, which it starts next, is paused", j.Name, next.Name)
		return ""
	}
	return next.Key()
}

// hookEnv is what a job's commands learn about it: the job always, and the
// outcome once there is a run to report.
func hookEnv(j job.Job, rec *history.Run) map[string]string {
	env := map[string]string{
		"ARROWLOOP_JOB":   hook.Text(j.Name),
		"ARROWLOOP_LEFT":  j.Left,
		"ARROWLOOP_RIGHT": j.Right,
	}
	if rec == nil {
		return env
	}
	env["ARROWLOOP_RESULT"] = "ok"
	if rec.Failed() {
		env["ARROWLOOP_RESULT"] = "failed"
	} else if rec.Stopped {
		env["ARROWLOOP_RESULT"] = "stopped"
	}
	env["ARROWLOOP_ERROR"] = hook.Reason(rec.Err)
	env["ARROWLOOP_COPIED"] = strconv.Itoa(rec.Copied)
	env["ARROWLOOP_MOVED"] = strconv.Itoa(rec.Moved)
	env["ARROWLOOP_DELETED"] = strconv.Itoa(rec.Trashed)
	env["ARROWLOOP_CONFLICTS"] = strconv.Itoa(rec.Conflicts)
	env["ARROWLOOP_SKIPPED"] = strconv.Itoa(rec.Skipped)
	return env
}

// open builds the two ends and the record for one job. Both sides are resolved
// before either is opened, because a drive letter since given to another disk
// would not look empty and the engine would reconcile against the wrong volume.
func (r *Runner) open(ctx context.Context, j job.Job) (apply.Ends, *state.DB, error) {
	leftPath, rightPath, err := resolve(j)
	if err != nil {
		return apply.Ends{}, nil, err
	}
	if err := r.readable(leftPath, rightPath); err != nil {
		return apply.Ends{}, nil, err
	}
	opts, err := j.Options()
	if err != nil {
		return apply.Ends{}, nil, err
	}
	if err := j.Clash(leftPath, rightPath, opts.Exclude); err != nil {
		return apply.Ends{}, nil, err
	}

	left, err := engine.Open(ctx, job.Narrow(leftPath))
	if err != nil {
		return apply.Ends{}, nil, fmt.Errorf("left side %q: %w", leftPath, err)
	}
	right, err := engine.Open(ctx, job.Narrow(rightPath))
	if err != nil {
		apply.Ends{Left: left}.Close(ctx)
		return apply.Ends{}, nil, fmt.Errorf("right side %q: %w", rightPath, err)
	}
	ends := apply.Ends{Left: left, Right: right, Unsure: !job.Apart(leftPath, rightPath)}
	db, err := state.Open(ctx, j.State)
	if err != nil {
		ends.Close(ctx)
		return apply.Ends{}, nil, err
	}
	return ends, db, nil
}

// hideMeta hides ArrowLoop's own folder on each side that is a folder this
// machine reaches as a path, a drive or a share among them.
func hideMeta(ends apply.Ends) {
	for _, f := range []rclonefs.Fs{ends.Left, ends.Right} {
		if f.Features().IsLocal {
			hidden.Folder(filepath.Join(filepath.FromSlash(f.Root()), scan.MetaDir))
		}
	}
}

// resolve finds where both sides of a job are right now, or names the drive
// that is missing.
func resolve(j job.Job) (left, right string, err error) {
	left, err = volume.Resolve(j.Left)
	if err != nil && !errors.Is(err, volume.ErrNotAttached) {
		return "", "", fmt.Errorf("left side: %w", err)
	}
	if err != nil || offline(left) {
		return "", "", fmt.Errorf("%w: left side %s", ErrVolumeMissing, volume.Describe(j.Left))
	}
	right, err = volume.Resolve(j.Right)
	if err != nil && !errors.Is(err, volume.ErrNotAttached) {
		return "", "", fmt.Errorf("right side: %w", err)
	}
	if err != nil || offline(right) {
		return "", "", fmt.Errorf("%w: right side %s", ErrVolumeMissing, volume.Describe(j.Right))
	}
	return left, right, nil
}

// awayFrom turns a side the engine found gone into a drive that is away,
// which is no failure.
func awayFrom(err error) error {
	var gone *plan.GoneError
	if errors.As(err, &gone) {
		return fmt.Errorf("%w: %w", ErrVolumeMissing, err)
	}
	return err
}

// execute does the actual sync for one job, optionally limited to some paths.
// Every line the run writes also goes to live, which may be nil.
func (r *Runner) execute(ctx context.Context, j job.Job, only []string, shown map[string]plan.Shown, resolve map[string]plan.Resolution, flip []string, live *history.Live) (apply.Result, *plan.Plan, error) {
	return r.executeAs(ctx, j, only, shown, resolve, flip, decided{}, live)
}

// decided is what somebody answered a held job with: the refused changes they
// allow, or the brake whose refused change they take back.
type decided struct {
	approved []string
	back     plan.Brake

	// keepOne keeps the content a copy replaces even on a job that keeps no
	// versions, for a run that overwrites in bulk on somebody's word.
	keepOne bool

	// passed is called once the plan is past the brakes, so the finding the
	// run answers closes when its files start to move, not when the last has.
	passed func()
}

// executeAs is execute for a run that answers a finding. A run that failed
// before it had a plan changed nothing, so it starts over when a server turned
// a connection away and fewer connections are left to try.
func (r *Runner) executeAs(ctx context.Context, j job.Job, only []string, shown map[string]plan.Shown, resolve map[string]plan.Resolution, flip []string, how decided, live *history.Live) (apply.Result, *plan.Plan, error) {
	for {
		res, p, err := r.executeOnce(ctx, j, only, shown, resolve, flip, how, live)
		if p != nil || !r.fewerLogins(j, err) {
			return res, p, err
		}
	}
}

func (r *Runner) executeOnce(ctx context.Context, j job.Job, only []string, shown map[string]plan.Shown, resolve map[string]plan.Resolution, flip []string, how decided, live *history.Live) (apply.Result, *plan.Plan, error) {
	opt, err := j.Options()
	if err != nil {
		return apply.Result{}, nil, err
	}
	opt.Compare.Approved = how.approved
	opt.Compare.Unbraked = how.back != ""
	// Ticking a row in the preview is the confirmation.
	opt.Compare.Confirming = only != nil
	if how.back != "" {
		// Taking back puts the side that changed back as it was. On a one-way
		// job that may be either side, and the job's direction would turn the
		// change into a copy the other way or forget it.
		opt.Compare.Direction = plan.Both
	}
	versions := j.KeepVersions
	if how.keepOne {
		versions = max(versions, 1)
	}
	// Per-job settings travel in the context, so two jobs running at once under
	// parallelJobs do not share them.
	ctx = engine.Configure(ctx, opt)
	ctx = apply.WithVersions(ctx, versions)
	ctx = apply.WithTrash(ctx, !j.NoTrash)
	reading := &readingFor{runner: r, job: j, live: live}
	defer reading.stop()
	ctx = scan.WithWatch(ctx, reading.report)
	// A shadow copy is taken only once a file is found held open, and removed
	// with the run, since it holds space on its volume.
	if shots := r.shadowSet(); shots != nil {
		ctx = apply.WithSnapshots(ctx, shots)
		defer func() {
			if err := shots.Close(context.WithoutCancel(ctx)); err != nil {
				r.log("%s: %v", j.Name, err)
			}
		}()
	}

	ends, db, err := r.open(ctx, j)
	if err != nil {
		return apply.Result{}, nil, err
	}
	defer ends.Close(context.WithoutCancel(ctx))
	defer db.Close()
	defer mediastore.Flush()
	// Afterwards, because the run may be what creates the folder.
	defer hideMeta(ends)

	// Started here because the right side has to be open to say which way a
	// file is going. The step counter is shared with the progress watcher.
	steps := &stepCount{}
	defer r.watchMoving(ctx, j, ends.Right, steps)()

	watcher := progressFor{runner: r, job: j, steps: steps, live: live}
	if how.back != "" {
		p, compare, err := engine.Prepare(ctx, ends, db, opt)
		if err != nil {
			return apply.Result{}, nil, err
		}
		p = plan.TakeBack(p, how.back)
		r.log("%s: taking back %d files a safety brake refused to change", j.Name, len(p.Actions))
		how.passed()
		res, err := r.executeWatched(ctx, j.Key(), ends, db, p, compare, watcher)
		return res, p, err
	}
	if how.passed != nil {
		p, compare, err := engine.Prepare(ctx, ends, db, opt)
		if err != nil {
			return apply.Result{}, nil, err
		}
		how.passed()
		res, err := r.executeWatched(ctx, j.Key(), ends, db, p, compare, watcher)
		return r.checked(ctx, j, ends, db, opt, watcher, res, p, err)
	}
	if only == nil && len(resolve) == 0 && len(flip) == 0 {
		p, compare, err := engine.Prepare(ctx, ends, db, opt)
		if err != nil {
			return apply.Result{}, nil, err
		}
		res, err := r.executeWatched(ctx, j.Key(), ends, db, p, compare, watcher)
		return r.checked(ctx, j, ends, db, opt, watcher, res, p, err)
	}

	p, compare, err := engine.Prepare(ctx, ends, db, opt)
	if err != nil {
		return apply.Result{}, nil, err
	}
	if only != nil {
		full, deletions := len(p.Actions), p.Deletions()
		for _, path := range keep(p, only, shown, plan.Across(opt.Compare.ModWindow, ends.Left, ends.Right)) {
			r.log("%s: %s changed since the preview and is left for the next run", j.Name, path)
		}
		r.log("%s: running %d of %d proposed changes, as chosen", j.Name, len(p.Actions), full)
		if j.ConfirmDeletes {
			picked := map[string]bool{}
			for _, path := range p.Deletions() {
				picked[path] = true
			}
			p.Waiting = slices.DeleteFunc(deletions, func(path string) bool { return picked[path] })
		}
	}
	applyResolutions(p, resolve, r.log, j.Name)
	if opt.Compare.Direction == plan.Both {
		applyFlips(p, flip, r.log, j.Name)
	} else if len(flip) > 0 {
		r.log("%s: a one-way job never writes to its source, so the rows turned around run as planned", j.Name)
	}

	res, err := r.executeWatched(ctx, j.Key(), ends, db, p, compare, watcher)
	return res, p, err
}

// executeWatched closes the pre-write window before any file is touched.
func (r *Runner) executeWatched(ctx context.Context, key string, ends apply.Ends, db *state.DB,
	p *plan.Plan, compare plan.Options, watcher apply.Progress) (apply.Result, error) {
	r.markWriting(key)
	return engine.ExecuteWatched(ctx, ends, db, p, compare, watcher)
}

// waitingDeletes makes the note naming the deletions a job leaves until
// somebody confirms them, or closes it once none is left.
func (r *Runner) waitingDeletes(j job.Job, paths []string) []raised {
	if len(paths) == 0 {
		r.settle(j.Key(), anomaly.Resolved, anomaly.Waiting)
		return nil
	}
	stored, change := r.anomalies.Raise(anomaly.Finding{
		JobID: j.Key(), Job: j.Name, Kind: anomaly.Waiting, Count: len(paths), Paths: paths,
		Detail: fmt.Sprintf("deletions waiting to be confirmed in the preview: %d", len(paths)),
	})
	return []raised{{stored, change}}
}

// checked follows a full run that went well with the check after it, on a
// job that asks for one. A run of chosen paths leaves the rest on purpose, so
// it is not checked. What still differs is a note on the job until a check
// finds the sides matching.
func (r *Runner) checked(ctx context.Context, j job.Job, ends apply.Ends, db *state.DB, opt engine.Options, watcher progressFor, res apply.Result, p *plan.Plan, err error) (apply.Result, *plan.Plan, error) {
	if err != nil || !j.CheckAfterRun {
		return res, p, err
	}
	res, found, err := engine.CheckAfter(ctx, ends, db, opt, watcher, res)
	differ := found.Differ
	switch {
	case err != nil || !found.Compared:
	case len(differ) == 0:
		r.settle(j.Key(), anomaly.Resolved, anomaly.Differs)
	default:
		stored, change := r.anomalies.Raise(anomaly.Finding{
			JobID: j.Key(), Job: j.Name, Kind: anomaly.Differs, Count: len(differ),
			Paths:  differ[:min(len(differ), anomaly.PathLimit)],
			Detail: fmt.Sprintf("the two sides still differ after the run and one more pass: %d files", len(differ)),
		})
		notes := ctx.Value(runNotes{}).(*[]raised)
		*notes = append(*notes, raised{stored, change})
	}
	return res, p, err
}

// keep narrows a plan's actions to the paths somebody picked, and drops a
// picked path whose action is no longer the one the preview showed. It returns
// the paths it dropped that way. window is how far apart two times of the same
// version may be. The skips stay, because they report why a file was postponed
// rather than describe work.
func keep(p *plan.Plan, only []string, shown map[string]plan.Shown, window time.Duration) (changed []string) {
	wanted := make(map[string]bool, len(only))
	for _, path := range only {
		wanted[path] = true
	}
	// A caller that sent no description of a path is taken at its word.
	same := func(path string, now plan.Shown) bool {
		was, ok := shown[path]
		if ok && !was.Still(now, window) {
			changed = append(changed, path)
			return false
		}
		return true
	}

	kept := p.Actions[:0]
	for _, a := range p.Actions {
		if wanted[a.Path] && same(a.Path, a.Show()) {
			kept = append(kept, a)
		}
	}
	p.Actions = kept

	var dirs []plan.DirAction
	for _, d := range p.Dirs {
		// A record refresh moves nothing and keeps the directory state right.
		if d.Kind == plan.RecordDir || wanted[d.Path] && same(d.Path, d.Show()) {
			dirs = append(dirs, d)
		}
	}
	p.Dirs = dirs
	return changed
}

// applyResolutions marks the conflicts a person decided. Keeping both counts
// as a decision too, since a job that lets the newer version win has already
// planned a winner. A resolution for a path that is no longer a conflict is
// ignored.
func applyResolutions(p *plan.Plan, resolve map[string]plan.Resolution, log func(string, ...any), name string) {
	if len(resolve) == 0 {
		return
	}
	var decided int
	for i := range p.Actions {
		if p.Actions[i].Kind != plan.Conflict {
			continue
		}
		if choice, ok := resolve[p.Actions[i].Path]; ok {
			p.Actions[i].Resolve = choice
			decided++
		}
	}
	if decided > 0 {
		log("%s: resolving %d conflicts as chosen", name, decided)
	}
}

// applyFlips turns the named actions around, so the other side wins for each.
// It runs after keep, which compared every path with the row as it was shown
// before anybody turned it. A path with no direction to turn, such as a
// conflict, stays as planned.
func applyFlips(p *plan.Plan, flip []string, log func(string, ...any), name string) {
	if len(flip) == 0 {
		return
	}
	turn := make(map[string]bool, len(flip))
	for _, path := range flip {
		turn[path] = true
	}
	var turned int
	for i, a := range p.Actions {
		if !turn[a.Path] {
			continue
		}
		if b, ok := a.Flipped(); ok {
			p.Actions[i] = b
			turned++
		}
	}
	if turned > 0 {
		log("%s: turning %d changes around as chosen", name, turned)
	}
}

func (r *Runner) claim(name string, stop context.CancelCauseFunc) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, running := r.inflight[name]; running {
		return false
	}
	r.inflight[name] = stop
	// A run always wins over a check, which goes on once nothing runs.
	if r.checking != nil {
		r.checking.stop()
	}
	r.prewrite[name] = true
	return true
}

// stoppedBy is the cause a run's context is cancelled with, naming one of the
// history.Stopped reasons.
type stoppedBy string

func (s stoppedBy) Error() string { return "stopped: " + string(s) }

// stopReason says what stopped the run of ctx. A cancel that names no reason
// came from whoever started the run, which ends it only when the program ends.
func stopReason(ctx context.Context) string {
	var why stoppedBy
	if errors.As(context.Cause(ctx), &why) {
		return string(why)
	}
	return history.StoppedEnding
}

// markWriting ends the window in which a watcher change can stop a run. Once
// a run starts writing, it is left to finish so no transfer is cut in half.
func (r *Runner) markWriting(key string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	delete(r.prewrite, key)
}

// restartForChange stops a run still listing or comparing, so the next run
// sees the change as a whole instead of half of it. It reports whether it
// stopped one; the cancelled run releases its claim and the request queued
// here starts the next one.
func (r *Runner) restartForChange(key string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	stop, running := r.inflight[key]
	if !running || !r.prewrite[key] {
		return false
	}
	r.requested[key] = true
	r.log("%s: stopping before writing, the folder changed", r.calledLocked(key))
	stop(stoppedBy(history.StoppedByChange))
	return true
}

// Cancel stops a run that is in progress, and says whether there was one. The
// run unwinds as on shutdown and is still recorded.
func (r *Runner) Cancel(ref string) bool {
	key := r.keyOf(ref)
	r.mu.Lock()
	stop := r.inflight[key]
	// A job removed while it runs is no longer in the configuration, and is
	// asked for by the name its run went by.
	if stop == nil {
		for k, w := range r.going {
			if w.Job == ref {
				key, stop = k, r.inflight[k]
			}
		}
	}
	name := r.calledLocked(key)
	r.mu.Unlock()
	if stop == nil {
		return false
	}
	r.log("%s: stopping, asked by hand", name)
	stop(stoppedBy(history.StoppedByHand))
	return true
}

// StopAll stops every run in progress and waits, until ctx ends, for each to
// write its record. A run started by hand does not end with the scheduler, so
// without this the program would quit in the middle of it. A run that starts
// meanwhile is stopped too.
func (r *Runner) StopAll(ctx context.Context) {
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	told := map[string]bool{}
	for {
		var stopping []string
		r.mu.Lock()
		for key, stop := range r.inflight {
			if !told[key] {
				told[key] = true
				stopping = append(stopping, r.calledLocked(key))
			}
			stop(stoppedBy(history.StoppedEnding))
		}
		left := len(r.inflight)
		if r.checking != nil {
			r.checking.stop()
			left++
		}
		r.mu.Unlock()
		for _, name := range stopping {
			r.log("%s: stopping, ArrowLoop is ending", name)
		}
		if left == 0 {
			return
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func (r *Runner) release(key string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.releaseLocked(key)
}

// end releases a job's claim and publishes ev in one step, so a screen that
// hears the run end finds the job free, and the start of the run after it
// cannot come between the two.
func (r *Runner) end(key string, ev Event) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.releaseLocked(key)
	r.publishLocked(ev)
}

func (r *Runner) releaseLocked(key string) {
	delete(r.inflight, key)
	delete(r.prewrite, key)
	delete(r.going, key)
	if r.requested[key] {
		delete(r.requested, key)
		go r.runRequested(key)
	}
}

// Serve runs every scheduled job until the context is cancelled, rebuilding
// itself whenever the configuration changes. A job still running when its next
// turn comes is skipped rather than queued, so a slow job cannot build a
// backlog of itself.
//
// Runs are started under ctx and not under the round, so a reload, which
// every save in the interface causes, lets them finish.
func (r *Runner) Serve(ctx context.Context) error {
	// A phone or a laptop is seldom up for a whole day.
	_, _ = r.PruneHistory(ctx)
	first := true
	for {
		round, endRound := context.WithCancel(ctx)
		c := r.schedule(ctx, round)
		c.Start()

		// Never on a reload, which happens every time a job is saved.
		if first {
			r.runAtStart(ctx)
			first = false
		}

		select {
		case <-ctx.Done():
			endRound()
			r.stopCron(c)
			return nil
		case <-r.reload:
			// Cancelling the round closes its watchers. Rebuilding from
			// scratch keeps one code path for start and restart. The claim
			// keeps a run the old schedule started from overlapping one the
			// new schedule starts, so there is nothing to wait for.
			endRound()
			c.Stop()
			r.mu.Lock()
			r.watchers = map[string]*watched{}
			r.mu.Unlock()
			r.log("configuration reloaded")
		}
	}
}

// schedule builds the cron entries and the watchers for the current
// configuration. Runs are started under ctx; the watchers stop with round.
func (r *Runner) schedule(ctx, round context.Context) *cron.Cron {
	cfg := r.config()
	c := cron.New()
	var scheduled []string

	for _, j := range cfg.Jobs {
		if !cfg.RunsOnItsOwn(j) || j.Schedule == "" {
			continue
		}
		key := j.Key()
		last, _ := r.LastTurn(ctx, key)
		parsed, err := job.ScheduleFrom(j.Schedule, last)
		if err != nil {
			// Load refuses this, so carry on with the jobs that are fine.
			r.log("%s: unusable schedule %q: %v", j.Name, j.Schedule, err)
			continue
		}
		c.Schedule(parsed, cron.FuncJob(func() { r.runAndReport(ctx, key) }))
		scheduled = append(scheduled, fmt.Sprintf("%s (%s)", j.Name, j.Schedule))
	}

	for _, j := range cfg.Jobs {
		if !cfg.RunsOnItsOwn(j) || !j.Watch {
			continue
		}
		r.startWatcher(ctx, round, j, nil, time.Now())
	}

	c.Schedule(cron.Every(time.Minute), cron.FuncJob(func() {
		r.overdue(ctx, time.Now())
		r.rewatch(ctx, round, time.Now())
		for _, key := range r.Retrying(ctx, time.Now()) {
			r.log("%s: trying again after a failure", r.nameOf(key))
			r.runAndReport(ctx, key)
		}
		// After the retries, so a retry that found the drive back has
		// already ended the job's wait.
		r.catchUp(ctx)
		r.backUpIfDue(time.Now())
		// A container stays up for months while a watching job writes a
		// record per change.
		r.pruneIfDue(ctx, time.Now())
		// Android calls for a phone's checks itself, since it knows whether
		// the phone charges on a wifi.
		if !r.retryAtWakeUps {
			r.RunCheck(ctx, time.Now())
		}
	}))

	sort.Strings(scheduled)
	if len(scheduled) == 0 {
		r.log("no job has a schedule, so nothing will run on its own")
	} else {
		r.log("scheduled: %s", strings.Join(scheduled, ", "))
	}
	return c
}

// runAndReport runs one job automatically, writes the one log line its outcome
// is worth, and hands the outcome back. A missing volume, a held-back run and a
// job still running from last time are normal here, not failures.
func (r *Runner) runAndReport(ctx context.Context, key string) (history.Run, error) {
	rec, err := r.RunAutomatically(ctx, key)
	name := r.nameOf(key)
	switch {
	case errors.Is(err, ErrHeldBack), errors.Is(err, ErrHeld):
		r.log("%s: %v", name, err)
	case errors.Is(err, ErrNotEnoughSpace):
		r.log("%s did not start: %v", name, err)
	case errors.Is(err, ErrVolumeMissing), errors.Is(err, ErrWithdrawn):
		r.log("%s: %v", name, err)
	case errors.Is(err, ErrRunningElsewhere):
		r.log("%s: %v, skipping this turn", name, err)
	case errors.Is(err, ErrAlreadyRunning):
		r.log("%s is still running from last time, skipping this turn", name)
	case rec.Stopped:
		r.log("%s: stopped before it finished", name)
	case err != nil:
		r.log("%s failed: %v", name, err)
	case rec.Changed():
		r.log("%s: %d copied, %d moved, %d %s, %d conflicts in %s",
			name, rec.Copied, rec.Moved, rec.Trashed, removed(rec), rec.Conflicts,
			rec.Finished.Sub(rec.Started).Round(time.Millisecond))
	default:
		r.log("%s: nothing to do", name)
	}
	return rec, err
}

// runAtStart runs the jobs set to run at every start, and those set to run
// when due that are, one at a time in file order. It runs them in a goroutine
// so Serve can answer reloads while the first sync takes minutes. The channel
// closes once the pass is over, messages about its runs included.
func (r *Runner) runAtStart(ctx context.Context) <-chan struct{} {
	over := make(chan struct{})
	if r.noStartRuns {
		close(over)
		return over
	}
	go func() {
		defer close(over)
		if r.startReady != nil {
			select {
			case <-r.startReady:
			case <-ctx.Done():
				return
			}
		}
		cfg := r.config()
		now := time.Now()
		var due, names []string
		for _, j := range cfg.Jobs {
			always := j.RunAtStart == job.AtStartAlways && cfg.RunsOnItsOwn(j)
			if always || j.RunAtStart == job.AtStartWhenDue && r.owed(ctx, j, now) {
				due = append(due, j.Key())
				names = append(names, j.Name)
			}
		}
		if len(due) == 0 {
			return
		}
		r.log("running at start: %s", strings.Join(names, ", "))
		for _, key := range due {
			if ctx.Err() != nil {
				return
			}
			r.runAndReport(ctx, key)
		}
	}()
	return over
}

// HoldStartRuns makes the runs at start wait until ready is closed, since a
// phone says whether it is charging and which network it is on only once the
// engine listens. Call it before Serve.
func (r *Runner) HoldStartRuns(ready <-chan struct{}) { r.startReady = ready }

// SkipStartRuns leaves out the runs at start, for a start whose caller runs
// the due jobs itself, as a phone's wake-up does. Call it before Serve.
func (r *Runner) SkipStartRuns() { r.noStartRuns = true }

// stopCron waits for the runs the clock started to wind down after a shutdown
// cancelled them, so each one is still recorded.
func (r *Runner) stopCron(c *cron.Cron) {
	stopped := c.Stop()
	select {
	case <-stopped.Done():
	case <-time.After(2 * time.Minute):
		r.log("a job was still running after two minutes, stopping anyway")
	}
}

// Reload swaps in a new configuration and rebuilds the schedules and watchers.
// When a rebuild is already pending the signal is dropped, since that rebuild
// reads the new configuration anyway. The run log stays where it was opened
// until the next start. A run whose job is gone from the new configuration is
// stopped, since nothing would list it any more to stop it by hand. So is the
// run of a job this configuration pauses: somebody who presses Pause expects
// the copying to stop. A paused job started by hand runs on through later
// saves, and a renamed job runs on under its new name.
func (r *Runner) Reload(cfg *job.Config) {
	note, incomplete := dispatcher(cfg)
	for _, name := range incomplete {
		r.log("the notification channel %s is switched on but not complete, so it sends nothing", name)
	}
	r.mu.Lock()
	was := r.cfg
	r.cfg = cfg
	r.note = note
	type stopping struct {
		name, why string
		stop      context.CancelCauseFunc
	}
	var stops []stopping
	for key, stop := range r.inflight {
		now, ok := cfg.Find(key)
		before, _ := was.Find(key)
		switch {
		case !ok:
			stops = append(stops, stopping{before.Name, history.StoppedRemoved, stop})
		case now.Disabled && !before.Disabled:
			stops = append(stops, stopping{now.Name, history.StoppedPaused, stop})
		}
	}
	// It goes on within a minute if this configuration still wants it.
	if r.checking != nil {
		r.checking.stop()
	}
	r.mu.Unlock()
	for _, s := range stops {
		r.log("%s: stopping, the job was %s", s.name, s.why)
		s.stop(stoppedBy(s.why))
	}
	r.relabel(cfg)
	// The limit lives in rclone's process-wide token bucket, which nothing
	// else reads again. A limit that does not apply is logged: the file holds
	// it either way.
	if cfg.BwLimit != was.BwLimit {
		if err := engine.ApplyBwLimit(context.Background(), cfg.BwLimit); err != nil {
			r.log("could not apply the bandwidth limit: %v", err)
		}
	}
	switch {
	case cfg.PauseAutomatic && !was.PauseAutomatic:
		r.log("automatic runs are paused, jobs only run when started by hand")
	case !cfg.PauseAutomatic && was.PauseAutomatic:
		r.log("automatic runs are back on")
	}
	// A raised limit lets waiting runs start.
	r.slots.wake()
	select {
	case r.reload <- struct{}{}:
	default:
	}
}

// FreshConfig is the configuration in force, read again first when a file in
// its lists folder changed since it was read, since those files are edited by
// hand and nothing else would tell the engine.
func (r *Runner) FreshConfig() (*job.Config, error) {
	cfg := r.config()
	if !cfg.ListsChanged() {
		return cfg, nil
	}
	next, err := job.Load(cfg.Path())
	if err != nil {
		return nil, err
	}
	r.Reload(next)
	return next, nil
}

// Config returns the configuration currently in force.
func (r *Runner) Config() *job.Config { return r.config() }

func (r *Runner) config() *job.Config {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.cfg
}

// MovingTick is how often the files in the air are published: often enough
// that a bar moves smoothly. A missed frame costs nothing, since the next one
// says where things are.
const MovingTick = 500 * time.Millisecond

// MovingRepeat is how long a frame that has not changed waits before it goes
// out again. Between two chunks of an upload nothing changes for seconds, and a
// screen that connected meanwhile, or missed a frame, would wait that long.
const MovingRepeat = 2 * time.Second

// MovingBusy is how many finished steps in one tick mean rclone is not asked
// what is in flight. RemoteStats takes the lock every transfer takes, and
// reading it twice a second made a 600-file job take 25.6 seconds instead of
// 9.0. Files finishing that fast are done before a bar could move anyway.
const MovingBusy = 8

// watchMoving publishes what rclone has in the air until the returned function
// is called. It runs its own ticker because a large file finishes no steps for
// seconds at a time. A frame the same as the last is held back, see lastFrame,
// and the reading is skipped while many steps finish in one tick; see
// MovingBusy.
func (r *Runner) watchMoving(ctx context.Context, j job.Job, right rclonefs.Fs, steps *stepCount) func() {
	done := make(chan struct{})
	go func() {
		tick := time.NewTicker(MovingTick)
		defer tick.Stop()
		var sent lastFrame
		send := func(at time.Time, moving []engine.Moving, rate int, speed int64, share float64) {
			if sent.due(at, moving, rate, speed) {
				r.publish(Event{Job: j.Name, JobID: j.Key(), Phase: "moving", Moving: moving, Rate: rate, Speed: speed, Share: share})
			}
		}
		since := time.Now()
		var gauge speedometer
		gauge.read(since, engine.Transferred(ctx))
		for {
			select {
			case <-done:
				// One last empty frame clears the rows on the screen.
				if !sent.empty() {
					r.publish(Event{Job: j.Name, JobID: j.Key(), Phase: "moving", Moving: []engine.Moving{}})
				}
				return
			case <-ctx.Done():
				return
			case <-tick.C:
				now := time.Now()
				elapsed := now.Sub(since)
				since = now
				speed := gauge.read(now, engine.Transferred(ctx))
				count, files := steps.takeAndReset()
				if count >= MovingBusy {
					// The rows are cleared and the rate goes out instead, so
					// the empty space does not read as a stall.
					send(now, nil, perSecond(files, elapsed), speed, 0)
					continue
				}
				// Read first, or a file that lands in between would count
				// twice.
				done, total := r.stepsDone(j.Key())
				moving := engine.InFlight(ctx, right)
				send(now, moving, 0, speed, shareDone(done, total, moving))
			}
		}
	}()
	return func() { close(done) }
}

// unchecked is the most a file in the air counts for, since its step is done
// only once the copy has been checked.
const unchecked = 0.99

// shareDone is how much of a run's plan is done, from 0 to 1, each file in the
// air counted by the bytes already across. The copy a conflict sets aside is
// left out, since its step has the winner still to send.
func shareDone(done, total int, moving []engine.Moving) float64 {
	if total == 0 {
		return 0
	}
	steps := float64(done)
	for _, m := range moving {
		if _, aside := apply.ParseSetAside(m.Path); m.Size > 0 && !aside {
			steps += min(float64(m.Bytes)/float64(m.Size), unchecked)
		}
	}
	return min(steps/float64(total), 1)
}

// lastFrame is the last frame of what is in the air that went out.
type lastFrame struct {
	at     time.Time
	moving []engine.Moving
	rate   int
	speed  int64
}

// due says whether a frame goes out, and remembers it when it does. A frame
// the same as the last waits for MovingRepeat, and one with nothing in it does
// not go out again at all.
func (f *lastFrame) due(at time.Time, moving []engine.Moving, rate int, speed int64) bool {
	if sameMoving(f.moving, moving) && rate == f.rate && speed == f.speed {
		if f.empty() || at.Sub(f.at) < MovingRepeat {
			return false
		}
	}
	*f = lastFrame{at, moving, rate, speed}
	return true
}

func (f *lastFrame) empty() bool {
	return len(f.moving) == 0 && f.rate == 0 && f.speed == 0
}

// stepCount is how many pieces of work finished since it was last read,
// written by the workers and read by the ticker. n counts every step and
// decides whether rclone is asked at all; files counts only what moved bytes,
// which is the rate a person reads.
type stepCount struct {
	mu    sync.Mutex
	n     int
	files int
}

// add counts one finished step of the given kind.
func (s *stepCount) add(kind string) {
	s.mu.Lock()
	s.n++
	if kind == "copy" || kind == "move" {
		s.files++
	}
	s.mu.Unlock()
}

// takeAndReset returns the steps and the file transfers since the last read,
// and empties both.
func (s *stepCount) takeAndReset() (int, int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	n, files := s.n, s.files
	s.n, s.files = 0, 0
	return n, files
}

// perSecond turns a count over a measured span into a rate. The span is
// measured because a phone under load delivers a tick late; it is not positive
// when the clock steps backwards.
func perSecond(count int, over time.Duration) int {
	if count <= 0 || over <= 0 {
		return 0
	}
	return int(float64(count)/over.Seconds() + 0.5)
}

// speedSpan is how far back the transfer speed looks: long enough to hold a
// few of the chunks a cloud upload sends at a time and the pause between two
// files, short enough to follow the line when it changes.
const speedSpan = 10 * time.Second

// speedometer turns rclone's running count of bytes into bytes a second. The
// count includes the files still in the air and never misses one that finished
// between two readings, which adding up the rows of each frame would.
//
// A backend that reads a whole chunk before it sends it, as Google Drive does
// with 8 MiB, makes the count climb in steps seconds apart. A fixed window
// reads nothing between two steps and too much right after one, so the speed
// is measured from step to step instead.
type speedometer struct {
	// start is the first reading, and count the latest.
	start byteCount
	count int64
	// steps are the readings at which the count went up, those of the last
	// speedSpan and at least the last two.
	steps []byteCount
}

type byteCount struct {
	at    time.Time
	bytes int64
}

// read takes the count at one moment and returns the speed up to it.
func (s *speedometer) read(at time.Time, bytes int64) int64 {
	switch {
	case s.start.at.IsZero() || bytes < s.count:
		// A count that went down was reset, and the steps before it measure
		// something else.
		s.start, s.steps = byteCount{at, bytes}, s.steps[:0]
	case bytes > s.count:
		s.steps = append(s.steps, byteCount{at, bytes})
	}
	s.count = bytes
	for len(s.steps) > 2 && at.Sub(s.steps[0].at) > speedSpan {
		s.steps = s.steps[1:]
	}

	if len(s.steps) == 0 {
		return 0
	}
	last := s.steps[len(s.steps)-1]
	quiet := at.Sub(last.at)
	if len(s.steps) == 1 {
		// One step says how much moved but not how often, so it is spread
		// over everything seen.
		over := at.Sub(s.start.at)
		if quiet > speedSpan || over <= 0 {
			return 0
		}
		return int64(float64(bytes-s.start.bytes)/over.Seconds() + 0.5)
	}

	first := s.steps[0]
	between := last.at.Sub(first.at)
	gap := between / time.Duration(len(s.steps)-1)
	// A wait longer than the steps' own rhythm is the line slowing down, and
	// one much longer is a stall.
	over := between + max(0, quiet-gap)
	if quiet > max(speedSpan, 2*gap) || over <= 0 {
		return 0
	}
	return int64(float64(last.bytes-first.bytes)/over.Seconds() + 0.5)
}

// sameMoving says whether two readings, byte counts included, would draw the
// same rows.
func sameMoving(a, b []engine.Moving) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

// Event is something worth telling a watching screen about.
type Event struct {
	// Job is the name the job goes by when the event goes out, and JobID the
	// id it keeps; a screen that follows a run across a rename goes by the id.
	Job   string       `json:"job"`
	JobID string       `json:"jobId,omitempty"`
	Phase string       `json:"phase"` // "started", "progress", "moving", "finished", "anomaly", "previewing", "previewed", "device" or "check"
	Run   *history.Run `json:"run,omitempty"`
	Error string       `json:"error,omitempty"`

	// Held is set on a "finished" event whose run a safety brake refused,
	// which a screen shows as a finding and not as a failure. An "anomaly"
	// event says the findings changed; Told is the id of one that is new and
	// worth a notification.
	Held bool   `json:"held,omitempty"`
	Told string `json:"told,omitempty"`

	// Filled on a progress event. Total is known before the first byte moves,
	// because the plan is built first.
	Done  int    `json:"done,omitempty"`
	Total int    `json:"total,omitempty"`
	Kind  string `json:"kind,omitempty"`
	Path  string `json:"path,omitempty"`
	// Side is where the work lands, or the side being read. Empty for a step
	// that touches neither side, such as writing a record.
	Side string `json:"side,omitempty"`
	// Note is what the step's line in the log says beyond its kind, such as a
	// copy that replaced a file; see apply.Entry.Note.
	Note string `json:"note,omitempty"`

	// Stage is set on progress while the job is still being read and no plan
	// exists; a client that does not know it shows the counts alone. Guess
	// says Total is the last run's count rather than this run's. A preview
	// reads the job the same way and sends its stages as "previewing".
	Stage string `json:"stage,omitempty"`
	Guess bool   `json:"guess,omitempty"`

	// Moving is what is in the air right now, on a "moving" event; rclone runs
	// several transfers at once. An empty list means the rows are gone, and
	// omitempty sends it as a frame with no moving field, which a reader takes
	// as empty.
	Moving []engine.Moving `json:"moving,omitempty"`

	// Rate is file transfers a second, on a "moving" frame that carries no
	// rows because too much is moving to read. It tells that apart from
	// nothing moving.
	Rate int `json:"rate,omitempty"`

	// Speed is the bytes a second the run moves, on every "moving" frame,
	// read from rclone's accounting. It is zero, and left out, while nothing
	// moves.
	Speed int64 `json:"speed,omitempty"`

	// Share is how much of the run's plan is done, from 0 to 1, on every
	// "progress" and "moving" event once the plan exists; see shareDone. It
	// never falls while that plan runs.
	Share float64 `json:"share,omitempty"`
}

// Key is the key of the job the event is about.
func (e Event) Key() string { return jobid.Key(e.JobID, e.Job) }

// progressFor turns the apply stage's reports into events on the stream. Every
// step is published; publish drops a send that would block.
type progressFor struct {
	runner *Runner
	job    job.Job
	// steps counts what finishes, for the in-flight ticker. It may be nil.
	steps *stepCount
	// live takes every line the run writes, so the log shows it at once. It
	// may be nil.
	live *history.Live
}

func (p progressFor) Starting(total int) {
	p.runner.publish(Event{Job: p.job.Name, JobID: p.job.Key(), Phase: "progress", Done: 0, Total: total})
}

func (p progressFor) Did(kind, path, side, note string, done, total int) {
	if p.steps != nil {
		p.steps.add(kind)
	}
	p.runner.publish(Event{Job: p.job.Name, JobID: p.job.Key(), Phase: "progress", Done: done, Total: total, Kind: kind, Path: path, Side: side, Note: note})
}

// Logged hands one line of the run's list to the log of runs still going.
func (p progressFor) Logged(e apply.Entry) {
	if p.live != nil {
		p.live.Add(history.Entry{Kind: e.Kind, Side: e.Side, Path: e.Path, Note: e.Note, Size: e.Size, Code: e.Code, Vars: e.Vars})
	}
}

// readingEvery is how often a reading stage may report. A local listing
// reports every directory and a comparison every file.
const readingEvery = 250 * time.Millisecond

// readingFor passes the reading stages on to the stream, before the plan
// exists and the apply stage takes over, and logs how the listing and the
// comparison went.
type readingFor struct {
	runner *Runner
	job    job.Job
	// live takes the run's own lines about its listing and comparison. It may
	// be nil.
	live *history.Live
	// preview is set when the reading is for a preview, which no screen may
	// take for a run and which leaves the logs alone.
	preview bool

	mu    sync.Mutex
	last  time.Time
	stage scan.Reading
	// held is the newest reading that came too soon after the last one sent.
	// It goes out when its turn comes, or a file that takes minutes to read
	// would leave the stream on the file before it.
	held    *scan.Reading
	timer   *time.Timer
	stopped bool

	listing map[string]time.Time // when each side's listing began
	began   time.Time
	summed  int
	// summing is the file being read for a checksum, since summingFrom. Its
	// line is written once the comparison moves on, which for a pair read on
	// both sides is after the second.
	summing     string
	summingFrom time.Time
	read        int
}

func (w *readingFor) report(r scan.Reading) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.stopped {
		return
	}
	end := r.Stage == scan.StageCompare && r.Done == r.Total && r.Path == ""
	if !w.preview {
		w.logList(r)
		w.logCompare(r, end)
	}
	now := time.Now()
	same := r.Stage == w.stage.Stage && r.Side == w.stage.Side
	if same && !end && now.Sub(w.last) < readingEvery {
		w.held = &r
		if w.timer == nil {
			w.timer = time.AfterFunc(readingEvery-now.Sub(w.last), w.sendHeld)
		}
		return
	}
	w.send(r, now)
}

// logList writes how many files a side held and how long listing it took,
// once the listing is through. A listing that failed has no line; the run's
// error says why.
func (w *readingFor) logList(r scan.Reading) {
	if r.Stage != scan.StageList {
		return
	}
	if w.listing == nil {
		w.listing = map[string]time.Time{}
	}
	began, ok := w.listing[r.Side]
	if !ok {
		began = time.Now()
		w.listing[r.Side] = began
	}
	if r.Listed {
		took := time.Since(began)
		w.note(history.ListKind, r.Side, "", plan.Because("listed", "side", r.Side, "files", strconv.Itoa(r.Done), "period", period(took), "seconds", seconds(took)))
	}
}

// logCompare logs the start and end of the comparison, with the first file it
// reads for a checksum in the engine's log and every such file in the run's.
// end is whether r ends it.
func (w *readingFor) logCompare(r scan.Reading, end bool) {
	if r.Stage != scan.StageCompare {
		return
	}
	name := w.job.Name
	now := time.Now()
	if w.began.IsZero() {
		w.began = now
		if !end {
			w.runner.log("%s: comparing %d files", name, r.Total)
			w.note(history.CompareKind, "", "", plan.Because("comparing", "files", strconv.Itoa(r.Total)))
		}
	}
	if w.summing != "" && (!r.Summing || r.Path != w.summing) {
		took := now.Sub(w.summingFrom)
		w.note(history.CompareKind, "", w.summing, plan.Because("checksumRead", "period", period(took), "seconds", seconds(took)))
		w.summing = ""
	}
	if r.Summing {
		if w.summed == 0 {
			w.runner.log("%s: reading %s to its end for a checksum, since size and time do not settle it", name, r.Path)
		}
		w.summed++
		if w.summing == "" {
			w.summing, w.summingFrom = r.Path, now
			w.read++
		}
	}
	if end {
		took := now.Sub(w.began)
		if w.summed > 0 {
			w.runner.log("%s: compared %d files in %s, %d checksums read", name, r.Total, took.Round(time.Millisecond), w.summed)
		} else {
			w.runner.log("%s: compared %d files in %s", name, r.Total, took.Round(time.Millisecond))
		}
		w.note(history.CompareKind, "", "", plan.Because("compared", "checksums", strconv.Itoa(w.read), "period", period(took), "seconds", seconds(took)))
	}
}

// note writes a line about the run itself into its log.
func (w *readingFor) note(kind, side, path string, why plan.Reason) {
	if w.live != nil {
		w.live.Add(history.Entry{Kind: kind, Side: side, Path: path, Note: why.String(), Code: why.Code, Vars: why.Vars})
	}
}

// period is a length of time as the English note gives it, and seconds as an
// interface words it in its reader's language, both to a tenth of a second.
func period(d time.Duration) string { return d.Round(100 * time.Millisecond).String() }

func seconds(d time.Duration) string { return strconv.FormatFloat(d.Seconds(), 'f', 1, 64) }

func (w *readingFor) sendHeld() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.timer = nil
	if w.held != nil && !w.stopped {
		w.send(*w.held, time.Now())
	}
}

// send publishes r. It is called with mu held, so a held reading cannot
// overtake a newer one.
func (w *readingFor) send(r scan.Reading, now time.Time) {
	w.last, w.stage, w.held = now, r, nil
	phase := "progress"
	if w.preview {
		phase = "previewing"
	}
	w.runner.publish(Event{Job: w.job.Name, JobID: w.job.Key(), Phase: phase, Stage: string(r.Stage), Side: r.Side, Done: r.Done, Total: r.Total, Guess: r.Guess, Path: r.Path})
}

// stop drops what is held back, since once the run is over a late reading
// would put a bar back on a job that has finished.
func (w *readingFor) stop() {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.stopped = true
	w.held = nil
	if w.timer != nil {
		w.timer.Stop()
		w.timer = nil
	}
}

// Subscribe returns a channel of events and the function that stops it. A send
// that would block is dropped, so a browser tab that stopped reading can never
// hold up a transfer.
func (r *Runner) Subscribe() (<-chan Event, func()) {
	ch := make(chan Event, 32)
	r.mu.Lock()
	if r.subs == nil {
		r.subs = map[chan Event]struct{}{}
	}
	r.subs[ch] = struct{}{}
	r.mu.Unlock()

	return ch, func() {
		r.mu.Lock()
		defer r.mu.Unlock()
		if _, live := r.subs[ch]; live {
			delete(r.subs, ch)
			close(ch)
		}
	}
}

// TellDeviceChanged has the open screens read the jobs again, since the
// device's network and power decide which of them are held.
func (r *Runner) TellDeviceChanged() { r.publish(Event{Phase: "device"}) }

func (r *Runner) publish(ev Event) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.publishLocked(ev)
}

func (r *Runner) publishLocked(ev Event) {
	// A run goes on through a rename, and what it tells goes out under the
	// name the job has now.
	if j, ok := r.cfg.Find(ev.JobID); ev.JobID != "" && ok {
		ev.Job = j.Name
	}
	r.track(&ev)
	for ch := range r.subs {
		select {
		case ch <- ev:
		default:
		}
	}
}

// Working is one run in progress. Total is the steps of its plan, zero while
// the sides are still being read.
type Working struct {
	Job     string
	JobID   string
	Started time.Time
	Done    int
	Total   int
	// Reading is how far reading the sides has got, as the run's last
	// progress event said. It has no Stage once the plan exists.
	Reading scan.Reading
	// Speed is the bytes a second the run moves, from its last "moving"
	// event.
	Speed int64
	// Share is as on an Event.
	Share float64
}

// Key is the key of the job the run belongs to.
func (w Working) Key() string { return jobid.Key(w.JobID, w.Job) }

// track keeps going in step with the events of a run and gives ev the run's
// share, which holds while a transfer that starts over catches up. r.mu is held.
func (r *Runner) track(ev *Event) {
	switch ev.Phase {
	case "started":
		if r.going == nil {
			r.going = map[string]Working{}
		}
		r.going[ev.Key()] = Working{Job: ev.Job, JobID: ev.Key(), Started: time.Now()}
	case "progress":
		w, ok := r.going[ev.Key()]
		if ok {
			w.Job = ev.Job
			w.Reading = scan.Reading{}
			if ev.Stage == "" {
				w.Done, w.Total = ev.Done, ev.Total
				// An event that names no step begins a plan.
				if ev.Kind == "" {
					w.Share = 0
				}
				w.Share = max(w.Share, shareDone(ev.Done, ev.Total, nil))
			} else {
				w.Reading = scan.Reading{Stage: scan.Stage(ev.Stage), Side: ev.Side, Done: ev.Done, Total: ev.Total, Guess: ev.Guess}
				w.Share = 0
			}
			ev.Share = w.Share
			r.going[ev.Key()] = w
		}
	case "moving":
		if w, ok := r.going[ev.Key()]; ok {
			w.Speed = ev.Speed
			if w.Reading.Stage == "" {
				w.Share = max(w.Share, ev.Share)
			}
			ev.Share = w.Share
			r.going[ev.Key()] = w
		}
	case "finished":
		delete(r.going, ev.Key())
	case "previewing":
		if p := r.previews[ev.Key()]; p != nil {
			p.at = *ev
		}
	}
}

// stepsDone is how many steps of its plan a run has finished, and of how many.
func (r *Runner) stepsDone(key string) (done, total int) {
	r.mu.Lock()
	defer r.mu.Unlock()
	w := r.going[key]
	return w.Done, w.Total
}

// Working lists the runs in progress, the oldest first.
func (r *Runner) Working() []Working {
	r.mu.Lock()
	out := make([]Working, 0, len(r.going))
	for _, w := range r.going {
		if j, ok := r.cfg.Find(w.JobID); ok {
			w.Job = j.Name
		}
		out = append(out, w)
	}
	r.mu.Unlock()
	sort.Slice(out, func(i, j int) bool { return out[i].Started.Before(out[j].Started) })
	return out
}

// Queued reports which of the running jobs still wait for their turn, behind
// as many runs as parallelJobs allows. They have read neither side yet. It and
// Running name each job as it is called at the moment of asking, so a job
// renamed while it runs is listed under its new name.
func (r *Runner) Queued() map[string]bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := map[string]bool{}
	for key := range r.inflight {
		if _, going := r.going[key]; !going {
			out[r.calledLocked(key)] = true
		}
	}
	return out
}

// Running reports which jobs are going right now, waiting for their turn or
// not.
func (r *Runner) Running() map[string]bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make(map[string]bool, len(r.inflight))
	for key := range r.inflight {
		out[r.calledLocked(key)] = true
	}
	return out
}

// calledLocked is what the job with this key is called, for a caller that
// holds r.mu. A job removed while it runs keeps the name its run went by.
func (r *Runner) calledLocked(key string) string {
	if j, ok := r.cfg.Find(key); ok {
		return j.Name
	}
	if w, ok := r.going[key]; ok {
		return w.Job
	}
	return key
}
