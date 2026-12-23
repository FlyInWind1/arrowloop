package apply

import (
	"bytes"
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/group"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/accounting"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
	"github.com/rclone/rclone/fs/fserrors"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/peerfs"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// flaky is a destination across a network that goes away, an SFTP host unless
// kind names another backend. While it is down it answers nothing. A stalled
// upload takes its first bytes and then nothing more, as a connection that
// died without a word, and only lets go once it is given up. With holds set,
// an upload reads its first chunk and then takes that long to send it before
// it reads on, as a backend that uploads in chunks does. With cut set, as many
// uploads under that name as drops says break off before they get anywhere.
type flaky struct {
	rclonefs.Fs
	kind   string
	down   atomic.Bool
	stalls atomic.Int32
	puts   atomic.Int32
	refuse error
	holds  time.Duration
	cut    string
	drops  atomic.Int32
}

var errNoNetwork = errors.New("dial tcp 192.0.2.7:22: connect: network is unreachable")

func (f *flaky) Name() string { return cmp.Or(f.kind, "sftp") }

func (f *flaky) Features() *rclonefs.Features {
	ft := *f.Fs.Features()
	ft.Copy, ft.Move = nil, nil
	return &ft
}

func (f *flaky) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	if f.down.Load() {
		return nil, errNoNetwork
	}
	return f.Fs.NewObject(ctx, remote)
}

func (f *flaky) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	if f.down.Load() {
		return nil, errNoNetwork
	}
	return f.Fs.List(ctx, dir)
}

func (f *flaky) Mkdir(ctx context.Context, dir string) error {
	if f.down.Load() {
		return errNoNetwork
	}
	return f.Fs.Mkdir(ctx, dir)
}

func (f *flaky) Put(ctx context.Context, in io.Reader, src rclonefs.ObjectInfo, options ...rclonefs.OpenOption) (rclonefs.Object, error) {
	f.puts.Add(1)
	switch {
	case f.refuse != nil:
		return nil, f.refuse
	case f.down.Load():
		return nil, errNoNetwork
	case f.cut != "" && strings.HasPrefix(src.Remote(), f.cut) && f.drops.Add(-1) >= 0:
		return nil, errNoNetwork
	case f.stalls.Add(-1) >= 0:
		_, _ = io.CopyN(io.Discard, in, 4)
		<-ctx.Done()
		return nil, ctx.Err()
	case f.holds > 0:
		chunk := make([]byte, src.Size()/2)
		if _, err := io.ReadFull(in, chunk); err != nil {
			return nil, err
		}
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(f.holds):
		}
		in = io.MultiReader(bytes.NewReader(chunk), in)
	}
	return f.Fs.Put(ctx, in, src, options...)
}

// quickly shortens every wait the run makes for a connection, so a test of an
// outage takes moments. A stall keeps seconds, since a busy machine may take
// hundreds of milliseconds over a small file.
func quickly(t *testing.T) {
	t.Helper()
	was := struct {
		stall  time.Duration
		pause  time.Duration
		ladder []time.Duration
		total  time.Duration
	}{stallAfter, retryPause, reconnectLadder, reconnectFor}
	stallAfter, retryPause = 3*time.Second, time.Millisecond
	reconnectLadder = slices.Repeat([]time.Duration{10 * time.Millisecond}, len(was.ladder))
	reconnectFor = 60 * time.Millisecond
	t.Cleanup(func() {
		stallAfter, retryPause, reconnectLadder, reconnectFor = was.stall, was.pause, was.ladder, was.total
	})
}

// films writes n files on the left and the plan that copies them right.
func (j *copyJob) films(t *testing.T, n int) *plan.Plan {
	t.Helper()
	p := &plan.Plan{}
	for i := range n {
		name := fmt.Sprintf("film-%02d.mkv", i)
		writeAt(t, filepath.Join(j.left, name), strings.Repeat("frame ", 16), j.stamp)
		p.Actions = append(p.Actions, plan.Action{
			Kind: plan.Copy, Path: name, Src: plan.Left, Dst: plan.Right, SrcPath: name, DstPath: name,
			LeftNow: &scan.Entry{Path: name, Size: 96, Mod: j.stamp},
		})
	}
	return p
}

