package apply

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/accounting"
	"github.com/rclone/rclone/fs/fserrors"
	"github.com/rclone/rclone/fs/operations"
	"github.com/rclone/rclone/fs/rc"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/peerfs"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// KindConnection is the kind of a line about the run's connection to a side
// rather than about a file. Its Code says what happened: connectionLost,
// connectionRetry, connectionBack or connectionGone.
const KindConnection = "connection"

// reconnectLadder is how the pauses before each try at a lost connection
// grow, short enough at first for a phone that walks from one network into
// another.
var reconnectLadder = []time.Duration{
	5 * time.Second, 10 * time.Second, 20 * time.Second, 30 * time.Second, time.Minute,
	2 * time.Minute, 5 * time.Minute, 10 * time.Minute, 20 * time.Minute, 30 * time.Minute, time.Hour,
}

// reconnectFor is the wait of a job that does not set one.
var reconnectFor = plan.DefaultOptions().ReconnectFor

// reconnectWaits splits total into the pause before each try at a lost
// connection. They go up the ladder, but past a minute none takes more than a
// tenth of total, so a connection that comes back is not left waiting long.
func reconnectWaits(total time.Duration) []time.Duration {
	left := cmp.Or(total, reconnectFor)
	longest := max(time.Minute, left/10)
	var waits []time.Duration
	for left > 0 {
		step := reconnectLadder[min(len(waits), len(reconnectLadder)-1)]
		waits = append(waits, min(step, longest, left))
		left -= waits[len(waits)-1]
	}
	return waits
}

// LostError means the connection to a side went and stayed away through every
// try, so the run stopped rather than fail each file in turn.
type LostError struct {
	Side  plan.Side
	Tries int
	Err   error
}

func (e *LostError) Error() string {
	return fmt.Sprintf("the %s side could not be reached: the connection was lost and did not come back after %d tries, so the run stopped: %v", e.Side, e.Tries, e.Err)
}

func (e *LostError) Unwrap() error { return e.Err }

// cutOff reports whether err says a connection did not get through or broke
// off, which says nothing about the file the step was on. names are the files the
// step worked on, whose names the error may quote.
func cutOff(err error, names ...string) bool {
	if err == nil || errors.As(err, new(*LostError)) || fatal(err) {
		return false
	}
	if errors.As(err, new(*stalledError)) {
		return true
	}
	f := failure.OfError(err, names...)
	return f != nil && f.Code == failure.Unreachable
}

// fatal reports whether a backend said that no other file would fare better,
// such as a relay that carries nothing more today.
func fatal(err error) bool {
	var f fserrors.Fataler
	return errors.As(err, &f) && f.Fatal()
}

// link waits out a lost connection for all the workers of a run. The worker
// that loses it first tries its own step again after each pause, and the rest
// hold until it knows, so a run whose network went does not fail every file
// in turn while it is gone.
type link struct {
	mu    sync.Mutex
	down  chan struct{} // closed once the wait in progress is over; nil without one
	over  int           // how many waits have ended
	gone  *LostError
	log   func(Entry)
	waits []time.Duration
}

// hold returns once no lost connection is being waited for, with the error
// that ended the run if it never came back.
func (l *link) hold(ctx context.Context) error {
	l.mu.Lock()
	down := l.down
	l.mu.Unlock()
	if down != nil {
		select {
		case <-down:
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.gone != nil {
		return l.gone
	}
	return nil
}

// ended is how many waits for a lost connection are over.
func (l *link) ended() int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.over
}

// recover takes a step that lost the connection to side with err, and returns
// what the step comes to once the connection is back, or a *LostError once it
// stayed away. after is how many waits had ended when the step began: if more
// have by now, err belongs to an outage that is over, and the step is tried
// again right away.
func (l *link) recover(ctx context.Context, side plan.Side, after int, err error, step func(context.Context) error, names ...string) error {
	ctx = once(ctx)
	l.mu.Lock()
	if l.gone != nil || l.down != nil || l.over != after {
		l.mu.Unlock()
		if err := l.hold(ctx); err != nil {
			return err
		}
		return step(ctx)
	}
	down := make(chan struct{})
	l.down = down
	l.mu.Unlock()

	var gone *LostError
	defer func() {
		l.mu.Lock()
		l.down, l.gone = nil, gone
		l.over++
		l.mu.Unlock()
		close(down)
	}()
	tries := strconv.Itoa(len(l.waits))
	l.say(side, plan.Because("connectionLost", "error", err.Error()))
	for i, wait := range l.waits {
		l.say(side, plan.Because("connectionRetry", "period", wait.String(), "seconds", strconv.Itoa(int(wait.Seconds())),
			"attempt", strconv.Itoa(i+1), "attempts", tries))
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(wait):
		}
		err = step(ctx)
		if ctx.Err() != nil {
			return err
		}
		if !cutOff(err, names...) {
			l.say(side, plan.Because("connectionBack"))
			return err
		}
	}
	gone = &LostError{Side: side, Tries: len(l.waits), Err: err}
	l.say(side, plan.Because("connectionGone", "attempts", tries))
	return gone
}

