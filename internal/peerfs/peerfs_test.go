package peerfs_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/accounting"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/fserrors"
	"github.com/rclone/rclone/fs/operations"
	"github.com/rclone/rclone/fs/sync"
	"github.com/rclone/rclone/fstest/fstests"
	"github.com/rclone/rclone/lib/pacer"

	_ "github.com/rclone/rclone/backend/local"

	"github.com/coder/websocket"
	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/member"
	"github.com/junkerderprovinz/parleyport/kit/relay"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/peerfs"
	"github.com/junkerderprovinz/arrowloop/internal/shares"
)

// cellar is the member the tests reach, which shares "docs" for writing and
// "photos" for reading.
const cellar = "cellar"

var (
	docs, photos string
	reached      peerfs.Peer
)

func TestMain(m *testing.M) {
	dir, err := os.MkdirTemp("", "arrowloop-peerfs-test")
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	// fstests reads the rclone configuration named here instead of the one
	// of whoever runs the tests.
	conf := filepath.Join(dir, "rclone.conf")
	if err := os.WriteFile(conf, nil, 0o600); err == nil {
		err = os.Setenv("RCLONE_CONFIG", conf)
	}
	// fstests looks for the scripts that start rclone's test servers in
	// fstest/testserver/init.d above the working folder, and this backend
	// needs none.
	servers := filepath.Join(dir, "fstest", "testserver", "init.d")
	if err == nil {
		err = os.MkdirAll(servers, 0o755)
	}
	if err == nil {
		err = os.Chdir(dir)
	}
	docs, photos = filepath.Join(dir, "docs"), filepath.Join(dir, "photos")
	for _, d := range []string{docs, photos} {
		if err == nil {
			err = os.Mkdir(d, 0o755)
		}
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	srv := shares.New(func() []shares.Share {
		return []shares.Share{{ID: "docs", Path: docs, Write: true}, {ID: "photos", Path: photos}}
	})
	srv.CallerOf = func(context.Context) (group.Caller, bool) {
		return group.Caller{ID: "attic", Kind: member.KindInstance}, true
	}
	reached = direct{srv}
	peerfs.Use(func() peerfs.Peer { return reached })
	code := m.Run()
	os.RemoveAll(dir)
	os.Exit(code)
}

// direct reaches cellar by handing each call straight to its shares.Server,
// the way the group hands on a call from an approved instance.
type direct struct{ srv *shares.Server }

func (d direct) serve(ctx context.Context, h http.Handler, id, method, path string, body io.Reader, n int64) (*httptest.ResponseRecorder, error) {
	if id != cellar {
		return nil, group.ErrUnreachable
	}
	req := httptest.NewRequestWithContext(ctx, method, path, body)
	req.ContentLength = n
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec, nil
}

func (d direct) Call(ctx context.Context, id, method, path string, body []byte) (int, []byte, error) {
	rec, err := d.serve(ctx, d.srv.Handler(), id, method, path, bytes.NewReader(body), int64(len(body)))
	if err != nil {
		return 0, nil, err
	}
	return rec.Code, rec.Body.Bytes(), nil
}

func (d direct) Stream(ctx context.Context, id, path string) (int, io.ReadCloser, error) {
	rec, err := d.serve(ctx, d.srv.Stream(), id, http.MethodGet, path, http.NoBody, 0)
	if err != nil {
		return 0, nil, err
	}
	if rec.Code == http.StatusOK && rec.Header().Get("Content-Length") != fmt.Sprint(rec.Body.Len()) {
		return 0, nil, group.ErrStreamBroken
	}
	return rec.Code, io.NopCloser(rec.Body), nil
}

func (d direct) Upload(ctx context.Context, id, path string, body io.Reader, n int64) (int, []byte, error) {
	rec, err := d.serve(ctx, d.srv.Upload(), id, http.MethodPost, path, &exact{r: body, left: n}, n)
	if err != nil {
		return 0, nil, err
	}
	return rec.Code, rec.Body.Bytes(), nil
}

// exact fails where an upload of the wrong length would end, as the group's
// uploads do.
type exact struct {
	r    io.Reader
	left int64
}

func (e *exact) Read(p []byte) (int, error) {
	n, err := e.r.Read(p)
	e.left -= int64(n)
	switch {
	case e.left < 0, errors.Is(err, io.EOF) && e.left != 0:
		return n, group.ErrStreamBroken
	}
	return n, err
}

func TestIntegration(t *testing.T) {
	fstests.Run(t, &fstests.Opt{
		RemoteName:  ":arrowloop-peer,member=" + cellar + ",share=docs:",
		NilObject:   (*peerfs.Object)(nil),
		QuickTestOK: true,
	})
}

func write(t *testing.T, dir, name, content string, when time.Time) {
	t.Helper()
	p := filepath.Join(dir, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(p, when, when); err != nil {
		t.Fatal(err)
	}
}

func newFs(t *testing.T, remote string) fs.Fs {
	t.Helper()
	f, err := fs.NewFs(context.Background(), remote)
	if err != nil {
		t.Fatalf("NewFs(%s): %v", remote, err)
	}
	return f
}

func TestASyncCarriesAFolderToTheShareAndBack(t *testing.T) {
	// The errors fstests provoked on purpose count in the global stats, and a
	// sync deletes nothing after an error.
	ctx := accounting.WithStatsGroup(context.Background(), t.Name())
	src, back := t.TempDir(), t.TempDir()
	when := time.Date(2026, 5, 4, 3, 2, 1, 0, time.UTC)
	write(t, src, "letters/to-anna.txt", "dear anna", when)
	write(t, src, "letters/2026/q1.txt", strings.Repeat("ledger ", 40000), when)
	write(t, src, "empty.txt", "", when)
	write(t, src, "stale.txt", "gone soon", when)

	peer := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:roundtrip")
	if err := sync.Sync(ctx, peer, newFs(t, src), false); err != nil {
		t.Fatalf("sync to the share: %v", err)
	}
	if err := os.Remove(filepath.Join(src, "stale.txt")); err != nil {
		t.Fatal(err)
	}
	write(t, src, "letters/to-anna.txt", "dear anna, again", when.Add(time.Hour))
	if err := sync.Sync(ctx, peer, newFs(t, src), false); err != nil {
		t.Fatalf("second sync to the share: %v", err)
	}
	if _, err := os.Stat(filepath.Join(docs, "roundtrip", "stale.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Error("a file deleted at the source is still in the share")
	}

	if err := sync.Sync(ctx, newFs(t, back), peer, false); err != nil {
		t.Fatalf("sync from the share: %v", err)
	}
	if err := operations.Check(ctx, &operations.CheckOpt{Fdst: newFs(t, back), Fsrc: newFs(t, src), OneWay: false}); err != nil {
		t.Errorf("what came back differs from what was sent: %v", err)
	}
	info, err := os.Stat(filepath.Join(back, "letters", "to-anna.txt"))
	if err != nil || !info.ModTime().Equal(when.Add(time.Hour)) {
		t.Errorf("to-anna.txt came back as %v, %v, want it from %v", info, err, when.Add(time.Hour))
	}
}

func TestARangeIsReadFromTheMiddleOfAFile(t *testing.T) {
	ctx := context.Background()
	write(t, docs, "range/digits.txt", "0123456789", time.Now())
	o, err := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:range").NewObject(ctx, "digits.txt")
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		option fs.OpenOption
		want   string
	}{
		{&fs.SeekOption{Offset: 7}, "789"},
		{&fs.RangeOption{Start: 2, End: 4}, "234"},
		{&fs.RangeOption{Start: -1, End: 3}, "789"},
	} {
		rc, err := o.Open(ctx, c.option)
		if err != nil {
			t.Fatalf("open %v: %v", c.option, err)
		}
		got, err := io.ReadAll(rc)
		_ = rc.Close()
		if err != nil || string(got) != c.want {
			t.Errorf("open %v = %q, %v, want %q", c.option, got, err, c.want)
		}
	}
}

func TestAReadOnlyShareTakesNoFile(t *testing.T) {
	ctx := context.Background()
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=photos:")
	_, err := operations.Rcat(ctx, f, "planted.txt", io.NopCloser(strings.NewReader("x")), time.Now(), nil)
	if err == nil {
		t.Fatal("a read-only share took a file")
	}
	if _, err := os.Stat(filepath.Join(photos, "planted.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Error("the file landed in the read-only share")
	}
	if err := f.Mkdir(ctx, "new"); err == nil {
		t.Error("a read-only share took a new folder")
	}
}

func TestAnUnknownShareIsNoEmptyFolder(t *testing.T) {
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=attic:")
	_, err := f.List(context.Background(), "")
	if err == nil || errors.Is(err, fs.ErrorDirNotFound) {
		t.Errorf("listing a share that does not exist = %v, want it named as such", err)
	}
}

func TestWithoutAGroupNothingIsReached(t *testing.T) {
	peerfs.Use(func() peerfs.Peer { return nil })
	defer peerfs.Use(func() peerfs.Peer { return reached })
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:")
	if _, err := f.List(context.Background(), ""); !errors.Is(err, peerfs.ErrNoGroup) {
		t.Errorf("listing outside a group = %v, want ErrNoGroup", err)
	}
}

// run, run-due and daemon hold no group of their own, whatever pairing.json
// says, so they must not send the person to look at their pairing.
func TestACommandWithoutTheGroupSaysWhereThePairedDeviceIsReached(t *testing.T) {
	peerfs.Use(nil)
	defer peerfs.Use(func() peerfs.Peer { return reached })
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:")
	_, err := f.List(context.Background(), "")
	if !errors.Is(err, peerfs.ErrNoPeerHere) {
		t.Errorf("listing from a command = %v, want ErrNoPeerHere", err)
	}
}

// beforeShares answers the way ArrowLoop 3.1 and older answer an address
// their group does not know, which is every one of the shared folders.
type beforeShares struct{}

func (beforeShares) Call(_ context.Context, _, method, path string, _ []byte) (int, []byte, error) {
	path, _, _ = strings.Cut(path, "?")
	return http.StatusNotFound, []byte(`{"error":"no such address for the group: ` + method + ` ` + path + `"}`), nil
}

func (beforeShares) Stream(_ context.Context, _, path string) (int, io.ReadCloser, error) {
	return http.StatusNotFound, io.NopCloser(strings.NewReader(`{"error":"no such address for the group: GET ` + path + `"}`)), nil
}

func (beforeShares) Upload(_ context.Context, _, path string, _ io.Reader, _ int64) (int, []byte, error) {
	return http.StatusNotFound, []byte(`{"error":"no such address for the group: POST ` + path + `"}`), nil
}

func TestADeviceOnAVersionWithoutSharedFoldersAsksForAnUpdate(t *testing.T) {
	peerfs.Use(func() peerfs.Peer { return beforeShares{} })
	defer peerfs.Use(func() peerfs.Peer { return reached })
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:")
	_, err := f.List(context.Background(), "")
	if !errors.Is(err, peerfs.ErrOlderPeer) {
		t.Fatalf("listing on a device without shared folders = %v, want ErrOlderPeer", err)
	}
	var fatal fserrors.Fataler
	if !errors.As(err, &fatal) || !fatal.Fatal() {
		t.Errorf("%v does not stop the run, so every file would fail the same way", err)
	}
	if fl := failure.OfError(err); fl == nil || fl.Code != failure.OlderPeer {
		t.Errorf("%v reads as %+v, want a device to update", err, fl)
	}
}

func TestTheOptionsAreRequired(t *testing.T) {
	for _, remote := range []string{":arrowloop-peer,share=docs:", ":arrowloop-peer,member=" + cellar + ":"} {
		if _, err := fs.NewFs(context.Background(), remote); err == nil {
			t.Errorf("NewFs(%s) took a remote with an option missing", remote)
		}
	}
}

// busyOnce turns the first call and the first stream away, as a member does
// that is serving as many as it may.
type busyOnce struct {
	direct
	called, streamed bool
}

func (b *busyOnce) Call(ctx context.Context, id, method, path string, body []byte) (int, []byte, error) {
	if !b.called {
		b.called = true
		return http.StatusTooManyRequests, []byte(`{"code":"memberBusy"}`), nil
	}
	return b.direct.Call(ctx, id, method, path, body)
}

func (b *busyOnce) Stream(ctx context.Context, id, path string) (int, io.ReadCloser, error) {
	if !b.streamed {
		b.streamed = true
		return http.StatusServiceUnavailable, io.NopCloser(strings.NewReader(`{"code":"streamBusy"}`)), nil
	}
	return b.direct.Stream(ctx, id, path)
}

func TestABusyMemberIsAskedAgain(t *testing.T) {
	ctx := context.Background()
	write(t, docs, "busy/note.txt", "later", time.Now())
	busy := &busyOnce{direct: reached.(direct)}
	peerfs.Use(func() peerfs.Peer { return busy })
	defer peerfs.Use(func() peerfs.Peer { return reached })

	o, err := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:busy").NewObject(ctx, "note.txt")
	if err != nil {
		t.Fatalf("finding a file at a busy member: %v", err)
	}
	rc, err := o.Open(ctx)
	if err != nil {
		t.Fatalf("reading a file at a busy member: %v", err)
	}
	defer rc.Close()
	if got, err := io.ReadAll(rc); err != nil || string(got) != "later" {
		t.Errorf("read %q, %v", got, err)
	}
}

// refusing reaches cellar for calls and turns every upload away with err, as
// the group does when no route carries a file while the relay still carries
// calls.
type refusing struct {
	direct
	err error
}

func (r refusing) Upload(context.Context, string, string, io.Reader, int64) (int, []byte, error) {
	return 0, nil, r.err
}

func uploadThrough(t *testing.T, err error) error {
	t.Helper()
	peerfs.Use(func() peerfs.Peer { return refusing{direct: reached.(direct), err: err} })
	defer peerfs.Use(func() peerfs.Peer { return reached })
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:refused")
	_, put := operations.Rcat(context.Background(), f, "photo.jpg", io.NopCloser(strings.NewReader("pixels")), time.Now(), nil)
	return put
}

// What the group returns once the relay closed a bridge with its limit, as
// relay.Client.Bridge and group.Upload wrap it.
func bridgeRefused(reason string) error {
	closed := websocket.CloseError{Code: websocket.StatusPolicyViolation, Reason: reason}
	return fmt.Errorf("%w: %w", group.ErrNotDirect, fmt.Errorf("relay: the bridge was not joined: %w", fmt.Errorf("failed to get reader: received close frame: %w", closed)))
}

func TestARelayPastItsDailyLimitStopsTheRunInPlainWords(t *testing.T) {
	err := uploadThrough(t, bridgeRefused("this relay carries no more for this group today, or for anyone this month"))
	if !errors.Is(err, peerfs.ErrRelayLimit) {
		t.Fatalf("upload past the relay's limit = %v, want ErrRelayLimit", err)
	}
	var fatal fserrors.Fataler
	if !errors.As(err, &fatal) || !fatal.Fatal() {
		t.Errorf("%v does not stop the run, so every file would fail the same way", err)
	}
	if f := failure.OfError(err); f == nil || f.Code != failure.RelayLimit {
		t.Errorf("%v reads as %+v, want the relay's limit", err, f)
	}
}

// The relay gives one reason for its daily limit per group and its monthly
// limit for everyone, so the sentence cannot promise when files move again.
func TestTheRelayLimitPromisesNoHourItCannotKeep(t *testing.T) {
	text := peerfs.ErrRelayLimit.Error()
	if strings.Contains(text, "midnight") || !strings.Contains(text, "month") {
		t.Errorf("ErrRelayLimit = %q, want the day and the month named and no hour promised", text)
	}
}

// What the group returns once a relay without bridges answered the handshake
// with status.
func bridgeMissing(t *testing.T, status int) error {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(status) }))
	defer srv.Close()
	_, _, err := websocket.Dial(context.Background(), srv.URL+"/relay/bridge", nil)
	if err == nil {
		t.Fatal("a server without bridges opened one")
	}
	return fmt.Errorf("%w: %w", group.ErrNotDirect, fmt.Errorf("relay: open a bridge: %w", err))
}