// connection is the run's lines about its connection, by code.
func connection(res Result) []string {
	var codes []string
	for _, e := range res.Entries {
		if e.Kind == KindConnection {
			codes = append(codes, e.Code)
		}
	}
	return codes
}

func skips(res Result) int {
	n := 0
	for _, e := range res.Entries {
		if e.Kind == "skip" {
			n++
		}
	}
	return n
}

// listening flips the network back on once the run says it tries for the
// time given.
type listening struct {
	back  int
	dst   *flaky
	tries int
}

func (l *listening) Starting(int)                                 {}
func (l *listening) Did(string, string, string, string, int, int) {}
func (l *listening) Logged(e Entry) {
	if e.Code == "connectionRetry" {
		l.tries++
		if l.tries == l.back {
			l.dst.down.Store(false)
		}
	}
}

func TestATransferThatStopsMovingIsGivenUpAndSentAgain(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	dst := &flaky{Fs: j.ends.Right}
	dst.stalls.Store(1)
	j.ends.Right = dst
	ctx := accounting.WithStatsGroup(context.Background(), t.Name())

	started := time.Now()
	res, err := j.run(ctx, j.films(t, 1))
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if !j.recorded(t, "film-00.mkv") {
		t.Errorf("the file never arrived: %+v", res.Entries)
	}
	if got := strings.Join(connection(res), " "); got != "connectionLost connectionRetry connectionBack" {
		t.Errorf("the log says %q about the connection", got)
	}
	if waited := time.Since(started); waited > 10*time.Second {
		t.Errorf("took %v to give up a transfer that stopped moving", waited)
	}
}

func TestAnUploadSentInChunksIsNotGivenUpWhileAChunkIsOnItsWay(t *testing.T) {
	quickly(t)
	stallAfter = 300 * time.Millisecond
	j := newCopyJob(t)
	dst := &flaky{Fs: j.ends.Right, kind: "drive", holds: 3 * stallAfter}
	j.ends.Right = dst
	ctx := accounting.WithStatsGroup(context.Background(), t.Name())

	res, err := j.run(ctx, j.films(t, 1))
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if !j.recorded(t, "film-00.mkv") {
		t.Errorf("the file never arrived: %+v", res.Entries)
	}
	if got := connection(res); len(got) != 0 || dst.puts.Load() != 1 {
		t.Errorf("a slow chunk was taken for a lost connection: %v after %d uploads", got, dst.puts.Load())
	}
}

func TestOnlyADestinationThatSendsWhatItReadsIsWatched(t *testing.T) {
	sections := map[string]string{"nas": "sftp", "photos": "drive", "paired": peerfs.Name, "bucket": "s3"}
	for name, kind := range sections {
		config.FileSetValue(name, "type", kind)
	}
	t.Cleanup(func() {
		for name := range sections {
			config.LoadedData().DeleteSection(name)
		}
	})
	j := newCopyJob(t)
	for name, want := range map[string]bool{
		"nas": true, "paired": true, "sftp{4b2e}": true, "ftp": true, "smb": true, "local": true,
		"photos": false, "bucket": false, "onedrive": false, "dropbox{19af}": false, "b2": false,
	} {
		if got := streams(&flaky{Fs: j.ends.Right, kind: name}); got != want {
			t.Errorf("a destination named %q is watched: %v, want %v", name, got, want)
		}
	}
}

func TestARunWaitsForTheConnectionAndCarriesOnOnceItIsBack(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	dst := &flaky{Fs: j.ends.Right}
	dst.down.Store(true)
	j.ends.Right = dst
	watcher := &listening{back: 2, dst: dst}

	res, err := RunWatched(context.Background(), j.ends, j.db, j.films(t, 12), plan.Options{ModWindow: 2 * time.Second, Transfers: 4}, watcher)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if res.Copied != 12 || skips(res) != 0 {
		t.Errorf("copied %d of 12 and left %d for later", res.Copied, skips(res))
	}
	if got := strings.Join(connection(res), " "); got != "connectionLost connectionRetry connectionRetry connectionBack" {
		t.Errorf("the log says %q about the connection", got)
	}
}

