package web_test

import (
	"context"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/rclone/rclone/fs/config"

	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// lockedTargets saves a target, locks it with password and forgets the
// password as a restart does.
func lockedTargets(t *testing.T, password string) remotes.Password {
	t.Helper()
	t.Setenv("RCLONE_CONFIG_PASS", "")
	savedNAS(t)
	t.Cleanup(config.ClearConfigPassword)
	if err := config.SetConfigPassword(password); err != nil {
		t.Fatal(err)
	}
	config.SaveConfig()
	config.ClearConfigPassword()
	remotes.Install()
	return remotes.PasswordBeside(filepath.Join(t.TempDir(), "arrowloop.json"), testKey)
}

func startGate(t *testing.T) (*web.StartGate, *httptest.Server) {
	t.Helper()
	gate := web.NewStartGate(fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<html>the arrowloop interface</html>")},
	}, nil)
	srv := httptest.NewServer(gate)
	t.Cleanup(srv.Close)
	return gate, srv
}

func targetsSecret(p remotes.Password) web.StartSecret {
	return web.StartSecret{For: "targets", Open: p.Open, Wrong: remotes.ErrWrongPassword}
}

func isClosed(given <-chan struct{}) bool {
	select {
	case <-given:
		return true
	default:
		return false
	}
}

func TestTheInterfaceAsksForThePasswordWhileTheTargetsAreLocked(t *testing.T) {
	gate, srv := startGate(t)
	given := gate.Ask(targetsSecret(lockedTargets(t, "open sesame")))
	if status, body := sendKey(t, sameSite(), srv, http.MethodGet, web.HealthPath, ""); status != http.StatusOK || !strings.Contains(body, `"waitsFor":"targets"`) {
		t.Errorf("the start page is told %d %s", status, body)
	}
	if status, body := sendKey(t, sameSite(), srv, http.MethodGet, "/", ""); status != http.StatusOK || !strings.Contains(body, "the arrowloop interface") {
		t.Errorf("the page = %d %s", status, body)
	}
	if status, body := sendKey(t, sameSite(), srv, http.MethodGet, "/api/jobs", ""); status != http.StatusLocked || !strings.Contains(body, `"startLocked"`) {
		t.Errorf("the jobs = %d %s", status, body)
	}
	if isClosed(given) {
		t.Error("the targets count as open without a password")
	}
}

func TestTheRightPasswordOpensTheGate(t *testing.T) {
	password := lockedTargets(t, "open sesame")
	gate, srv := startGate(t)
	given := gate.Ask(targetsSecret(password))
	started := time.Now()
	if status, body := sendKey(t, sameSite(), srv, http.MethodPost, "/api/start-secret", `{"for":"targets","secret":"wrong"}`); status != http.StatusForbidden || !strings.Contains(body, `"startSecret"`) {
		t.Fatalf("a wrong password = %d %s", status, body)
	}
	if took := time.Since(started); took < 500*time.Millisecond {
		t.Errorf("a wrong password is answered after %v, fast enough to try many", took)
	}
	if isClosed(given) {
		t.Fatal("a wrong password opened the targets")
	}
	if status, body := sendKey(t, sameSite(), srv, http.MethodPost, "/api/start-secret", `{"for":"targets","secret":"open sesame"}`); status != http.StatusOK {
		t.Fatalf("the password = %d %s", status, body)
	}
	if !isClosed(given) {
		t.Fatal("the right password left the targets closed")
	}
	// A second window sends its own answer while the engine still starts.
	if status, body := sendKey(t, sameSite(), srv, http.MethodPost, "/api/start-secret", `{"for":"targets","secret":"wrong"}`); status != http.StatusOK {
		t.Errorf("a password after the right one = %d %s", status, body)
	}
	if host, _ := config.FileGetValue("nas", "host"); host != "nas.lan" {
		t.Error("the target is not readable")
	}
	config.ClearConfigPassword()
	if password.Waiting() {
		t.Error("the next start asks again")
	}
}

func TestTheGateGivesWayToTheEngine(t *testing.T) {
	gate, srv := startGate(t)
	gate.Through(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) }))
	for _, path := range []string{"/", "/api/jobs", web.HealthPath} {
		if status, _ := sendKey(t, sameSite(), srv, http.MethodGet, path, ""); status != http.StatusTeapot {
			t.Errorf("%s = %d after the engine started", path, status)
		}
	}
}

