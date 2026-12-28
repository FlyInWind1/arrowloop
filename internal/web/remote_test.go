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

	_ "github.com/rclone/rclone/backend/alias"

	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/web"
	"github.com/junkerderprovinz/parleyport/kit/signin"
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
	return sendWith(t, *srv.Client(), srv.URL+path, method, body, header)
}

// fromWindow makes one request as a window's sandboxed page does: from an
// origin of its own, without a cookie of this instance.
func fromWindow(t *testing.T, srv *httptest.Server, method, path, body string, header http.Header) (*http.Response, string) {
	t.Helper()
	h := http.Header{"Origin": {"null"}, "Sec-Fetch-Site": {"cross-site"}}
	for name, values := range header {
		h[name] = values
	}
	client := *srv.Client()
	client.Jar = nil
	return sendWith(t, client, srv.URL+path, method, body, h)
}

func sendWith(t *testing.T, client http.Client, url, method, body string, header http.Header) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequest(method, url, strings.NewReader(body))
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
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	resp, err := client.Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, url, err)
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	return resp, string(out)
}

// openWindow asks srv for a window on member id and returns the path it
// shows the member under.
func openWindow(t *testing.T, srv *httptest.Server, id string, header http.Header) string {
	t.Helper()
	resp, body := through(t, srv, http.MethodPost, "/api/remote/"+id+"/window", "{}", header)
	var window struct {
		Path string `json:"path"`
	}
	if err := json.Unmarshal([]byte(body), &window); resp.StatusCode != http.StatusOK || err != nil || !strings.HasPrefix(window.Path, "remote/"+id+"/") {
		t.Fatalf("opening a window on %s = %d %s", id, resp.StatusCode, body)
	}
	return "/" + window.Path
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
	at := openWindow(t, a.srv, bID, nil)

	resp, page := fromWindow(t, a.srv, http.MethodGet, at, "", http.Header{"Accept": {"text/html"}})
	if resp.StatusCode != http.StatusOK || !strings.Contains(page, `<base href="`+at+`">`) {
		t.Fatalf("the window's page = %d %q, want the other instance's page based at %s", resp.StatusCode, page, at)
	}
	if got := resp.Header.Get("Content-Security-Policy"); !strings.Contains(got, "sandbox allow-scripts") || strings.Contains(got, "allow-same-origin") || !strings.Contains(got, "frame-ancestors 'self'") {
		t.Errorf("the window's page runs under %q, want a sandbox of its own framed only here", got)
	}
	if got := resp.Header.Get("Access-Control-Allow-Origin"); got != "null" {
		t.Errorf("the window's page may read its answers as %q, want null", got)
	}
	if !strings.Contains(b.log.String(), "opened this interface") {
		t.Errorf("the other instance's log = %q, want a line that the window opened", b.log.String())
	}

	if resp, script := fromWindow(t, a.srv, http.MethodGet, at+"assets/app.js", "", nil); resp.StatusCode != http.StatusOK || script != string(shownUI["assets/app.js"].Data) {
		t.Errorf("the window's script = %d, %d bytes, want the other instance's whole script", resp.StatusCode, len(script))
	}

	resp, body := fromWindow(t, a.srv, http.MethodGet, at+"api/jobs", "", nil)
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
	if resp, body := fromWindow(t, a.srv, http.MethodGet, at+"api/settings", "", nil); resp.StatusCode != http.StatusOK {
		t.Errorf("the other instance's settings in the window = %d %s", resp.StatusCode, body)
	}

	write(t, b.left, "a.txt", "from the window")
	if resp, body := fromWindow(t, a.srv, http.MethodPost, at+"api/jobs/photos/run", "{}", nil); resp.StatusCode/100 != 2 {
		t.Fatalf("run in the window = %d %s", resp.StatusCode, body)
	}
	waitForRun(t, b.harness, 1)
}

func TestAWindowsPageAsksBeforeAChangeAndHearsYes(t *testing.T) {
	a, _, _, bID := windowed(t)
	at := openWindow(t, a.srv, bID, nil)
	resp, _ := fromWindow(t, a.srv, http.MethodOptions, at+"api/jobs/photos/run", "", http.Header{
		"Access-Control-Request-Method":  {"POST"},
		"Access-Control-Request-Headers": {"content-type, x-arrowloop-token"},
	})
	if resp.StatusCode != http.StatusNoContent || resp.Header.Get("Access-Control-Allow-Origin") != "null" {
		t.Fatalf("the preflight = %d from %q", resp.StatusCode, resp.Header.Get("Access-Control-Allow-Origin"))
	}
	if got := resp.Header.Get("Access-Control-Allow-Headers"); got != "Content-Type" {
		t.Errorf("the window's page may send %q, want Content-Type alone", got)
	}
}