func TestAStepThatFailedBeforeTheConnectionCameBackIsTriedAgainAtOnce(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	j.ends.Right = &flaky{Fs: j.ends.Right}
	var codes []string
	run := &tally{link: link{waits: reconnectWaits(0), log: func(e Entry) { codes = append(codes, e.Code) }}}
	drops := func(during func()) func(context.Context) error {
		tries := 0
		return func(context.Context) error {
			if tries++; tries > 1 {
				return nil
			}
			during()
			return errNoNetwork
		}
	}
	steady := func(step func(context.Context) error) {
		t.Helper()
		if err := run.steady(context.Background(), j.ends, []plan.Side{plan.Right}, step); err != nil {
			t.Fatalf("step: %v", err)
		}
	}

	steady(drops(func() { steady(drops(func() {})) }))
	if got := strings.Join(codes, " "); got != "connectionLost connectionRetry connectionBack" {
		t.Errorf("one outage reads %q in the log", got)
	}

	codes = nil
	steady(drops(func() {}))
	if got := strings.Join(codes, " "); got != "connectionLost connectionRetry connectionBack" {
		t.Errorf("a later outage reads %q in the log", got)
	}
}

func TestARunStopsOnceTheConnectionStaysAway(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	dst := &flaky{Fs: j.ends.Right}
	dst.down.Store(true)
	j.ends.Right = dst

	res, err := Run(context.Background(), j.ends, j.db, j.films(t, 20), plan.Options{ModWindow: 2 * time.Second, Transfers: 4})
	var lost *LostError
	if !errors.As(err, &lost) || lost.Side != plan.Right {
		t.Fatalf("run = %v, want the right side lost", err)
	}
	if f := failure.Of(err.Error()); f == nil || f.Code != failure.Unreachable || f.Params["side"] != "right" {
		t.Errorf("%q reads as %+v, want the right side out of reach", err, f)
	}
	if n := skips(res); n != 0 {
		t.Errorf("the run reported %d files as failed, each for the same lost connection", n)
	}
	want := "connectionLost " + strings.Repeat("connectionRetry ", 6) + "connectionGone"
	if got := strings.Join(connection(res), " "); got != want {
		t.Errorf("the log says %q about the connection, want %q", got, want)
	}
}

func TestTheTriesAtALostConnectionFillTheWaitTheJobAllows(t *testing.T) {
	s, m := time.Second, time.Minute
	for _, c := range []struct {
		total time.Duration
		want  []time.Duration
	}{
		{0, []time.Duration{5 * s, 10 * s, 20 * s, 30 * s, m, 55 * s}},
		{3 * m, []time.Duration{5 * s, 10 * s, 20 * s, 30 * s, m, 55 * s}},
		{5 * s, []time.Duration{5 * s}},
		{40 * s, []time.Duration{5 * s, 10 * s, 20 * s, 5 * s}},
		{30 * m, []time.Duration{5 * s, 10 * s, 20 * s, 30 * s, m, 2 * m, 3 * m, 3 * m, 3 * m, 3 * m, 3 * m, 3 * m, 3 * m, 3 * m, 115 * s}},
	} {
		if got := reconnectWaits(c.total); !slices.Equal(got, c.want) {
			t.Errorf("a wait of %s is split into %v, want %v", c.total, got, c.want)
		}
	}
}

func TestALongWaitTriesAtLeastOnceAnHour(t *testing.T) {
	waits := reconnectWaits(100 * time.Hour)
	var sum time.Duration
	for _, w := range waits {
		sum += w
	}
	if longest := slices.Max(waits); longest != time.Hour || sum != 100*time.Hour {
		t.Errorf("the pauses go up to %s and add up to %s, want 1h0m0s and 100h0m0s", longest, sum)
	}
}