func TestARelayWithoutBridgesStopsTheRunInPlainWords(t *testing.T) {
	for _, status := range []int{http.StatusNotFound, http.StatusOK} {
		err := uploadThrough(t, bridgeMissing(t, status))
		if !errors.Is(err, peerfs.ErrNoBridges) {
			t.Errorf("upload through a relay that answers a bridge with %d = %v, want ErrNoBridges", status, err)
		}
		var fatal fserrors.Fataler
		if !errors.As(err, &fatal) || !fatal.Fatal() {
			t.Errorf("%v does not stop the run, so every file would wait for a connection that is there", err)
		}
		if f := failure.OfError(err); f == nil || f.Code != failure.NoBridges {
			t.Errorf("%v reads as %+v, want a relay without bridges", err, f)
		}
	}
}

func TestARelayThatCannotOpenABridgeForNowIsAConnectionThatDidNotGetThrough(t *testing.T) {
	err := uploadThrough(t, bridgeMissing(t, http.StatusBadGateway))
	if errors.Is(err, peerfs.ErrNoBridges) {
		t.Errorf("%v blamed on a relay without bridges", err)
	}
	if f := failure.OfError(err); f == nil || f.Code != failure.Unreachable {
		t.Errorf("%v reads as %+v, want a connection that did not get through", err, f)
	}
}