func TestTheAnswerToTheLastQuestionIsNoAnswerToTheNext(t *testing.T) {
	gate, srv := startGate(t)
	var tried []string
	secret := func(name string) web.StartSecret {
		return web.StartSecret{For: name, Wrong: remotes.ErrWrongPassword, Open: func(s string) error {
			tried = append(tried, name+" "+s)
			return nil
		}}
	}
	key := gate.Ask(secret("key"))
	sendKey(t, sameSite(), srv, http.MethodPost, "/api/start-secret", `{"for":"key","secret":"first"}`)
	if !isClosed(key) {
		t.Fatal("the key's password did not pass")
	}
	targets := gate.Ask(secret("targets"))
	sendKey(t, sameSite(), srv, http.MethodPost, "/api/start-secret", `{"for":"key","secret":"first"}`)
	if isClosed(targets) || len(tried) != 1 {
		t.Errorf("tried %q, the targets open %v", tried, isClosed(targets))
	}
}

func TestThePageAnswersWhileAPasswordIsTried(t *testing.T) {
	gate, _ := startGate(t)
	trying, done := make(chan struct{}, 8), make(chan struct{})
	gate.Ask(web.StartSecret{For: "key", Wrong: remotes.ErrWrongPassword, Open: func(string) error {
		trying <- struct{}{}
		<-done
		return remotes.ErrWrongPassword
	}})
	from := func(ctx context.Context, addr, method, path string) <-chan int {
		answered := make(chan int, 1)
		go func() {
			req := httptest.NewRequestWithContext(ctx, method, path, strings.NewReader(`{"for":"key","secret":"x"}`))
			req.RemoteAddr = addr
			rec := httptest.NewRecorder()
			gate.ServeHTTP(rec, req)
			answered <- rec.Code
		}()
		return answered
	}
	within := func(what string, answered <-chan int, want int) {
		t.Helper()
		select {
		case got := <-answered:
			if got != want {
				t.Errorf("%s = %d, want %d", what, got, want)
			}
		case <-time.After(5 * time.Second):
			t.Errorf("%s got no answer", what)
		}
	}

	ctx := t.Context()
	first := from(ctx, "192.0.2.1:1000", http.MethodPost, "/api/start-secret")
	<-trying
	within("the start page", from(ctx, "192.0.2.9:1", http.MethodGet, web.HealthPath), http.StatusOK)
	within("a second try from the same address", from(ctx, "192.0.2.1:1001", http.MethodPost, "/api/start-secret"), http.StatusTooManyRequests)

	gone, leave := context.WithCancel(ctx)
	left := from(gone, "192.0.2.2:1000", http.MethodPost, "/api/start-secret")
	owner := from(ctx, "192.0.2.3:1000", http.MethodPost, "/api/start-secret")
	time.Sleep(50 * time.Millisecond)
	leave()
	select {
	case <-left:
	case <-time.After(5 * time.Second):
		t.Error("a caller that left still waits its turn")
	}
	close(done)
	within("the first try", first, http.StatusForbidden)
	within("a try from another address", owner, http.StatusForbidden)
	if len(trying) != 1 {
		t.Errorf("%d more passwords were tried, want the one from the address that waited", len(trying))
	}
}

func TestAddressesOfOneIPv6NetworkTryPasswordsAsOne(t *testing.T) {
	gate, _ := startGate(t)
	trying, done := make(chan struct{}, 8), make(chan struct{})
	gate.Ask(web.StartSecret{For: "key", Wrong: remotes.ErrWrongPassword, Open: func(string) error {
		trying <- struct{}{}
		<-done
		return nil
	}})
	post := func(addr string) int {
		req := httptest.NewRequestWithContext(t.Context(), http.MethodPost, "/api/start-secret", strings.NewReader(`{"for":"key","secret":"x"}`))
		req.RemoteAddr = addr
		rec := httptest.NewRecorder()
		gate.ServeHTTP(rec, req)
		return rec.Code
	}
	first := make(chan int, 1)
	go func() { first <- post("[2001:db8:1:2::1]:1000") }()
	<-trying
	time.AfterFunc(3*time.Second, func() { close(done) })
	if got := post("[2001:db8:1:2::2]:1000"); got != http.StatusTooManyRequests {
		t.Errorf("a second address of the network = %d, want 429", got)
	}
	<-first
}