func TestARunWaitsForALostConnectionAsLongAsTheJobAllows(t *testing.T) {
	quickly(t)
	reconnectLadder = []time.Duration{10 * time.Millisecond, 20 * time.Millisecond, 40 * time.Millisecond}
	j := newCopyJob(t)
	dst := &flaky{Fs: j.ends.Right}
	dst.down.Store(true)
	j.ends.Right = dst

	opt := plan.Options{ModWindow: 2 * time.Second, Transfers: 2, ReconnectFor: 90 * time.Millisecond}
	res, err := Run(context.Background(), j.ends, j.db, j.films(t, 3), opt)
	var lost *LostError
	if !errors.As(err, &lost) || lost.Tries != 4 {
		t.Fatalf("run = %v, want the right side lost after 4 tries", err)
	}
	var periods []string
	var gone Entry
	for _, e := range res.Entries {
		switch e.Code {
		case "connectionRetry":
			periods = append(periods, e.Vars["period"])
		case "connectionGone":
			gone = e
		}
	}
	if got := strings.Join(periods, " "); got != "10ms 20ms 40ms 20ms" {
		t.Errorf("the run waited %s, want 10ms 20ms 40ms 20ms", got)
	}
	if gone.Vars["attempts"] != "4" || !strings.Contains(gone.Note, "attempt 4 of 4, the most this job allows") {
		t.Errorf("the run says it stopped with %q, want the job's 4 tries named", gone.Note)
	}
}

func TestAFailureTheBackendCallsFatalStopsTheRunAtTheFirstFile(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	limit := errors.New("the relay has carried all it allows for this group today")
	dst := &flaky{Fs: j.ends.Right, refuse: fserrors.FatalError(limit)}
	j.ends.Right = dst

	res, err := Run(context.Background(), j.ends, j.db, j.films(t, 20), plan.Options{ModWindow: 2 * time.Second, Transfers: 1})
	if !errors.Is(err, limit) {
		t.Fatalf("run = %v, want the backend's own reason", err)
	}
	if n := dst.puts.Load(); n != 1 {
		t.Errorf("tried %d uploads after the first said none would go", n)
	}
	if n := skips(res); n != 0 {
		t.Errorf("the run reported %d files as failed", n)
	}
}

// bridged is a paired device across the relay, which closes the bridge under
// the first upload and opens none after it.
type bridged struct{ flaky }

func (b *bridged) Put(_ context.Context, in io.Reader, _ rclonefs.ObjectInfo, _ ...rclonefs.OpenOption) (rclonefs.Object, error) {
	if b.puts.Add(1) == 1 {
		_, _ = io.CopyN(io.Discard, in, 4)
		return nil, peerfs.ErrBrokeOff
	}
	return nil, fserrors.FatalError(peerfs.ErrRelayLimit)
}

func TestARelayThatStopsCarryingDuringAnUploadEndsTheRunWithItsLimit(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	j.ends.Right = &bridged{flaky{Fs: j.ends.Right}}

	res, err := Run(context.Background(), j.ends, j.db, j.films(t, 3), plan.Options{ModWindow: 2 * time.Second, Transfers: 1})
	if !errors.Is(err, peerfs.ErrRelayLimit) {
		t.Fatalf("run = %v, want the relay's limit", err)
	}
	if f := failure.Of(failure.Reason(err)); f == nil || f.Code != failure.RelayLimit {
		t.Errorf("the run records %q, which reads as %+v", failure.Reason(err), f)
	}
	if n := skips(res); n != 0 {
		t.Errorf("the run left %d files for later rather than name the relay's limit", n)
	}
}

func TestARunRefusedByTheRelayAtTheStartNamesItsLimit(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	j.ends.Right = &flaky{Fs: j.ends.Right, refuse: fserrors.FatalError(peerfs.ErrRelayLimit)}

	_, err := Run(context.Background(), j.ends, j.db, j.films(t, 3), plan.Options{ModWindow: 2 * time.Second, Transfers: 1})
	if f := failure.Of(failure.Reason(err)); f == nil || f.Code != failure.RelayLimit {
		t.Errorf("the run records %q, which reads as %+v", failure.Reason(err), f)
	}
}

func TestAFileTheServerRefusesIsStillLeftForLater(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	dst := &flaky{Fs: j.ends.Right, refuse: os.ErrPermission}
	j.ends.Right = dst

	res, err := Run(context.Background(), j.ends, j.db, j.films(t, 3), plan.Options{ModWindow: 2 * time.Second, Transfers: 1})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if n := skips(res); n != 3 {
		t.Errorf("left %d of 3 refused files for later", n)
	}
	if got := connection(res); len(got) != 0 {
		t.Errorf("a refusal was taken for a lost connection: %v", got)
	}
}