// What the group returns once the relay closed a bridge under an upload: the
// HTTP client across it ends the bridge itself and reports its own write,
// which lost the relay's reason.
func bridgeClosedUnderUpload() error {
	write := &url.Error{Op: "Post", URL: "http://bridge/api/group/call", Err: fmt.Errorf("failed to write msg: %w", fmt.Errorf("failed to acquire lock: %w", context.Canceled))}
	return fmt.Errorf("%w directly at http://bridge: %w", group.ErrUnreachable, write)
}

// torn answers every upload the way a member does whose incoming stream broke
// off on the way.
type torn struct{ direct }

func (torn) Upload(context.Context, string, string, io.Reader, int64) (int, []byte, error) {
	return http.StatusInternalServerError, relay.RefusalBody("failed", group.ErrStreamBroken.Error()+": it ended after 0 of 6 bytes"), nil
}

func TestAnUploadThatArrivedBrokenIsTriedAgainInTheSameRun(t *testing.T) {
	peerfs.Use(func() peerfs.Peer { return torn{direct: reached.(direct)} })
	defer peerfs.Use(func() peerfs.Peer { return reached })
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:torn")
	_, err := operations.Rcat(context.Background(), f, "photo.jpg", io.NopCloser(strings.NewReader("pixels")), time.Now(), nil)
	if err == nil || !fserrors.IsRetryError(err) {
		t.Errorf("%v is left for the next run, want it tried again in this one", err)
	}
}

