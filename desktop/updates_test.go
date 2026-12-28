package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/desktop/update"
	"github.com/junkerderprovinz/arrowloop/internal/boot"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// releaseKey signs the releases releaseServer offers.
var releaseKey = ed25519.NewKeyFromSeed(bytes.Repeat([]byte{1}, ed25519.SeedSize))

// releaseServer stands in for GitHub with tag as the latest release, whose
// file for this platform holds "program " and the tag.
func releaseServer(t *testing.T, tag string) *httptest.Server {
	return releaseServerSignedFor(t, tag, tag)
}

// releaseServerSignedFor is releaseServer whose signature is one for signed.
func releaseServerSignedFor(t *testing.T, tag, signed string) *httptest.Server {
	t.Helper()
	asset := update.Assets[runtime.GOOS+"/"+runtime.GOARCH]
	body := []byte("program " + tag)
	sum := sha256.Sum256(body)
	sums := fmt.Appendf(nil, "%s  %s\n", hex.EncodeToString(sum[:]), asset)
	sig := ed25519.Sign(releaseKey, update.SignedMessage(update.Repo, strings.TrimPrefix(signed, "v"), sums))
	var srv *httptest.Server
	mux := http.NewServeMux()
	mux.HandleFunc("GET /repos/"+update.Repo+"/releases/latest", func(w http.ResponseWriter, r *http.Request) {
		type file struct {
			Name string `json:"name"`
			URL  string `json:"browser_download_url"`
		}
		json.NewEncoder(w).Encode(map[string]any{
			"tag_name": tag,
			"assets": []file{
				{asset, srv.URL + "/download/" + asset},
				{update.ChecksumsFile, srv.URL + "/download/" + update.ChecksumsFile},
				{update.SignatureFile, srv.URL + "/download/" + update.SignatureFile},
			},
		})
	})
	mux.HandleFunc("GET /download/"+asset, func(w http.ResponseWriter, r *http.Request) { w.Write(body) })
	mux.HandleFunc("GET /download/"+update.ChecksumsFile, func(w http.ResponseWriter, r *http.Request) { w.Write(sums) })
	mux.HandleFunc("GET /download/"+update.SignatureFile, func(w http.ResponseWriter, r *http.Request) {
		fmt.Fprintln(w, base64.StdEncoding.EncodeToString(sig))
	})
	srv = httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv
}

// noServer fails the test when anything asks it.
func noServer(t *testing.T) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		t.Errorf("asked GitHub for %s", r.URL.Path)
		http.NotFound(w, r)
	}))
	t.Cleanup(srv.Close)
	return srv
}

// restarts counts the restarts an updater asks for.
type restarts struct {
	mu sync.Mutex
	n  int
}

func (r *restarts) restart() {
	r.mu.Lock()
	r.n++
	r.mu.Unlock()
}

func (r *restarts) count() int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.n
}

// testUpdater is the updater of a 3.0.1 release whose program is a file in a
// fresh folder and whose releases come from srv. Its installed copy, if the
// test makes it one, holds the version inPlace returns.
func testUpdater(t *testing.T, srv *httptest.Server) (*updater, *restarts) {
	t.Helper()
	version := boot.Version
	boot.Version = "v3.0.1"
	t.Cleanup(func() { boot.Version = version })

	up := newUpdater(deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json")), log.New(io.Discard, "", 0), func(string) {})
	up.u.API = srv.URL
	up.u.Keys = []string{base64.StdEncoding.EncodeToString(releaseKey.Public().(ed25519.PublicKey))}
	up.u.Client = srv.Client()
	up.u.Path = filepath.Join(t.TempDir(), "ArrowLoop.exe")
	if err := os.WriteFile(up.u.Path, []byte("program v3.0.1"), 0o755); err != nil {
		t.Fatal(err)
	}
	up.inPlace = func() string { return "3.0.1" }
	up.task = func(context.Context) error {
		t.Error("ran the scheduled task")
		return nil
	}
	up.elevate = func() error {
		t.Error("asked for an administrator")
		return nil
	}
	every := inPlaceEvery
	inPlaceEvery = time.Millisecond
	t.Cleanup(func() { inPlaceEvery = every })

	r := &restarts{}
	up.restart = r.restart
	return up, r
}

// settled waits for an update started by hand to end, and returns where it
// stands.
func settled(t *testing.T, up *updater, r *restarts) (status struct {
	Ready, Failed string
	Current       bool
	Restarts      int
}) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for up.Status().Busy {
		if time.Now().After(deadline) {
			t.Fatal("Update now never finished")
		}
		time.Sleep(time.Millisecond)
	}
	// A version in place is followed by the restart, a moment after the status.
	for up.Status().Ready != "" && r.count() == 0 && time.Now().Before(deadline) {
		time.Sleep(time.Millisecond)
	}
	s := up.Status()
	status.Ready, status.Failed, status.Current, status.Restarts = s.Ready, s.Failed, s.Current, r.count()
	return status
}