// choosy takes every upload but the one named refuse, which it turns down once
// the other uploads have been under way for a while.
type choosy struct {
	*flaky
	refuse string
}

func (c *choosy) Put(ctx context.Context, in io.Reader, src rclonefs.ObjectInfo, options ...rclonefs.OpenOption) (rclonefs.Object, error) {
	if src.Remote() == c.refuse {
		time.Sleep(stallAfter / 4)
		return nil, os.ErrPermission
	}
	return c.flaky.Put(ctx, in, src, options...)
}

// Under -race this catches the watch on one transfer reading rclone's error
// count while a failed copy beside it adds to the count.
func TestATransferIsWatchedWhileAnotherUploadIsRefused(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	j.ends.Right = &choosy{flaky: &flaky{Fs: j.ends.Right, holds: stallAfter / 2}, refuse: "film-01.mkv"}
	ctx := accounting.WithStatsGroup(context.Background(), t.Name())

	res, err := Run(ctx, j.ends, j.db, j.films(t, 2), plan.Options{ModWindow: 2 * time.Second, Transfers: 2})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if !j.recorded(t, "film-00.mkv") {
		t.Errorf("the watched file never arrived: %+v", res.Entries)
	}
	if n := skips(res); n != 1 {
		t.Errorf("left %d files for later, want only the refused one", n)
	}
	if got := connection(res); len(got) != 0 {
		t.Errorf("a refusal was taken for a lost connection: %v", got)
	}
}

// gonePeer is a group whose only member has just left the network: every way
// to it fails as the group words a route that is no longer there.
type gonePeer struct{}

func (gonePeer) Call(context.Context, string, string, string, []byte) (int, []byte, error) {
	return 0, nil, fmt.Errorf("%w", group.ErrUnreachable)
}

func (gonePeer) Stream(context.Context, string, string) (int, io.ReadCloser, error) {
	return 0, nil, fmt.Errorf("%w", group.ErrUnreachable)
}

func (gonePeer) Upload(context.Context, string, string, io.Reader, int64) (int, []byte, error) {
	return 0, nil, fmt.Errorf("%w", group.ErrUnreachable)
}

func TestARunStopsOnceAPairedDeviceStaysAway(t *testing.T) {
	quickly(t)
	peerfs.Use(func() peerfs.Peer { return gonePeer{} })
	t.Cleanup(func() { peerfs.Use(nil) })
	j := newCopyJob(t)
	right, err := peerfs.NewFs(context.Background(), "paired", "", configmap.Simple{"member": "phone", "share": "photos"})
	if err != nil {
		t.Fatalf("paired device: %v", err)
	}
	j.ends.Right = right

	res, err := Run(context.Background(), j.ends, j.db, j.films(t, 5), plan.Options{ModWindow: 2 * time.Second, Transfers: 2})
	var lost *LostError
	if !errors.As(err, &lost) || lost.Side != plan.Right {
		t.Errorf("run = %v, want the right side lost", err)
	}
	if n := skips(res); n != 0 {
		t.Errorf("the run reported %d files as failed, each for the same lost connection", n)
	}
}

func TestARunBetweenTwoServersNamesTheOneThatWentAway(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	src := &flaky{Fs: j.ends.Left}
	src.down.Store(true)
	j.ends.Left = src
	j.ends.Right = &flaky{Fs: j.ends.Right, kind: "drive"}

	res, err := Run(context.Background(), j.ends, j.db, j.films(t, 3), plan.Options{ModWindow: 2 * time.Second, Transfers: 1})
	var lost *LostError
	if !errors.As(err, &lost) || lost.Side != plan.Left {
		t.Fatalf("run = %v, want the left side lost", err)
	}
	for _, e := range res.Entries {
		if e.Kind == KindConnection && e.Side != "left" {
			t.Errorf("a line about the connection names the %s side: %+v", e.Side, e)
		}
	}
}