// crowded answers every upload the way a member does that is taking as many
// uploads as it may.
type crowded struct{ direct }

func (crowded) Upload(context.Context, string, string, io.Reader, int64) (int, []byte, error) {
	return http.StatusServiceUnavailable, relay.RefusalBody("uploadBusy", "this instance is taking as many uploads as it may; try again in a moment"), nil
}

func TestAnUploadTheMemberHasNoRoomForWaitsBeforeItIsSentAgain(t *testing.T) {
	peerfs.Use(func() peerfs.Peer { return crowded{direct: reached.(direct)} })
	defer peerfs.Use(func() peerfs.Peer { return reached })
	defer peerfs.ShortenCrowdedPause(time.Millisecond)()
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:crowded")
	_, err := operations.Rcat(context.Background(), f, "photo.jpg", io.NopCloser(strings.NewReader("pixels")), time.Now(), nil)
	if wait, ok := pacer.IsRetryAfter(err); !ok || wait <= 0 {
		t.Errorf("%v is sent again at once, want a pause first while the member's uploads finish", err)
	}
	if err != nil && strings.Contains(err.Error(), "try again in a moment") {
		t.Errorf("%q still asks for another try after this run has made its own", err)
	}
}

func TestABridgeClosedUnderAnUploadReadsAsALostConnection(t *testing.T) {
	err := uploadThrough(t, bridgeClosedUnderUpload())
	if f := failure.OfError(err); f == nil || f.Code != failure.Unreachable {
		t.Errorf("%v reads as %+v, want a connection that was lost, which the run asks again", err, f)
	}
	if errors.Is(err, context.Canceled) {
		t.Errorf("%v reads as a run that was stopped", err)
	}
}

