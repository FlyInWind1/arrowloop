package cli

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/rclone/rclone/fs/config"

	"github.com/junkerderprovinz/arrowloop/internal/container"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/peerfs"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// The phone app keeps /api/events open for as long as a screen is showing, and
// restarts the engine whenever the authorities installed in Android's settings
// change. A shutdown that waits for the stream to end on its own takes the
// whole timeout and fails.
func TestShutdownEndsAnOpenEventStream(t *testing.T) {
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	streaming := make(chan struct{})
	server := newHTTPServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		close(streaming)
		<-r.Context().Done()
	}))
	go server.Serve(listener)

	resp, err := http.Get("http://" + listener.Addr().String() + "/api/events")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	<-streaming
	go bufio.NewReader(resp.Body).ReadString('\n')

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	began := time.Now()
	if err := server.Shutdown(ctx); err != nil {
		t.Fatalf("shutdown: %v", err)
	}
	if took := time.Since(began); took > time.Second {
		t.Errorf("shutdown took %v with a stream open", took)
	}
}

// Podman marks a container with /run/.containerenv instead of Docker's
// /.dockerenv, and the image runs the same under both.
func TestAPodmanContainerSaysItIsAContainer(t *testing.T) {
	dir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(dir, "run"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "run", ".containerenv"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	was := container.Root
	container.Root = dir
	t.Cleanup(func() { container.Root = was })
	if got := deployment(); got != "container" {
		t.Errorf("deployment = %q, want container", got)
	}
}

// A job that runs at start goes off the moment the scheduler starts, so the
// web interface has to hold the way to the group by then. Without one it is
// in no group, which is what the run should say.
func TestAPairedDeviceJobRunAtStartFindsTheWebInterfaceHoldingTheGroup(t *testing.T) {
	o, _ := setup(t, map[string]any{"name": "phone", "runAtStart": true})
	body, err := os.ReadFile(o.Config)
	if err != nil {
		t.Fatal(err)
	}
	var cfg map[string]any
	if err := json.Unmarshal(body, &cfg); err != nil {
		t.Fatal(err)
	}
	cfg["jobs"].([]any)[0].(map[string]any)["right"] = ":arrowloop-peer,member=cellar,share=docs:"
	if body, err = json.Marshal(cfg); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(o.Config, body, 0o644); err != nil {
		t.Fatal(err)
	}
	// The first load writes the job ids into the file. Done here, it cannot
	// replace the file under the engine's own read, which Windows refuses.
	settled, err := job.Load(o.Config)
	if err != nil {
		t.Fatal(err)
	}
	phone, ok := settled.Find("phone")
	if !ok {
		t.Fatal("no job called phone")
	}
	t.Cleanup(func() { peerfs.Use(nil) })

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- o.cmdWeb(ctx, []string{"-addr", "127.0.0.1:0"}) }()
	defer func() {
		cancel()
		if err := <-done; err != nil {
			t.Errorf("web: %v", err)
		}
	}()

	deadline := time.Now().Add(30 * time.Second)
	for {
		if got := recentRuns(t, settled.History, phone.Key()); len(got) > 0 {
			if !strings.Contains(got[0].Err, peerfs.ErrNoGroup.Error()) {
				t.Errorf("the run at start failed with %q, want %q", got[0].Err, peerfs.ErrNoGroup)
			}
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the job set to run at start did not run")
		}
		time.Sleep(50 * time.Millisecond)
	}
}

// The phone app lets the system pick the port, so no other app can wait on it.
func TestTheEngineWritesDownWhereItListens(t *testing.T) {
	o, _ := setup(t)
	file := filepath.Join(t.TempDir(), "engine.address")
	t.Setenv(envAddrFile, file)

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- o.cmdWeb(ctx, []string{"-addr", "127.0.0.1:0", "-no-schedule"}) }()
	defer func() {
		cancel()
		if err := <-done; err != nil {
			t.Errorf("web: %v", err)
		}
	}()

	var addr []byte
	for deadline := time.Now().Add(30 * time.Second); len(addr) == 0; time.Sleep(20 * time.Millisecond) {
		if time.Now().After(deadline) {
			t.Fatal("the engine wrote no address")
		}
		addr, _ = os.ReadFile(file)
	}
	webAt{t: t, addr: string(addr)}.answers(http.StatusOK)

	short, end := context.WithTimeout(ctx, 5*time.Second)
	defer end()
	if err := o.cmdWeb(short, []string{"-addr", "127.0.0.1:0", "-no-schedule"}); err == nil {
		t.Error("a second engine started beside the first")
	}
	if now, _ := os.ReadFile(file); !bytes.Equal(now, addr) {
		t.Errorf("the second engine changed the address from %s to %s", addr, now)
	}
}

// lockedRclone puts a locked rclone configuration in force, its password
// forgotten as after a restart.
func lockedRclone(t *testing.T, password string) {
	t.Helper()
	t.Setenv("RCLONE_CONFIG_PASS", "")
	was := config.GetConfigPath()
	conf := filepath.Join(t.TempDir(), "rclone.conf")
	if err := config.SetConfigPassword(password); err != nil {
		t.Fatal(err)
	}
	file, err := os.Create(conf)
	if err != nil {
		t.Fatal(err)
	}
	if err := config.Encrypt(strings.NewReader("[nas]\ntype = webdav\nurl = https://nas.lan\n"), file); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	config.ClearConfigPassword()
	if err := config.SetConfigPath(conf); err != nil {
		t.Fatal(err)
	}
	remotes.Install()
	t.Cleanup(func() {
		config.ClearConfigPassword()
		_ = config.SetConfigPath(was)
		remotes.Install()
	})
}