func TestARunThatLosesTheConnectionBeforeItsFirstChangeWaitsForIt(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.right, "old.txt"), "old words", j.stamp)
	dst := &flaky{Fs: j.ends.Right}
	dst.down.Store(true)
	j.ends.Right = dst
	p := &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Delete, Path: "old.txt", Src: plan.Left, Dst: plan.Right, DstPath: "old.txt",
		RightNow: &scan.Entry{Path: "old.txt", Size: 9, Mod: j.stamp},
	}}}

	res, err := RunWatched(context.Background(), j.ends, j.db, p, plan.Options{ModWindow: 2 * time.Second, Transfers: 1}, &listening{back: 2, dst: dst})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if res.Trashed != 1 {
		t.Errorf("trashed %d of 1 once the connection was back: %+v", res.Trashed, res.Entries)
	}
	if got := strings.Join(connection(res), " "); got != "connectionLost connectionRetry connectionRetry connectionBack" {
		t.Errorf("the log says %q about the connection", got)
	}
}

func TestRenamesWaitForTheConnectionLikeCopiesDo(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	p := &plan.Plan{}
	for i := range 5 {
		was, name := fmt.Sprintf("draft-%d.txt", i), fmt.Sprintf("final-%d.txt", i)
		writeAt(t, filepath.Join(j.left, name), "words", j.stamp)
		writeAt(t, filepath.Join(j.right, was), "words", j.stamp)
		p.Actions = append(p.Actions, plan.Action{
			Kind: plan.Move, Path: name, Src: plan.Left, Dst: plan.Right, SrcPath: name, DstPath: name, OldDstPath: was,
			LeftNow: &scan.Entry{Path: name, Size: 5, Mod: j.stamp},
		})
	}
	dst := &flaky{Fs: j.ends.Right}
	dst.down.Store(true)
	j.ends.Right = dst

	res, err := RunWatched(context.Background(), j.ends, j.db, p, plan.Options{ModWindow: 2 * time.Second, Transfers: 1}, &listening{back: 2, dst: dst})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if res.Moved != 5 || skips(res) != 0 {
		t.Errorf("renamed %d of 5 and left %d for later: %+v", res.Moved, skips(res), res.Entries)
	}
	if got := strings.Join(connection(res), " "); got != "connectionLost connectionRetry connectionRetry connectionBack" {
		t.Errorf("the log says %q about the connection", got)
	}
}

func TestRenamesStopTheRunOnceTheConnectionStaysAway(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.left, "final.txt"), "words", j.stamp)
	writeAt(t, filepath.Join(j.right, "draft.txt"), "words", j.stamp)
	dst := &flaky{Fs: j.ends.Right}
	dst.down.Store(true)
	j.ends.Right = dst
	p := &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Move, Path: "final.txt", Src: plan.Left, Dst: plan.Right, SrcPath: "final.txt", DstPath: "final.txt", OldDstPath: "draft.txt",
		LeftNow: &scan.Entry{Path: "final.txt", Size: 5, Mod: j.stamp},
	}}}

	res, err := j.run(context.Background(), p)
	var lost *LostError
	if !errors.As(err, &lost) || lost.Side != plan.Right {
		t.Fatalf("run = %v, want the right side lost", err)
	}
	if n := skips(res); n != 0 {
		t.Errorf("the run reported %d renames as failed", n)
	}
}

func TestAnOverwriteThatLostTheConnectionLandsOnceItIsBackWithVersionsKept(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.left, "doc.txt"), "the new words", j.stamp)
	writeAt(t, filepath.Join(j.right, "doc.txt"), "old words", j.stamp.Add(-time.Hour))
	dst := &flaky{Fs: j.ends.Right, cut: "doc.txt"}
	dst.drops.Store(1)
	j.ends.Right = dst
	p := &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Copy, Path: "doc.txt", Src: plan.Left, Dst: plan.Right, SrcPath: "doc.txt", DstPath: "doc.txt",
		LeftNow:  &scan.Entry{Path: "doc.txt", Size: 13, Mod: j.stamp},
		RightNow: &scan.Entry{Path: "doc.txt", Size: 9, Mod: j.stamp.Add(-time.Hour)},
	}}}

	res, err := j.run(WithVersions(context.Background(), 3), p)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if res.Copied != 1 || skips(res) != 0 {
		t.Errorf("copied %d and skipped %d once the connection was back: %+v", res.Copied, skips(res), res.Entries)
	}
	if got, _ := os.ReadFile(filepath.Join(j.right, "doc.txt")); string(got) != "the new words" {
		t.Errorf("the right side holds %q", got)
	}
	kept := false
	_ = filepath.WalkDir(filepath.Join(j.right, scan.MetaDir), func(path string, d os.DirEntry, err error) error {
		if got, _ := os.ReadFile(path); err == nil && !d.IsDir() && string(got) == "old words" {
			kept = true
		}
		return nil
	})
	if !kept {
		t.Error("the old version was not kept")
	}
}