// stopping is a member whose upload the run stops on its way, which ends the
// bridge under it as well.
type stopping struct {
	direct
	stop context.CancelFunc
}

func (s stopping) Upload(context.Context, string, string, io.Reader, int64) (int, []byte, error) {
	s.stop()
	return 0, nil, bridgeClosedUnderUpload()
}

func TestAnUploadStoppedWithTheRunStaysStopped(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	peerfs.Use(func() peerfs.Peer { return stopping{direct: reached.(direct), stop: cancel} })
	defer peerfs.Use(func() peerfs.Peer { return reached })
	f := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:refused")
	_, err := operations.Rcat(ctx, f, "photo.jpg", io.NopCloser(strings.NewReader("pixels")), time.Now(), nil)
	if got := failure.OfError(err); got == nil || got.Code != failure.Stopped {
		t.Errorf("%v reads as %+v, want a stopped run", err, got)
	}
}

func TestAMemberNoRouteCarriesFilesToReadsAsAConnectionThatDidNotGetThrough(t *testing.T) {
	for name, cause := range map[string]error{
		"no bridge":  bridgeRefused("this group has as many bridges open as a group may"),
		"no address": fmt.Errorf("%w directly at http://192.168.1.20:8423: dial tcp: i/o timeout", group.ErrUnreachable),
	} {
		err := uploadThrough(t, cause)
		if f := failure.OfError(err); f == nil || f.Code != failure.Unreachable {
			t.Errorf("%s: %v reads as %+v, want a connection that did not get through", name, err, f)
		}
		if errors.Is(err, peerfs.ErrRelayLimit) {
			t.Errorf("%s: %v blamed on the relay's limit", name, err)
		}
	}
}

