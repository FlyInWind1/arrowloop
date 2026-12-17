package web_test

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// shownUI is a built interface small enough to read in a test, with a script
// large enough to be packed on its way.
var shownUI = fstest.MapFS{
	"index.html":    {Data: []byte("<!doctype html><html><head><title>ArrowLoop</title></head><body></body></html>")},
	"assets/app.js": {Data: []byte(strings.Repeat("console.log('arrowloop')\n", 200))},
}

// windowed pairs two instances that serve their interface, and waits until
// the first one reaches the second.
func windowed(t *testing.T) (a, b *node, aID, bID string) {
	t.Helper()
	url := testRelay(t)
	a = nodeWith(t, setup{relay: url, ui: shownUI}, newHarness(t))
	b = nodeWith(t, setup{relay: url, ui: shownUI}, newHarness(t))
	aID, bID = pair(t, a, b)
	eventually(t, "the other instance answering", func() bool {
		rows := a.instances(t)
		return len(rows) == 1 && rows[0].State == "ok"
	})
	return a, b, aID, bID
}

// through makes one request as the browser's window does and returns the answer
// with its body read.
func through(t *testing.T, srv *httptest.Server, method, path, body string, header http.Header) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for name, values := range header {
		req.Header[name] = values
	}
	client := *srv.Client()
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	return resp, string(out)
}

func codeOf(t *testing.T, body string) string {
	t.Helper()
	var refusal struct {
		Code string `json:"code"`
	}
	if err := json.Unmarshal([]byte(body), &refusal); err != nil {
		t.Fatalf("%q is no refusal: %v", body, err)
	}
	return refusal.Code
}

func TestAWindowShowsTheWholeInterfaceOfAnotherInstance(t *testing.T) {
	a, b, _, bID := windowed(t)
	at := "/remote/" + bID + "/"

	resp, page := through(t, a.srv, http.MethodGet, at, "", http.Header{"Accept": {"text/html"}})
	if resp.StatusCode != http.StatusOK || !strings.Contains(page, `<base href="`+at+`">`) {
		t.Fatalf("the window's page = %d %q, want the other instance's page based at %s", resp.StatusCode, page, at)
	}
	if got := resp.Header.Get("Content-Security-Policy"); got != "frame-ancestors 'self'" {
		t.Errorf("the window may be framed by %q, want only this interface", got)
	}
	if got := resp.Header.Get("X-Frame-Options"); got != "SAMEORIGIN" {
		t.Errorf("X-Frame-Options = %q, want SAMEORIGIN", got)
	}
	if !strings.Contains(b.log.String(), "opened this interface") {
		t.Errorf("the other instance's log = %q, want a line that the window opened", b.log.String())
	}

	if resp, script := through(t, a.srv, http.MethodGet, at+"assets/app.js", "", nil); resp.StatusCode != http.StatusOK || script != string(shownUI["assets/app.js"].Data) {
		t.Errorf("the window's script = %d, %d bytes, want the other instance's whole script", resp.StatusCode, len(script))
	}

	resp, body := through(t, a.srv, http.MethodGet, at+"api/jobs", "", nil)
	var jobs []struct {
		Name string `json:"name"`
		Left string `json:"left"`
	}
	if err := json.Unmarshal([]byte(body), &jobs); resp.StatusCode != http.StatusOK || err != nil || len(jobs) != 1 {
		t.Fatalf("the window's job list = %d %q", resp.StatusCode, body)
	}
	if filepath.ToSlash(jobs[0].Left) != filepath.ToSlash(b.left) {
		t.Errorf("the window lists a job on %q, want the other instance's %q", jobs[0].Left, b.left)
	}

	// The settings are no route of the group, so only the window reaches them.
	if resp, body := through(t, a.srv, http.MethodGet, at+"api/settings", "", nil); resp.StatusCode != http.StatusOK {
		t.Errorf("the other instance's settings in the window = %d %s", resp.StatusCode, body)
	}

	write(t, b.left, "a.txt", "from the window")
	if resp, body := through(t, a.srv, http.MethodPost, at+"api/jobs/photos/run", "{}", nil); resp.StatusCode/100 != 2 {
		t.Fatalf("run in the window = %d %s", resp.StatusCode, body)
	}
	waitForRun(t, b.harness, 1)
}

func TestAWindowGoesNoFurtherThanTheInstanceItShows(t *testing.T) {
	a, _, aID, bID := windowed(t)
	at := "/remote/" + bID + "/"

	resp, body := through(t, a.srv, http.MethodGet, at+"api/signin/v1/options", "", nil)
	var offer struct {
		Open bool `json:"open"`
	}
	if err := json.Unmarshal([]byte(body), &offer); resp.StatusCode != http.StatusOK || err != nil || !offer.Open {
		t.Errorf("the sign-in the window sees = %d %s, want it open", resp.StatusCode, body)
	}
	for _, p := range []string{at + "api/signin/v1/accounts", at + "remote/" + aID + "/", at + "api/key/backup"} {
		method := http.MethodGet
		if strings.HasSuffix(p, "backup") {
			method = http.MethodPost
		}
		if resp, body := through(t, a.srv, method, p, "{}", nil); resp.StatusCode != http.StatusForbidden || codeOf(t, body) != "closedFromInstance" {
			t.Errorf("%s in the window = %d %s, want a closed door", p, resp.StatusCode, body)
		}
	}
	if resp, body := through(t, a.srv, http.MethodGet, "/remote/"+strings.Repeat("0", 40)+"/", "", nil); resp.StatusCode != http.StatusNotFound || codeOf(t, body) != "noSuchInstance" {
		t.Errorf("a window on an instance nobody paired = %d %s", resp.StatusCode, body)
	}
}