func (l *link) say(side plan.Side, r plan.Reason) {
	if l.log != nil {
		l.log(Entry{Kind: KindConnection, Side: side.String(), Note: r.String(), Code: r.Code, Vars: r.Vars})
	}
}

// cutFrom names the side, of those a step talks to, whose connection it
// lost. A folder on this machine is never the one. Of two sides across a
// network it is the first that no longer answers, since the error of a copy
// does not say whether the reading or the writing end broke.
func (e Ends) cutFrom(ctx context.Context, sides ...plan.Side) plan.Side {
	var across []plan.Side
	for _, s := range sides {
		if _, local := LocalPath(e.side(s), ""); !local {
			across = append(across, s)
		}
	}
	if len(across) == 0 {
		return sides[len(sides)-1]
	}
	for _, s := range across[:len(across)-1] {
		if _, err := e.side(s).NewObject(ctx, scan.MetaDir); cutOff(err) {
			return s
		}
	}
	return across[len(across)-1]
}

// reaches lists the sides an action talks to, its source before its
// destination.
func reaches(act plan.Action) []plan.Side {
	if act.Kind == plan.Copy || act.Kind == plan.Relocate {
		return []plan.Side{act.Src, act.Dst}
	}
	return []plan.Side{act.Dst}
}

// files lists the names an action has for its file.
func files(act plan.Action) []string {
	return slices.DeleteFunc([]string{act.Path, act.SrcPath, act.DstPath, act.OldDstPath}, func(name string) bool { return name == "" })
}

// steady runs step, and while it lost the connection to one of the sides it
// talks to, makes it again after each of the link's waits. The step's progress
// goes along from try to try. names are the files the step works on.
func (t *tally) steady(ctx context.Context, ends Ends, sides []plan.Side, step func(context.Context) error, names ...string) error {
	ctx = context.WithValue(ctx, progressKey{}, &progress{})
	var after int
	try := func(ctx context.Context) error {
		after = t.link.ended()
		return step(ctx)
	}
	err := try(ctx)
	for cutOff(err, names...) && ctx.Err() == nil {
		err = t.link.recover(ctx, ends.cutFrom(ctx, sides...), after, err, try, names...)
	}
	return err
}

// progress is how far a step got over its tries, so a try made once the
// connection is back takes up where the last one broke off instead of meeting
// its own work as a change somebody else made.
type progress struct {
	clear       change // the destination's file going aside, into the trash or to its new name
	asideLogged bool   // the run log says where the destination's file went
	landed      bool   // the step's copy or rename went through and was counted
	discard     change // a moved file leaving its source
	discarded   bool
	compared    bool // the two files of an unproven pair were read
	differs     bool // and do not hold the same
}

type progressKey struct{}

func progressOf(ctx context.Context) *progress {
	if p, ok := ctx.Value(progressKey{}).(*progress); ok {
		return p
	}
	return &progress{}
}

// change is a change that takes a file away from where it was. A lost
// connection can take its answer after the change went through.
type change struct{ tried bool }

// made reports whether an earlier try of the change went through: it was
// tried, and the file is no longer at remote.
func (c *change) made(ctx context.Context, f fs.Fs, remote string) bool {
	if !c.tried {
		return false
	}
	_, err := f.NewObject(ctx, remote)
	return errors.Is(err, fs.ErrorObjectNotFound)
}