func (r refusing) Stream(context.Context, string, string) (int, io.ReadCloser, error) {
	return 0, nil, r.err
}

// pairedTarget saves a target on cellar's docs and returns its name.
func pairedTarget(t *testing.T) string {
	t.Helper()
	name := "paired-" + strings.ToLower(t.Name())
	config.FileSetValue(name, "type", peerfs.Name)
	config.FileSetValue(name, "member", cellar)
	config.FileSetValue(name, "share", "docs")
	t.Cleanup(func() { config.DeleteRemote(name) })
	return name
}

func carriesThrough(t *testing.T, err error) error {
	t.Helper()
	peerfs.Use(func() peerfs.Peer { return refusing{direct: reached.(direct), err: err} })
	defer peerfs.Use(func() peerfs.Peer { return reached })
	return peerfs.CarriesFiles(context.Background(), pairedTarget(t))
}

func TestAPairedDeviceThatTakesStreamsCarriesFiles(t *testing.T) {
	if err := peerfs.CarriesFiles(context.Background(), pairedTarget(t)); err != nil {
		t.Errorf("a device reached directly carries no files: %v", err)
	}
}

func TestAPairedDeviceBehindASpentRelayCarriesNoFiles(t *testing.T) {
	err := carriesThrough(t, bridgeRefused("this relay carries no more for this group today, or for anyone this month"))
	if !errors.Is(err, peerfs.ErrRelayLimit) {
		t.Errorf("a device behind a spent relay = %v, want ErrRelayLimit", err)
	}
}