// loadAlone reads the configuration as a command does that asks nobody.
func loadAlone(o Options) (*job.Config, error) {
	box, err := o.box(o.Config)
	if err != nil {
		return nil, err
	}
	return o.load(context.Background(), box, o.Config)
}

func TestTheEngineStartsOnceSomebodyTypesThePasswordOfTheTargets(t *testing.T) {
	o, _ := setup(t, map[string]any{"name": "docs"})
	lockedRclone(t, "open sesame")
	t.Cleanup(func() { peerfs.Use(nil) })

	if _, err := loadAlone(o); err == nil {
		t.Error("a command runs on targets it cannot read")
	}

	web := startWeb(t, o)
	web.answers(http.StatusLocked)
	if status := web.send(http.MethodPost, "text/plain", "/api/start-secret", `{"for":"targets","secret":"open sesame"}`); status != http.StatusUnsupportedMediaType {
		t.Errorf("a form of another site = %d", status)
	}
	if status := web.send(http.MethodPost, "application/json", "/api/start-secret", `{"for":"targets","secret":"open sesame"}`); status != http.StatusOK {
		t.Fatalf("the password = %d", status)
	}
	web.answers(http.StatusOK)

	config.ClearConfigPassword()
	if _, err := loadAlone(o); err != nil {
		t.Errorf("a command after the password was typed once: %v", err)
	}
}

// webAt is `arrowloop web` running for the length of a test.
type webAt struct {
	t    *testing.T
	addr string
	stop func()
}

func startWeb(t *testing.T, o Options) webAt {
	t.Helper()
	probe, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	addr := probe.Addr().String()
	probe.Close()

	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() { done <- o.cmdWeb(ctx, []string{"-addr", addr, "-no-schedule"}) }()
	stop := sync.OnceFunc(func() {
		cancel()
		if err := <-done; err != nil {
			t.Errorf("web: %v", err)
		}
	})
	t.Cleanup(stop)
	return webAt{t, addr, stop}
}

// answers waits until the jobs answer with status.
func (w webAt) answers(status int) {
	w.t.Helper()
	got := 0
	for deadline := time.Now().Add(30 * time.Second); time.Now().Before(deadline); time.Sleep(20 * time.Millisecond) {
		resp, err := http.Get("http://" + w.addr + "/api/jobs")
		if err != nil {
			continue
		}
		resp.Body.Close()
		if got = resp.StatusCode; got == status {
			return
		}
	}
	w.t.Fatalf("the jobs answer %d, want %d", got, status)
}

func (w webAt) send(method, contentType, path, body string) int {
	w.t.Helper()
	req, err := http.NewRequest(method, "http://"+w.addr+path, strings.NewReader(body))
	if err != nil {
		w.t.Fatal(err)
	}
	req.Header.Set("Content-Type", contentType)
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		w.t.Fatal(err)
	}
	_ = resp.Body.Close()
	return resp.StatusCode
}

// machine is a program whose system key store holds a secret of its own.
type machine byte

func (m machine) Get() ([]byte, error) { return bytes.Repeat([]byte{byte(m)}, 32), nil }
func (machine) Set([]byte) error       { return nil }
func (machine) Delete() error          { return nil }

func on(m machine) func(string) security.KeyStore {
	return func(string) security.KeyStore { return m }
}

func TestAConfigurationFromAnotherMachineAsksForItsPassword(t *testing.T) {
	o, out := setup(t, map[string]any{"name": "docs"})
	t.Cleanup(func() {
		peerfs.Use(nil)
		sealed.Use(nil, false)
	})
	o.KeyStore = on(1)
	first := startWeb(t, o)
	first.answers(http.StatusOK)
	if status := first.send(http.MethodPut, "application/json", "/api/signin/v1/me/password", `{"next":"open sesame"}`); status != http.StatusOK {
		t.Fatalf("setting the password = %d", status)
	}
	first.stop()
	if raw, err := os.ReadFile(o.Config); err != nil || bytes.Contains(raw, []byte("docs")) {
		t.Fatalf("the configuration is readable with a password: %s, %v", raw, err)
	}

	o.KeyStore = on(2)
	if _, err := loadAlone(o); err == nil || !strings.Contains(err.Error(), "another machine") {
		t.Errorf("a command on the moved configuration = %v", err)
	}
	moved := startWeb(t, o)
	moved.answers(http.StatusLocked)
	if status := moved.send(http.MethodPost, "application/json", "/api/start-secret", `{"for":"key","secret":"open sesame"}`); status != http.StatusOK {
		t.Fatalf("the password = %d", status)
	}
	moved.answers(http.StatusUnauthorized)
	moved.stop()
	if code := Main([]string{"jobs"}, o); code != 0 || !strings.Contains(out.String(), "docs") {
		t.Errorf("jobs after the password was typed once: exit %d, %s", code, out)
	}
}