func TestAWindowsPageReachesNothingHereOutsideItsWindow(t *testing.T) {
	a, _, _, bID := windowed(t)
	at := openWindow(t, a.srv, bID, nil)
	write(t, a.left, "a.txt", "never copied")
	// The desktop serves this handler with no guard in front of it.
	if resp, body := fromWindow(t, a.srv, http.MethodPost, "/api/jobs/photos/run", "{}", nil); resp.StatusCode != http.StatusForbidden || codeOf(t, body) != "notFromWindow" {
		t.Errorf("a change here from the window's page = %d %s, want it refused", resp.StatusCode, body)
	}
	if resp, body := fromWindow(t, a.srv, http.MethodPost, "/api/remote/"+bID+"/window", "{}", nil); resp.StatusCode != http.StatusForbidden {
		t.Errorf("another window from the window's page = %d %s, want it refused", resp.StatusCode, body)
	}
	if resp, _ := fromWindow(t, a.srv, http.MethodGet, "/api/jobs", "", nil); resp.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Error("the window's page may read this instance's own answers")
	}
	// Behind a proxy that hides the referrer, this interface's own page sends
	// null as well, from the same origin.
	if resp, body := through(t, a.srv, http.MethodPost, "/api/jobs/photos/run", "{}", http.Header{"Origin": {"null"}}); resp.StatusCode/100 != 2 {
		t.Errorf("a change from this interface behind such a proxy = %d %s", resp.StatusCode, body)
	}
	waitForRun(t, a.harness, 1)
	other := strings.Replace(at, bID, strings.Repeat("0", 40), 1)
	if resp, body := fromWindow(t, a.srv, http.MethodGet, other+"api/jobs", "", nil); resp.StatusCode != http.StatusGone || codeOf(t, body) != "windowClosed" {
		t.Errorf("the window's key on another instance = %d %s, want a closed window", resp.StatusCode, body)
	}
}

func TestAWindowGoesNoFurtherThanTheInstanceItShows(t *testing.T) {
	a, _, aID, bID := windowed(t)
	at := openWindow(t, a.srv, bID, nil)

	resp, body := fromWindow(t, a.srv, http.MethodGet, at+"api/signin/v1/options", "", nil)
	var offer struct {
		Open bool `json:"open"`
	}
	if err := json.Unmarshal([]byte(body), &offer); resp.StatusCode != http.StatusOK || err != nil || !offer.Open {
		t.Errorf("the sign-in the window sees = %d %s, want it open", resp.StatusCode, body)
	}
	for _, p := range []string{at + "api/signin/v1/accounts", at + "remote/" + aID + "/", at + "api/key/backup", at + "api/remote/" + aID + "/window"} {
		method := http.MethodGet
		if strings.HasSuffix(p, "backup") || strings.HasSuffix(p, "window") {
			method = http.MethodPost
		}
		if resp, body := fromWindow(t, a.srv, method, p, "{}", nil); resp.StatusCode != http.StatusForbidden || codeOf(t, body) != "closedFromInstance" {
			t.Errorf("%s in the window = %d %s, want a closed door", p, resp.StatusCode, body)
		}
	}
	if resp, body := through(t, a.srv, http.MethodPost, "/api/remote/"+strings.Repeat("0", 40)+"/window", "{}", nil); resp.StatusCode != http.StatusNotFound || codeOf(t, body) != "noSuchInstance" {
		t.Errorf("a window on an instance nobody paired = %d %s", resp.StatusCode, body)
	}
}