func TestOnlyAnApprovedInstanceOpensInAWindow(t *testing.T) {
	url := testRelay(t)
	a := nodeWith(t, setup{relay: url, ui: shownUI}, newHarness(t))
	b := nodeWith(t, setup{relay: url, ui: shownUI}, newHarness(t))
	_, made := a.send(t, http.MethodPost, "/api/connect/activate", "{}")
	var phrase struct {
		Phrase string `json:"phrase"`
	}
	if err := json.Unmarshal(made, &phrase); err != nil {
		t.Fatal(err)
	}
	if status, body := b.send(t, http.MethodPost, "/api/connect/join", `{"phrase":"`+phrase.Phrase+`"}`); status != http.StatusOK {
		t.Fatalf("join = %d %s", status, body)
	}
	eventually(t, "the other instance waiting for approval", func() bool { return len(a.connect(t).Pending) == 1 })
	waiting := a.connect(t).Pending[0].ID
	if resp, body := through(t, a.srv, http.MethodGet, "/remote/"+waiting+"/", "", nil); resp.StatusCode != http.StatusForbidden || codeOf(t, body) != "instanceNotApproved" {
		t.Errorf("a window on an instance not approved = %d %s", resp.StatusCode, body)
	}
}

// streamAt follows the event stream at path and hands over every frame.
func streamAt(t *testing.T, n *node, path string) <-chan string {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, n.srv.URL+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := n.srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "text/event-stream" {
		t.Fatalf("the event stream at %s = %d %q", path, resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	frames := make(chan string, 64)
	go func() {
		defer resp.Body.Close()
		lines := bufio.NewScanner(resp.Body)
		for lines.Scan() {
			if data, ok := strings.CutPrefix(lines.Text(), "data: "); ok {
				select {
				case frames <- data:
				default:
				}
			}
		}
	}()
	return frames
}

func TestAWindowFollowsTheRunsOfTheInstanceItShows(t *testing.T) {
	a, b, _, bID := windowed(t)
	frames := streamAt(t, a, "/remote/"+bID+"/api/events")

	write(t, b.left, "a.txt", "seen through the window")
	if status, body := b.send(t, http.MethodPost, "/api/jobs/photos/run", "{}"); status/100 != 2 {
		t.Fatalf("run = %d %s", status, body)
	}
	deadline := time.After(30 * time.Second)
	for {
		select {
		case frame := <-frames:
			if strings.Contains(frame, "photos") {
				return
			}
		case <-deadline:
			t.Fatal("the run on the other instance never reached the window's event stream")
		}
	}
}

func TestThePhonesWindowGetsInWithATicket(t *testing.T) {
	a, _, _, bID := windowed(t)
	t.Setenv(web.AppTokenEnv, "the app's own")
	phone := httptest.NewServer(a.server.Guard(a.server.Handler()))
	t.Cleanup(phone.Close)
	at := "/remote/" + bID + "/api/versions"

	if resp, _ := through(t, phone, http.MethodGet, at, "", nil); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("a window without the token or a ticket = %d, want 401", resp.StatusCode)
	}
	resp, body := through(t, phone, http.MethodPost, "/api/remote/"+bID+"/ticket", "{}", http.Header{"X-Arrowloop-Token": {"the app's own"}})
	var ticket struct {
		Path string `json:"path"`
	}
	if err := json.Unmarshal([]byte(body), &ticket); resp.StatusCode != http.StatusOK || err != nil || ticket.Path == "" {
		t.Fatalf("ticket = %d %s", resp.StatusCode, body)
	}
	resp, _ = through(t, phone, http.MethodGet, "/"+ticket.Path, "", nil)
	if resp.StatusCode != http.StatusSeeOther || resp.Header.Get("Location") != "/remote/"+bID+"/" {
		t.Fatalf("entering = %d to %q, want the window", resp.StatusCode, resp.Header.Get("Location"))
	}
	var pass *http.Cookie
	for _, c := range resp.Cookies() {
		if c.Name == "arrowloop_remote" {
			pass = c
		}
	}
	if pass == nil || pass.Path != "/remote/"+bID+"/" || !pass.HttpOnly || pass.SameSite != http.SameSiteStrictMode {
		t.Fatalf("the window's cookie = %+v, want one for that window alone", pass)
	}
	cookie := http.Header{"Cookie": {pass.Name + "=" + pass.Value}}
	if resp, body := through(t, phone, http.MethodGet, at, "", cookie); resp.StatusCode != http.StatusOK {
		t.Errorf("the window with its cookie = %d %s", resp.StatusCode, body)
	}
	if resp, _ := through(t, phone, http.MethodGet, "/remote/"+strings.Repeat("0", 40)+"/api/versions", "", cookie); resp.StatusCode != http.StatusUnauthorized {
		t.Errorf("the cookie on another window = %d, want 401", resp.StatusCode)
	}
	if resp, _ := through(t, phone, http.MethodGet, "/api/versions", "", cookie); resp.StatusCode != http.StatusUnauthorized {
		t.Errorf("the cookie on this instance's own API = %d, want 401", resp.StatusCode)
	}
	if resp, _ := through(t, phone, http.MethodGet, "/"+ticket.Path, "", nil); resp.StatusCode != http.StatusForbidden {
		t.Errorf("a ticket used twice = %d, want 403", resp.StatusCode)
	}
}