func TestAMovedFileLeavesItsSourceOnceTheConnectionIsBack(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.left, "photo.jpg"), "a photo", j.stamp)
	src := &flaky{Fs: j.ends.Left, cut: scan.TrashDir}
	src.drops.Store(1)
	j.ends.Left = src
	listing, err := scan.List(context.Background(), src, scan.Options{})
	if err != nil {
		t.Fatalf("scan: %v", err)
	}
	p := &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Relocate, Path: "photo.jpg", Src: plan.Left, Dst: plan.Right, SrcPath: "photo.jpg", DstPath: "photo.jpg",
		LeftNow: listing.Files["photo.jpg"],
	}}}

	res, err := j.run(context.Background(), p)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if res.Copied != 1 || res.Moved != 1 || skips(res) != 0 {
		t.Errorf("copied %d, took %d off the source and skipped %d: %+v", res.Copied, res.Moved, skips(res), res.Entries)
	}
	if _, err := os.Stat(filepath.Join(j.left, "photo.jpg")); err == nil {
		t.Error("the file is still on the source")
	}
	if _, err := os.Stat(filepath.Join(j.right, "photo.jpg")); err != nil {
		t.Errorf("the file did not arrive: %v", err)
	}
}

// answerless is a destination that moves the file named and then loses the
// answer, as a connection that drops just after the server did the work.
type answerless struct {
	rclonefs.Fs
	name  string
	drops atomic.Int32
}

func (a *answerless) Features() *rclonefs.Features {
	ft := *a.Fs.Features()
	move := ft.Move
	ft.Move = func(ctx context.Context, src rclonefs.Object, remote string) (rclonefs.Object, error) {
		o, err := move(ctx, src, remote)
		if err == nil && src.Remote() == a.name && a.drops.Add(-1) >= 0 {
			return nil, errNoNetwork
		}
		return o, err
	}
	return &ft
}

func TestAFileSetAsideIsInTheRunLogWhenTheAnswerToItsMoveWasLost(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.left, "photo.jpg"), "the moved photo", j.stamp)
	writeAt(t, filepath.Join(j.right, "photo.jpg"), "another photo", j.stamp.Add(-time.Hour))
	dst := &answerless{Fs: j.ends.Right, name: "photo.jpg"}
	dst.drops.Store(1)
	j.ends.Right = dst
	ctx := context.Background()
	left, err := scan.List(ctx, j.ends.Left, scan.Options{})
	if err != nil {
		t.Fatalf("scan left: %v", err)
	}
	right, err := scan.List(ctx, dst, scan.Options{})
	if err != nil {
		t.Fatalf("scan right: %v", err)
	}
	p := &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Relocate, Path: "photo.jpg", Src: plan.Left, Dst: plan.Right, SrcPath: "photo.jpg", DstPath: "photo.jpg",
		Aside: true, LeftNow: left.Files["photo.jpg"], RightNow: right.Files["photo.jpg"],
	}}}

	res, err := j.run(ctx, p)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	var aside []Entry
	for _, e := range res.Entries {
		if e.Kind == "move" && e.Side == "right" && e.Note == "photo.jpg" {
			aside = append(aside, e)
		}
	}
	if len(aside) != 1 {
		t.Fatalf("the run log names the file set aside %d times: %+v", len(aside), res.Entries)
	}
	if got, _ := os.ReadFile(filepath.Join(j.right, filepath.FromSlash(aside[0].Path))); string(got) != "another photo" {
		t.Errorf("%s holds %q, want the right side's own version", aside[0].Path, got)
	}
}