func TestAPairedDeviceWithoutAFileRouteIsOnlyOnTheRelay(t *testing.T) {
	for name, cause := range map[string]error{
		"no bridge":    bridgeRefused("this group has as many bridges open as a group may"),
		"bridge never": fmt.Errorf("%w: %w", group.ErrNotDirect, context.DeadlineExceeded),
	} {
		err := carriesThrough(t, cause)
		if !errors.Is(err, peerfs.ErrRelayOnly) {
			t.Errorf("%s: %v, want ErrRelayOnly", name, err)
		}
		if errors.Is(err, peerfs.ErrRelayLimit) {
			t.Errorf("%s: %v blamed on the relay's limit", name, err)
		}
	}
}

func TestATargetOfAnotherKindIsNotAskedAboutFiles(t *testing.T) {
	config.FileSetValue("elsewhere", "type", "local")
	t.Cleanup(func() { config.DeleteRemote("elsewhere") })
	peerfs.Use(func() peerfs.Peer { return refusing{direct: reached.(direct), err: group.ErrNotDirect} })
	defer peerfs.Use(func() peerfs.Peer { return reached })
	if err := peerfs.CarriesFiles(context.Background(), "elsewhere"); err != nil {
		t.Errorf("a local target was asked about files: %v", err)
	}
}

// away fails every call, stream and upload with err, as the group does once
// the member has left the network and the relay.
type away struct{ err error }

func (a away) Call(context.Context, string, string, string, []byte) (int, []byte, error) {
	return 0, nil, a.err
}

func (a away) Stream(context.Context, string, string) (int, io.ReadCloser, error) {
	return 0, nil, a.err
}

func (a away) Upload(context.Context, string, string, io.Reader, int64) (int, []byte, error) {
	return 0, nil, a.err
}

func TestEveryCallToAMemberThatIsAwayReadsAsAConnectionThatDidNotGetThrough(t *testing.T) {
	ctx := context.Background()
	for name, cause := range map[string]error{
		"no route":         fmt.Errorf("%w", group.ErrUnreachable),
		"relay lost it":    relay.ErrAway,
		"relay cut it off": relay.ErrCutOff,
	} {
		peerfs.Use(func() peerfs.Peer { return away{cause} })
		f := newFs(t, ":arrowloop-peer,member="+cellar+",share=docs:")
		_, listed := f.List(ctx, "")
		_, found := f.NewObject(ctx, "note.txt")
		made := f.Mkdir(ctx, "new")
		_, put := operations.Rcat(ctx, f, "photo.jpg", io.NopCloser(strings.NewReader("pixels")), time.Now(), nil)
		peerfs.Use(func() peerfs.Peer { return reached })

		for what, err := range map[string]error{"listing": listed, "stat": found, "mkdir": made, "upload": put} {
			if f := failure.OfError(err); f == nil || f.Code != failure.Unreachable {
				t.Errorf("%s, %s: %v reads as %+v, want a connection that did not get through", name, what, err, f)
			}
		}
	}
}