func TestUpdateNowPutsTheNewReleaseInPlaceAndRestarts(t *testing.T) {
	up, r := testUpdater(t, releaseServer(t, "v3.0.2"))

	up.Start()
	got := settled(t, up, r)

	if got.Restarts != 1 {
		t.Errorf("restarted %d times, want once", got.Restarts)
	}
	if got.Ready != "3.0.2" || got.Failed != "" {
		t.Errorf("status %+v, want 3.0.2 ready", got)
	}
	if data, _ := os.ReadFile(up.u.Path); string(data) != "program v3.0.2" {
		t.Errorf("the program holds %q", data)
	}
}

func TestUpdateNowWithNothingNewerSaysSoAndKeepsRunning(t *testing.T) {
	up, r := testUpdater(t, releaseServer(t, "v3.0.1"))

	up.Start()
	got := settled(t, up, r)

	if got.Restarts != 0 {
		t.Errorf("restarted %d times with nothing newer", got.Restarts)
	}
	if !got.Current || got.Ready != "" || got.Failed != "" {
		t.Errorf("status %+v, want up to date", got)
	}
}

func TestUpdateNowRestartsIntoAVersionAlreadyInPlace(t *testing.T) {
	up, r := testUpdater(t, noServer(t))
	up.ready("3.0.2")

	up.Start()
	if got := settled(t, up, r); got.Restarts != 1 {
		t.Errorf("restarted %d times, want once", got.Restarts)
	}
}

func TestAFailedUpdateNowSaysWhyAndKeepsRunning(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Error(w, "down", http.StatusBadGateway)
	}))
	defer srv.Close()
	up, r := testUpdater(t, srv)

	up.Start()
	got := settled(t, up, r)

	if got.Restarts != 0 || got.Failed == "" || got.Current {
		t.Errorf("status %+v after GitHub failed", got)
	}
}

func TestUpdateNowRefusesAReleaseSignedForAnotherVersion(t *testing.T) {
	for _, installed := range []bool{false, true} {
		up, r := testUpdater(t, releaseServerSignedFor(t, "v3.0.2", "v3.0.0"))
		if installed {
			installedAt(t, up, "3.0.1")
		}

		up.Start()
		got := settled(t, up, r)

		if got.Restarts != 0 || got.Ready != "" || got.Failed == "" {
			t.Errorf("installed %v: status %+v, want a refusal", installed, got)
		}
		if code := up.Status().FailedCode; code != web.UpdateUnsigned {
			t.Errorf("installed %v: code %q, want %q", installed, code, web.UpdateUnsigned)
		}
		if data, _ := os.ReadFile(up.u.Path); string(data) != "program v3.0.1" {
			t.Errorf("installed %v: the program holds %q", installed, data)
		}
	}
}

// installedAt makes up the copy installed for all users, at version until
// put records a newer one, with its switch in a shared file as the installer
// leaves it.
func installedAt(t *testing.T, up *updater, version string) (put func(string)) {
	t.Helper()
	up.settings.KeepAutoUpdateIn(filepath.Join(t.TempDir(), "settings.json"))
	var mu sync.Mutex
	up.installed = true
	up.inPlace = func() string {
		mu.Lock()
		defer mu.Unlock()
		return version
	}
	return func(v string) {
		mu.Lock()
		version = v
		mu.Unlock()
	}
}

func TestTheInstalledCopyUpdatesNowThroughTheScheduledTask(t *testing.T) {
	up, r := testUpdater(t, releaseServer(t, "v3.0.2"))
	put := installedAt(t, up, "3.0.1")
	var ran atomic.Int32
	up.task = func(context.Context) error {
		ran.Add(1)
		put("3.0.2")
		return nil
	}

	up.Start()
	got := settled(t, up, r)

	if ran.Load() != 1 || got.Restarts != 1 || got.Ready != "3.0.2" {
		t.Errorf("task ran %d times, status %+v, want one run and a restart into 3.0.2", ran.Load(), got)
	}
}

func TestTheInstalledCopyAsksForAnAdministratorWhenWindowsRefusesTheTask(t *testing.T) {
	up, r := testUpdater(t, releaseServer(t, "v3.0.2"))
	put := installedAt(t, up, "3.0.1")
	up.task = func(context.Context) error { return fmt.Errorf("start the update task: %w", errTaskRefused) }
	up.elevate = func() error {
		put("3.0.2")
		return nil
	}

	up.Start()
	if got := settled(t, up, r); got.Restarts != 1 || got.Ready != "3.0.2" {
		t.Errorf("status %+v, want a restart into 3.0.2", got)
	}
}

