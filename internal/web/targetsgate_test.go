package web_test

import (
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configfile"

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
	configfile.Install()
	return remotes.PasswordBeside(filepath.Join(t.TempDir(), "arrowloop.json"), testKey)
}

func targetsGate(t *testing.T, password remotes.Password) (*web.TargetsGate, *httptest.Server) {
	t.Helper()
	gate := web.NewTargetsGate(password, fstest.MapFS{
		"index.html": &fstest.MapFile{Data: []byte("<html>the arrowloop interface</html>")},
	}, nil)
	srv := httptest.NewServer(gate)
	t.Cleanup(srv.Close)
	return gate, srv
}

func isOpen(gate *web.TargetsGate) bool {
	select {
	case <-gate.Opened():
		return true
	default:
		return false
	}
}

func TestTheInterfaceAsksForThePasswordWhileTheTargetsAreLocked(t *testing.T) {
	gate, srv := targetsGate(t, lockedTargets(t, "open sesame"))
	if status, body := sendKey(t, sameSite(), srv, http.MethodGet, web.HealthPath, ""); status != http.StatusOK || !strings.Contains(body, `"targetsLocked":true`) {
		t.Errorf("the start page is told %d %s", status, body)
	}
	if status, body := sendKey(t, sameSite(), srv, http.MethodGet, "/", ""); status != http.StatusOK || !strings.Contains(body, "the arrowloop interface") {
		t.Errorf("the page = %d %s", status, body)
	}
	if status, body := sendKey(t, sameSite(), srv, http.MethodGet, "/api/jobs", ""); status != http.StatusLocked || !strings.Contains(body, `"targetsLocked"`) {
		t.Errorf("the jobs = %d %s", status, body)
	}
	if isOpen(gate) {
		t.Error("the targets count as open without a password")
	}
}

func TestTheRightPasswordOpensTheGate(t *testing.T) {
	password := lockedTargets(t, "open sesame")
	gate, srv := targetsGate(t, password)
	started := time.Now()
	if status, body := sendKey(t, sameSite(), srv, http.MethodPost, "/api/targets-password", `{"password":"wrong"}`); status != http.StatusForbidden || !strings.Contains(body, `"targetsPassword"`) {
		t.Fatalf("a wrong password = %d %s", status, body)
	}
	if took := time.Since(started); took < 500*time.Millisecond {
		t.Errorf("a wrong password is answered after %v, fast enough to try many", took)
	}
	if isOpen(gate) {
		t.Fatal("a wrong password opened the targets")
	}
	if status, body := sendKey(t, sameSite(), srv, http.MethodPost, "/api/targets-password", `{"password":"open sesame"}`); status != http.StatusOK {
		t.Fatalf("the password = %d %s", status, body)
	}
	if !isOpen(gate) {
		t.Fatal("the right password left the targets closed")
	}
	// A second window sends its own answer while the engine still starts.
	if status, body := sendKey(t, sameSite(), srv, http.MethodPost, "/api/targets-password", `{"password":"wrong"}`); status != http.StatusOK {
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
	gate, srv := targetsGate(t, remotes.Password{})
	gate.Through(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusTeapot) }))
	for _, path := range []string{"/", "/api/jobs", web.HealthPath} {
		if status, _ := sendKey(t, sameSite(), srv, http.MethodGet, path, ""); status != http.StatusTeapot {
			t.Errorf("%s = %d after the engine started", path, status)
		}
	}
}