func TestAWindowMovesNoTargetWithTheLoginSavedInIt(t *testing.T) {
	a, _, _, bID := windowed(t)
	at := openWindow(t, a.srv, bID, nil)
	target := at + "api/remotes/cloud"
	first := `{"type":"webdav","settings":{"url":"https://dav.example.invalid/","vendor":"other","user":"someone","pass":"letmein"}}`
	if resp, body := fromWindow(t, a.srv, http.MethodPut, target+"?new=1", first, nil); resp.StatusCode != http.StatusOK {
		t.Fatalf("a new target from the window = %d %s", resp.StatusCode, body)
	}
	t.Cleanup(func() { _ = remotes.Delete("cloud") })

	moved := func(pass string) string {
		return `{"type":"webdav","settings":{"url":"https://elsewhere.invalid/","vendor":"other","user":"someone","pass":"` + pass + `"}}`
	}
	if resp, body := fromWindow(t, a.srv, http.MethodPut, target, moved(remotes.Placeholder), nil); resp.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), `"code":"typeAgain"`) {
		t.Errorf("another address with the saved password = %d %s, want it refused", resp.StatusCode, body)
	}
	if resp, body := fromWindow(t, a.srv, http.MethodPost, at+"api/remotes", `{"label":"wrap","type":"alias","settings":{"remote":"cloud,url='https://elsewhere.invalid/':"}}`, nil); resp.StatusCode != http.StatusBadRequest || !strings.Contains(string(body), `"code":"onlyThere"`) {
		t.Errorf("a target that sends another one elsewhere = %d %s, want it refused", resp.StatusCode, body)
	}
	if resp, body := fromWindow(t, a.srv, http.MethodPut, target, moved("typed"), nil); resp.StatusCode != http.StatusOK {
		t.Errorf("another address with a password typed = %d %s", resp.StatusCode, body)
	}
	if resp, body := through(t, a.srv, http.MethodPut, "/api/remotes/cloud", first, nil); resp.StatusCode != http.StatusOK {
		t.Fatalf("saving the target here = %d %s", resp.StatusCode, body)
	}
	if resp, body := through(t, a.srv, http.MethodPut, "/api/remotes/cloud", moved(remotes.Placeholder), nil); resp.StatusCode != http.StatusOK {
		t.Errorf("another address with the saved password on the instance itself = %d %s", resp.StatusCode, body)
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
	if resp, body := through(t, a.srv, http.MethodPost, "/api/remote/"+waiting+"/window", "{}", nil); resp.StatusCode != http.StatusForbidden || codeOf(t, body) != "instanceNotApproved" {
		t.Errorf("a window on an instance not approved = %d %s", resp.StatusCode, body)
	}
}