// The task skips its runs while the switch is off, but takes a request Update
// now leaves just before it starts the task.
func TestTheInstalledCopyUpdatesNowThroughTheTaskWithUpdatesSwitchedOff(t *testing.T) {
	up, r := testUpdater(t, releaseServer(t, "v3.0.2"))
	shared := filepath.Join(t.TempDir(), "settings.json")
	if err := os.WriteFile(shared, []byte(`{"autoUpdate":false}`), 0o644); err != nil {
		t.Fatal(err)
	}
	put := installedAt(t, up, "3.0.1")
	up.settings.KeepAutoUpdateIn(shared)
	var asked atomic.Bool
	up.task = func(context.Context) error {
		asked.Store(!deskset.UpdateRequested(shared).IsZero())
		put("3.0.2")
		return nil
	}

	up.Start()
	if got := settled(t, up, r); !asked.Load() || got.Restarts != 1 {
		t.Errorf("the task found a request: %v, status %+v", asked.Load(), got)
	}
	if deskset.ReadAutoUpdate(shared) {
		t.Error("Update now switched automatic updates on")
	}
}

func TestTheInstalledCopyAsksForAnAdministratorWhenItCannotLeaveTheRequest(t *testing.T) {
	up, r := testUpdater(t, releaseServer(t, "v3.0.2"))
	put := installedAt(t, up, "3.0.1")
	up.settings.KeepAutoUpdateIn(filepath.Join(t.TempDir(), "missing", "settings.json"))
	up.elevate = func() error {
		put("3.0.2")
		return nil
	}

	up.Start()
	if got := settled(t, up, r); got.Restarts != 1 || got.Ready != "3.0.2" {
		t.Errorf("status %+v, want a restart into 3.0.2", got)
	}
}

func TestTheInstalledCopySaysSoWhenTheTaskPutsNothingInPlace(t *testing.T) {
	up, r := testUpdater(t, releaseServer(t, "v3.0.2"))
	installedAt(t, up, "3.0.1")
	up.task = func(context.Context) error { return nil }

	up.Start()
	got := settled(t, up, r)

	if got.Restarts != 0 || !strings.Contains(got.Failed, "3.0.2") {
		t.Errorf("status %+v, want a failure naming 3.0.2", got)
	}
}

func TestTheInstalledCopyRestartsIntoWhatTheDailyTaskPutInPlace(t *testing.T) {
	up, r := testUpdater(t, noServer(t))
	installedAt(t, up, "3.0.2")

	up.Start()
	if got := settled(t, up, r); got.Restarts != 1 {
		t.Errorf("restarted %d times, want once", got.Restarts)
	}
}

func TestTheInstalledCopyHasTheTaskRemoveTheProgramAnUpdateReplaced(t *testing.T) {
	up, _ := testUpdater(t, noServer(t))
	exe := filepath.Join(t.TempDir(), "ArrowLoop.exe")
	ran := 0
	up.task = func(context.Context) error {
		ran++
		return nil
	}

	up.clearOld(context.Background(), exe)
	if ran != 0 {
		t.Errorf("ran the task %d times with nothing left behind", ran)
	}
	if err := os.WriteFile(exe+".old", nil, 0o644); err != nil {
		t.Fatal(err)
	}
	up.clearOld(context.Background(), exe)
	if ran != 1 {
		t.Errorf("ran the task %d times for the .old, want once", ran)
	}
}

// Starting the program must never ask for an administrator just to tidy up.
func TestTidyingUpAfterARestartNeverAsksForAnAdministrator(t *testing.T) {
	up, _ := testUpdater(t, noServer(t))
	exe := filepath.Join(t.TempDir(), "ArrowLoop.exe")
	if err := os.WriteFile(exe+".old", nil, 0o644); err != nil {
		t.Fatal(err)
	}
	up.task = func(context.Context) error { return errTaskRefused }

	up.clearOld(context.Background(), exe)
}

func TestAFailedDailyCheckIsTriedAgainSoon(t *testing.T) {
	good := releaseServer(t, "v3.1.0")
	var asked atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if asked.Add(1) == 1 {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		good.Config.Handler.ServeHTTP(w, r)
	}))
	t.Cleanup(srv.Close)
	up, _ := testUpdater(t, srv)
	first, retry := firstCheck, retryEvery
	firstCheck, retryEvery = time.Millisecond, time.Millisecond
	t.Cleanup(func() { firstCheck, retryEvery = first, retry })

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go up.run(ctx)
	deadline := time.Now().Add(5 * time.Second)
	for up.Status().Ready == "" {
		if time.Now().After(deadline) {
			t.Fatalf("no update in place after %d requests", asked.Load())
		}
		time.Sleep(10 * time.Millisecond)
	}
	if up.Status().Ready != "3.1.0" {
		t.Fatalf("ready %q, want 3.1.0", up.Status().Ready)
	}
}