// onceKey marks a step that is tried again after a lost connection, which the
// link already paces, so retrying makes one attempt only.
type onceKey struct{}

func once(ctx context.Context) context.Context { return context.WithValue(ctx, onceKey{}, true) }

func tryingOnce(ctx context.Context) bool {
	v, _ := ctx.Value(onceKey{}).(bool)
	return v
}

// stallAfter is how long a transfer may move no bytes before its connection is
// taken for dead. A connection that died without a word, as when a phone's
// network drops, otherwise holds the file for rclone's idle timeout of five
// minutes, and for longer while the system keeps resending.
var stallAfter = time.Minute

// stalledError means a transfer moved nothing for stallAfter and was given up.
type stalledError struct {
	Path  string
	After time.Duration
}

func (e *stalledError) Error() string {
	return fmt.Sprintf("the connection stalled: nothing of %q moved for %s", e.Path, e.After)
}

// watched runs send with a watch on the transfer of remote: once rclone counts
// no bytes of it for stallAfter, send's context is cancelled and the copy is
// left behind, as detach.Until leaves work that does not hear a stop. Only a
// transfer under way is watched, since rclone compares a file before and after
// it moves and an SFTP host takes minutes over the checksum of a film, and
// neither is one waiting for its turn at a paired device. A copy within one
// remote may run on the server and count no bytes, so it is not watched, and
// neither is one to a destination that uploads in chunks.
func watched(ctx context.Context, dst, src fs.Fs, remote string, send func(context.Context) error) error {
	if operations.SameConfig(dst, src) || !streams(dst) {
		return send(ctx)
	}
	ctx, cancel := context.WithCancelCause(ctx)
	defer cancel(nil)
	var waiting atomic.Int32
	ctx = peerfs.WithTurns(ctx, func(on bool) {
		if on {
			waiting.Add(1)
		} else {
			waiting.Add(-1)
		}
	})
	done := make(chan struct{})
	defer close(done)
	stall := stallAfter
	go func() {
		tick := time.NewTicker(stall / 6)
		defer tick.Stop()
		last, since := int64(-1), time.Now()
		for {
			select {
			case <-done:
				return
			case now := <-tick.C:
				bytes, size, moving := transferring(ctx, remote)
				if !moving || waiting.Load() > 0 || bytes != last || size >= 0 && bytes >= size {
					last, since = bytes, now
					continue
				}
				if now.Sub(since) >= stall {
					cancel(&stalledError{Path: remote, After: stall})
					return
				}
			}
		}
	}()
	err := send(ctx)
	var stalled *stalledError
	if err != nil && errors.As(context.Cause(ctx), &stalled) {
		return stalled
	}
	return err
}

// streaming are the backends that send what they read as they read it, so a
// count that stands still means nothing moves on the wire.
var streaming = map[string]bool{"local": true, "sftp": true, "ftp": true, "smb": true, peerfs.Name: true}

// streams reports whether a transfer to f may be watched. Backends that upload
// in chunks, such as Drive, OneDrive, Dropbox, B2 and S3, count a chunk once
// it is buffered and then send it for as long as a slow line takes, so they
// are left to rclone's own idle timeout.
func streams(f fs.Fs) bool {
	name, _, _ := strings.Cut(f.Name(), "{")
	if kind, ok := fs.ConfigMap("", nil, name, nil).Get("type"); ok {
		name = kind
	}
	return streaming[name]
}

// transferring finds the transfer of remote among the run's, as rclone's
// accounting names it after the source, and how far it got.
func transferring(ctx context.Context, remote string) (bytes, size int64, ok bool) {
	stats := accounting.Stats(ctx)
	if stats == nil {
		return 0, 0, false
	}
	raw, err := stats.RemoteStats(false)
	if err != nil {
		return 0, 0, false
	}
	list, _ := raw["transferring"].([]rc.Params)
	for _, entry := range list {
		if name, _ := entry["name"].(string); name != remote {
			continue
		}
		return number(entry["bytes"]), number(entry["size"]), true
	}
	return 0, 0, false
}

// number reads a count out of rclone's accounting, whatever number type it
// holds the count in.
func number(v any) int64 {
	switch n := v.(type) {
	case int64:
		return n
	case int:
		return int64(n)
	case float64:
		return int64(n)
	}
	return 0
}