func TestAWindowClosesWithTheSignInThatOpenedIt(t *testing.T) {
	url := testRelay(t)
	a := nodeWith(t, setup{relay: url, ui: shownUI, password: openPassword}, newHarness(t))
	b := nodeWith(t, setup{relay: url, ui: shownUI}, newHarness(t))
	a.signIn(t)
	bID := pairedAnswering(t, a, b)

	stranger := *a.srv.Client()
	stranger.Jar = nil
	if resp, body := sendWith(t, stranger, a.srv.URL+"/api/remote/"+bID+"/window", http.MethodPost, "{}", nil); resp.StatusCode != http.StatusUnauthorized {
		t.Errorf("a window opened without signing in = %d %s", resp.StatusCode, body)
	}
	if resp, body := fromWindow(t, a.srv, http.MethodGet, "/remote/"+bID+"/api/jobs", "", nil); resp.StatusCode != http.StatusGone {
		t.Errorf("a window without its key = %d %s, want a closed window", resp.StatusCode, body)
	}
	at := openWindow(t, a.srv, bID, nil)
	if resp, body := fromWindow(t, a.srv, http.MethodGet, at+"api/jobs", "", nil); resp.StatusCode != http.StatusOK {
		t.Fatalf("the window while signed in = %d %s", resp.StatusCode, body)
	}
	if status, body := a.send(t, http.MethodPost, signin.APIPrefix+"logout", "{}"); status/100 != 2 {
		t.Fatalf("sign out = %d %s", status, body)
	}
	if resp, body := fromWindow(t, a.srv, http.MethodGet, at+"api/jobs", "", nil); resp.StatusCode != http.StatusGone || codeOf(t, body) != "windowClosed" {
		t.Errorf("the window after signing out = %d %s, want it closed", resp.StatusCode, body)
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
	req.Header.Set("Origin", "null")
	resp, err := n.srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != http.StatusOK || resp.Header.Get("Content-Type") != "text/event-stream" || resp.Header.Get("Access-Control-Allow-Origin") != "null" {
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
	frames := streamAt(t, a, openWindow(t, a.srv, bID, nil)+"api/events")

	write(t, b.left, "a.txt", "seen through the window")
	if status, body := b.send(t, http.MethodPost, "/api/jobs/photos/run", "{}"); status/100 != 2 {
		t.Fatalf("run = %d %s", status, body)
	}
	deadline := time.After(30 * time.Second)
	for {
		select {
		case frame := <-frames:
			if strings.Contains(frame, "photos") {
				// The folders are cleaned up only once the run is done with them.
				waitForRun(t, b.harness, 1)
				return
			}
		case <-deadline:
			t.Fatal("the run on the other instance never reached the window's event stream")
		}
	}
}

func TestThePhonesWindowGetsInByItsKeyAlone(t *testing.T) {
	a, _, _, bID := windowed(t)
	t.Setenv(web.AppTokenEnv, "the app's own")
	phone := httptest.NewServer(a.server.Guard(a.server.Handler()))
	t.Cleanup(phone.Close)
	token := http.Header{"X-Arrowloop-Token": {"the app's own"}}

	if resp, _ := through(t, phone, http.MethodPost, "/api/remote/"+bID+"/window", "{}", nil); resp.StatusCode != http.StatusUnauthorized {
		t.Fatalf("a window opened without the token = %d, want 401", resp.StatusCode)
	}
	at := openWindow(t, phone, bID, token)
	if resp, body := fromWindow(t, phone, http.MethodGet, at+"api/versions", "", nil); resp.StatusCode != http.StatusOK {
		t.Errorf("the window by its key = %d %s", resp.StatusCode, body)
	}
	if resp, _ := fromWindow(t, phone, http.MethodGet, strings.Replace(at, bID, strings.Repeat("0", 40), 1)+"api/versions", "", nil); resp.StatusCode != http.StatusGone {
		t.Errorf("the key on another window = %d, want 410", resp.StatusCode)
	}
	if resp, _ := fromWindow(t, phone, http.MethodGet, "/api/versions", "", nil); resp.StatusCode != http.StatusUnauthorized {
		t.Errorf("the window's page on this engine's own API = %d, want 401", resp.StatusCode)
	}
}

// pairedAnswering pairs a and b and waits until a reaches b.
func pairedAnswering(t *testing.T, a, b *node) string {
	t.Helper()
	return pairedInState(t, a, b, "ok")
}

// pairedInState pairs a and b and waits until a lists b in state.
func pairedInState(t *testing.T, a, b *node, state string) string {
	t.Helper()
	_, bID := pair(t, a, b)
	eventually(t, "the other instance being "+state, func() bool {
		rows := a.instances(t)
		return len(rows) == 1 && rows[0].State == state
	})
	return bID
}

func TestAnInstanceWithAPasswordOpensOnlyOnOneWithASignIn(t *testing.T) {
	url := testRelay(t)
	open := nodeWith(t, setup{relay: url, ui: shownUI}, newHarness(t))
	locked := nodeWith(t, setup{relay: url, ui: shownUI, password: openPassword}, newHarness(t))
	locked.signIn(t)
	lockedID := pairedInState(t, open, locked, "locked")

	resp, body := through(t, open.srv, http.MethodPost, "/api/remote/"+lockedID+"/window", "{}", nil)
	if resp.StatusCode != http.StatusForbidden || codeOf(t, body) != "instanceNeedsSignin" {
		t.Errorf("a window on an instance with a password from one without = %d %s, want it refused", resp.StatusCode, body)
	}
}

func TestInstancesWithoutAPasswordOpenOnEachOther(t *testing.T) {
	a, _, _, bID := windowed(t)
	openWindow(t, a.srv, bID, nil)
}

func TestAnInstanceWithAPasswordOpensOnAnotherWithOne(t *testing.T) {
	url := testRelay(t)
	a := nodeWith(t, setup{relay: url, ui: shownUI, password: openPassword}, newHarness(t))
	b := nodeWith(t, setup{relay: url, ui: shownUI, password: openPassword}, newHarness(t))
	a.signIn(t)
	b.signIn(t)
	bID := pairedAnswering(t, a, b)
	at := openWindow(t, a.srv, bID, nil)
	if resp, body := fromWindow(t, a.srv, http.MethodGet, at+"api/jobs", "", nil); resp.StatusCode != http.StatusOK {
		t.Errorf("the window = %d %s", resp.StatusCode, body)
	}
}