func TestAFileNamedLikeALostConnectionIsOnlyLeftForLater(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	const name = "films/connection refused.txt"
	if err := os.Mkdir(filepath.Join(j.left, "films"), 0o755); err != nil {
		t.Fatal(err)
	}
	writeAt(t, filepath.Join(j.left, filepath.FromSlash(name)), "x", j.stamp)
	j.ends.Right = &flaky{Fs: j.ends.Right, refuse: fmt.Errorf("upload %q: %w", name, os.ErrPermission)}

	res, err := j.run(context.Background(), &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Copy, Path: name, Src: plan.Left, Dst: plan.Right, SrcPath: name, DstPath: name,
		LeftNow: j.relocate(t, name).Actions[0].LeftNow,
	}}})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if n := skips(res); n != 1 {
		t.Errorf("left %d of 1 refused file for later", n)
	}
	if got := connection(res); len(got) != 0 {
		t.Errorf("a refusal was taken for a lost connection: %v", got)
	}
}

func TestMoveGroupsKeepChainsTogetherAndSplitIndependentNames(t *testing.T) {
	a := plan.Action{Kind: plan.Move, Dst: plan.Right, OldDstPath: "a.txt", DstPath: "b.txt"}
	b := plan.Action{Kind: plan.Move, Dst: plan.Right, OldDstPath: "b.txt", DstPath: "c.txt"}
	c := plan.Action{Kind: plan.Move, Dst: plan.Right, OldDstPath: "x.txt", DstPath: "y.txt"}
	d := plan.Action{Kind: plan.Move, Dst: plan.Left, OldDstPath: "a.txt", DstPath: "b.txt"}
	groups := moveGroups([]plan.Action{a, b, c, d})
	if len(groups) != 3 {
		t.Fatalf("got %d groups, want 3: %+v", len(groups), groups)
	}
	if len(groups[0]) != 2 || groups[0][0].OldDstPath != a.OldDstPath || groups[0][1].OldDstPath != b.OldDstPath {
		t.Errorf("a chain of renames was split: %+v", groups[0])
	}
	if len(groups[1]) != 1 || groups[1][0].OldDstPath != c.OldDstPath {
		t.Errorf("independent rename grouped with a chain: %+v", groups[1])
	}
	if len(groups[2]) != 1 || groups[2][0].Dst != d.Dst {
		t.Errorf("renames on opposite sides grouped together: %+v", groups[2])
	}
}

func TestAChainOfRenamesKeepsItsOrderWithTransfers(t *testing.T) {
	quickly(t)
	j := newCopyJob(t)
	writeAt(t, filepath.Join(j.right, "a.txt"), "one", j.stamp)
	writeAt(t, filepath.Join(j.right, "b.txt"), "two", j.stamp)
	p := &plan.Plan{Actions: []plan.Action{
		{Kind: plan.Move, Path: "c.txt", Src: plan.Left, Dst: plan.Right, SrcPath: "c.txt", DstPath: "c.txt", OldDstPath: "b.txt",
			LeftNow: &scan.Entry{Path: "c.txt", Size: 3, Mod: j.stamp}, OldDstNow: &scan.Entry{Path: "b.txt", Size: 3, Mod: j.stamp}},
		{Kind: plan.Move, Path: "b.txt", Src: plan.Left, Dst: plan.Right, SrcPath: "b.txt", DstPath: "b.txt", OldDstPath: "a.txt",
			LeftNow: &scan.Entry{Path: "b.txt", Size: 3, Mod: j.stamp}, OldDstNow: &scan.Entry{Path: "a.txt", Size: 3, Mod: j.stamp}},
	}}
	res, err := RunWatched(context.Background(), j.ends, j.db, p, plan.Options{ModWindow: 2 * time.Second, Transfers: 4}, nil)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if res.Moved != 2 || skips(res) != 0 {
		t.Fatalf("renamed %d of 2 and left %d for later: %+v", res.Moved, skips(res), res.Entries)
	}
	for name, want := range map[string]string{"b.txt": "one", "c.txt": "two"} {
		got, err := os.ReadFile(filepath.Join(j.right, name))
		if err != nil || string(got) != want {
			t.Errorf("%s holds %q (%v), want %q", name, got, err, want)
		}
	}
}
