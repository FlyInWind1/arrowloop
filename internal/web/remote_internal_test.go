package web

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/rand"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestAWindowsRequestCarriesNoCookieOrCredential(t *testing.T) {
	req, ok := remoteRequest(context.Background(), remoteAsk{
		Method: http.MethodGet,
		Target: "/api/jobs?x=1",
		Prefix: "/remote/abc/",
		Header: http.Header{
			"Accept":            {"application/json"},
			"Cookie":            {"arrowloop_session=secret"},
			"Authorization":     {"Bearer secret"},
			"X-Arrowloop-Token": {"secret"},
			"X-Forwarded-For":   {"10.0.0.1"},
		},
	}, nil)
	if !ok {
		t.Fatal("a plain request of a window was refused")
	}
	for _, name := range []string{"Cookie", "Authorization", "X-Arrowloop-Token", "X-Forwarded-For"} {
		if got := req.Header.Get(name); got != "" {
			t.Errorf("%s reached the instance as %q", name, got)
		}
	}
	if req.Header.Get("Accept") != "application/json" || req.Header.Get("X-Forwarded-Prefix") != "/remote/abc/" {
		t.Errorf("the request's headers = %v, want Accept and the window's prefix", req.Header)
	}
	if req.RemoteAddr != remoteFarAway || req.Host != "" || req.URL.RawQuery != "x=1" {
		t.Errorf("the request comes from %q for host %q with query %q", req.RemoteAddr, req.Host, req.URL.RawQuery)
	}
}

func TestAWindowAsksForAPathHereAndNothingElse(t *testing.T) {
	for target, want := range map[string]bool{
		"/":                    true,
		"/api/jobs?name=a%2Fb": true,
		"/assets/index-1.js":   true,
		"":                     false,
		"api/jobs":             false,
		"//elsewhere/api/jobs": false,
		"http://elsewhere/":    false,
		"/api\\jobs":           false,
		"/api/jobs\r\nX-A: b":  false,
	} {
		if _, ok := remoteTarget(target); ok != want {
			t.Errorf("target %q taken = %v, want %v", target, ok, want)
		}
	}
	for prefix, want := range map[string]bool{
		"/remote/abc/":        true,
		"/proxy/remote/abc/":  true,
		"/":                   false,
		"/remote/abc":         false,
		"/remote/../abc/":     false,
		"/remote/a b/":        false,
		`/remote/"><script>/`: false,
	} {
		if remotePrefixOK(prefix) != want {
			t.Errorf("prefix %q taken = %v, want %v", prefix, !want, want)
		}
	}
}

func TestAWindowSendsTheBrowserNowhereElse(t *testing.T) {
	for loc, want := range map[string]string{
		"./":                 "./",
		"/remote/abc/jobs":   "/remote/abc/jobs",
		"/jobs":              "/remote/abc/jobs",
		"https://elsewhere/": "",
		"//elsewhere/":       "",
	} {
		rec := httptest.NewRecorder()
		writeRemoteHead(rec, remoteAnswer{Status: http.StatusFound, Header: http.Header{"Location": {loc}, "Set-Cookie": {"a=b"}}}, "/remote/abc/")
		if got := rec.Header().Get("Location"); got != want {
			t.Errorf("Location %q reached the browser as %q, want %q", loc, got, want)
		}
		if rec.Header().Get("Set-Cookie") != "" {
			t.Error("a cookie of the other instance reached the browser")
		}
	}
}

func TestAnInstanceFromBeforeTheWindowIsNamedAsSuch(t *testing.T) {
	rec := httptest.NewRecorder()
	writeMemberRefusal(rec, http.StatusNotFound, []byte(`{"error":"no such address for the group: GET /api/remote/call"}`))
	if rec.Code != http.StatusNotImplemented || !strings.Contains(rec.Body.String(), "instanceTooOld") {
		t.Errorf("an older instance's answer = %d %s", rec.Code, rec.Body)
	}
	rec = httptest.NewRecorder()
	writeMemberRefusal(rec, http.StatusBadRequest, []byte(`{"code":"badRemoteAsk"}`))
	if rec.Code != http.StatusBadRequest || !strings.Contains(rec.Body.String(), "badRemoteAsk") {
		t.Errorf("a refusal of the window's route = %d %s, want it passed on", rec.Code, rec.Body)
	}
}

func TestAWindowNeedsNoPasswordOfTheInstanceItShows(t *testing.T) {
	dir := t.TempDir()
	s := &Server{SignIn: OpenSignInAt(t, dir, []byte("0123456789abcdef0123456789abcdef"), "correct horse battery", "")}
	ui := s.remoteUI()

	rec := httptest.NewRecorder()
	ui.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/signin/v1/options", nil))
	var offer struct {
		Open     bool `json:"open"`
		SignedIn bool `json:"signedIn"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &offer); err != nil || !offer.Open {
		t.Errorf("the sign-in a window sees = %s, want it open", rec.Body)
	}
	for _, p := range []string{"/api/signin/v1/accounts", "/signin/oidc/start", "/api/signin/v1/../v1/me", "/remote/abc/", "/api/remote/abc/window"} {
		rec := httptest.NewRecorder()
		ui.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, p, nil))
		if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), closedFromInstance) {
			t.Errorf("%s in a window = %d %s, want a closed door", p, rec.Code, rec.Body)
		}
	}
	rec = httptest.NewRecorder()
	ui.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/versions", nil))
	if rec.Code != http.StatusOK {
		t.Errorf("the API in a window = %d %s, want it open without a password", rec.Code, rec.Body)
	}
}

func TestAWindowsCallComesFromAnInstanceAlone(t *testing.T) {
	s := &Server{}
	for _, serve := range []http.HandlerFunc{s.groupRemoteCall, s.groupRemoteFeed} {
		rec := httptest.NewRecorder()
		serve(rec, httptest.NewRequest(http.MethodPost, remoteCallPath, strings.NewReader("{}")))
		if rec.Code != http.StatusForbidden {
			t.Errorf("a call without an instance behind it = %d %s", rec.Code, rec.Body)
		}
	}
}

func TestAnEventStreamFarBehindItsWindowEnds(t *testing.T) {
	var feeds remoteFeeds
	f, ok := feeds.add("member", true, func() {})
	if !ok {
		t.Fatal("no stream started")
	}
	if feeds.get(f.id, "another") != nil {
		t.Error("another instance follows a stream it never opened")
	}
	w := &feedWriter{f: f}
	if _, err := w.Write(make([]byte, maxFeedBacklog)); err != nil {
		t.Fatalf("a stream up to its backlog: %v", err)
	}
	if _, err := w.Write([]byte("one more")); err == nil {
		t.Fatal("a stream past its backlog went on")
	}
	if feeds.get(f.id, "member") != nil {
		t.Error("a stream that ended is still followed")
	}
	for range 2 {
		data, _ := f.take()
		if len(data) > maxFeedStep {
			t.Errorf("one step carried %d bytes, more than %d", len(data), maxFeedStep)
		}
	}
	if _, done := f.take(); !done {
		t.Error("the stream does not say it ended once everything was taken")
	}
}

func TestAWindowsKeyEndsUnusedOldOrWithWhatKeptItOpen(t *testing.T) {
	var o remoteOpener
	now := time.Now()
	signedIn := true
	key := o.window("b", func() bool { return signedIn }, now)
	if !o.open(key, "b", now.Add(windowIdle/2)) {
		t.Fatal("a fresh window does not open")
	}
	if o.open(key, "c", now) || o.open("guess", "b", now) {
		t.Error("a key opens another window, or a guess opens one")
	}
	if !o.open(key, "b", now.Add(windowIdle)) {
		t.Error("a window in use closed as if unused")
	}
	if o.open(key, "b", now.Add(2*windowIdle+time.Second)) {
		t.Error("a window unused for longer than windowIdle is still open")
	}

	key = o.window("b", func() bool { return signedIn }, now)
	for at := now; at.Before(now.Add(windowLife)); at = at.Add(windowIdle / 2) {
		o.open(key, "b", at)
	}
	if o.open(key, "b", now.Add(windowLife+time.Second)) {
		t.Error("a window in use outlived windowLife")
	}

	key = o.window("b", func() bool { return signedIn }, now)
	signedIn = false
	if o.open(key, "b", now) {
		t.Error("a window outlived the sign-in that opened it")
	}
	signedIn = true
	if o.open(key, "b", now) {
		t.Error("a closed window opened again")
	}
}

func TestTheLeastUsedWindowGoesOnceThereAreAsManyAsMayBe(t *testing.T) {
	var o remoteOpener
	now := time.Now()
	always := func() bool { return true }
	first := o.window("b", always, now)
	for i := 1; i < maxWindows; i++ {
		o.window("b", always, now.Add(time.Duration(i)*time.Millisecond))
	}
	o.window("b", always, now.Add(time.Second))
	if len(o.windows) != maxWindows {
		t.Errorf("%d windows stand, want %d", len(o.windows), maxWindows)
	}
	if o.open(first, "b", now.Add(time.Second)) {
		t.Error("the least used window is still open")
	}
}

func TestAnEventStreamOfAWindowFromAnUnguardedInstanceIsRefused(t *testing.T) {
	s := &Server{SignIn: OpenSignInAt(t, t.TempDir(), []byte("0123456789abcdef0123456789abcdef"), "correct horse battery", "")}
	rec := httptest.NewRecorder()
	s.openFeed(rec, "caller", remoteAsk{Method: http.MethodGet, Target: "/api/events", Prefix: "/remote/abc/key/"})
	if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "instanceNeedsSignin") {
		t.Errorf("the stream = %d %s, want it refused", rec.Code, rec.Body)
	}
}

func TestAWindowLeavesTheGroupTheSettingsFileAndTheProgramAlone(t *testing.T) {
	closed := []string{
		"DELETE /api/connect",
		"POST /api/connect/activate",
		"POST /api/connect/join",
		"POST /api/connect/reveal",
		"DELETE /api/connect/members/abc",
		"POST /api/connect/devices/abc/approve",
		"POST /api/connect/devices/abc/refuse",
		"PUT /api/relay/config",
		"PUT /api/fortress/permissions",
		"POST /api/fortress/join",
		"POST /api/fortress/phrase",
		"POST /api/fortress/phrase/show",
		"DELETE /api/fortress",
		"GET /api/instances/abc/places",
		"POST /api/instances/abc/jobs/photos/run",
		"PUT /api/instances/abc/jobs/photos/config",
		"GET /api/config/raw",
		"PUT /api/config/raw",
		"POST /api/config/restore",
		"GET /api/config/waiting",
		"POST /api/config/waiting",
		"DELETE /api/config/waiting",
		"GET /api/config/backups/a.json",
		"POST /api/import",
		"POST /api/import/check",
		"GET /api/window/update",
		"POST /api/window/update",
		"POST /api/window/restart",
		"POST /api/key/backup",
		"POST /api/remote/abc/window",
		"GET /api/diagnostics",
		"GET /api/signin/v1/accounts",
		"PUT /api/x/../relay/config",
	}
	open := []string{
		"GET /api/connect",
		"PUT /api/connect",
		"GET /api/relay/config",
		"GET /api/fortress",
		"PUT /api/fortress/device",
		"GET /api/instances",
		"GET /api/config",
		"PUT /api/config",
		"GET /api/config/backups",
		"GET /api/jobs",
		"POST /api/jobs/photos/run",
	}
	for _, route := range closed {
		method, p, _ := strings.Cut(route, " ")
		if !closedToWindow(method, p) {
			t.Errorf("%s is open to a window", route)
		}
	}
	for _, route := range open {
		method, p, _ := strings.Cut(route, " ")
		if closedToWindow(method, p) {
			t.Errorf("%s is closed to a window", route)
		}
	}
}

func TestAWindowSeesNoPhraseOnAnInstanceWithoutAPassword(t *testing.T) {
	s := &Server{SignIn: OpenSignInAt(t, t.TempDir(), []byte("0123456789abcdef0123456789abcdef"), "", "")}
	for _, route := range []string{"POST /api/connect/reveal", "POST /api/fortress/phrase/show"} {
		method, p, _ := strings.Cut(route, " ")
		rec := httptest.NewRecorder()
		s.remoteUI().ServeHTTP(rec, httptest.NewRequest(method, p, strings.NewReader("{}")))
		if rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), closedFromInstance) {
			t.Errorf("%s in a window = %d %s, want a closed door", route, rec.Code, rec.Body)
		}
	}
}

// record writes body for a window in chunks, as a route does, under
// contentType.
func record(gzipped bool, contentType string, body []byte) *remoteRecorder {
	rec := &remoteRecorder{header: http.Header{"Content-Type": {contentType}}, gzip: gzipped}
	for len(body) > 0 {
		n := min(len(body), 32<<10)
		if _, err := rec.Write(body[:n]); err != nil {
			break
		}
		body = body[n:]
	}
	return rec
}

func TestTextLargerThanAnAnswerTravelsPacked(t *testing.T) {
	script := bytes.Repeat([]byte("console.log('arrowloop')\n"), 2*maxRemoteAnswer/25)
	rec := record(true, "text/javascript", script)
	out := rec.done()
	if rec.over || len(out) > maxRemoteAnswer || rec.header.Get("Content-Encoding") != "gzip" {
		t.Fatalf("%d bytes of text came out as %d bytes, over %v, encoded %q", len(script), len(out), rec.over, rec.header.Get("Content-Encoding"))
	}
	z, err := gzip.NewReader(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	if got, err := io.ReadAll(z); err != nil || !bytes.Equal(got, script) {
		t.Errorf("the packed text reads back as %d bytes, %v", len(got), err)
	}
}

func TestAnAnswerLargerThanOneCallCarriesIsNotKept(t *testing.T) {
	noise := make([]byte, maxRemoteAnswer+1)
	if _, err := rand.Read(noise); err != nil {
		t.Fatal(err)
	}
	for name, rec := range map[string]*remoteRecorder{
		"a file":                         record(true, "application/octet-stream", noise),
		"text to a browser without gzip": record(false, "text/plain", bytes.Repeat([]byte("a"), maxRemoteAnswer+1)),
		"text that does not pack":        record(true, "text/plain", noise),
	} {
		if rec.done(); !rec.over || rec.body.Len() > maxRemoteAnswer+64<<10 {
			t.Errorf("%s: over %v with %d bytes kept", name, rec.over, rec.body.Len())
		}
	}
}

func TestShortTextTravelsAsItIs(t *testing.T) {
	rec := record(true, "application/json", []byte(`{"jobs":[]}`))
	if out := rec.done(); string(out) != `{"jobs":[]}` || rec.header.Get("Content-Encoding") != "" {
		t.Errorf("short text came out as %q, encoded %q", out, rec.header.Get("Content-Encoding"))
	}
}

func TestAPageTheFortressOpenedGetsNoDiagnostics(t *testing.T) {
	if !closedToOpened(http.MethodGet, "/api/diagnostics") {
		t.Error("GET /api/diagnostics is open to a page the fortress opened")
	}
}

func TestAnEventStreamEndsOnceItsInstanceIsUnguardedAndThisOneHasAPassword(t *testing.T) {
	var s Server
	f, ok := s.feeds.add("caller", false, func() {})
	if !ok {
		t.Fatal("no stream started")
	}
	next := func() *httptest.ResponseRecorder {
		rec := httptest.NewRecorder()
		s.nextOfFeed(rec, httptest.NewRequest(http.MethodPost, remoteFeedPath, nil), f)
		return rec
	}
	if _, err := (&feedWriter{f: f}).Write([]byte("data: 1\n\n")); err != nil {
		t.Fatal(err)
	}
	if rec := next(); rec.Code != http.StatusOK {
		t.Fatalf("a step while neither has a password = %d %s", rec.Code, rec.Body)
	}
	s.SignIn = OpenSignInAt(t, t.TempDir(), []byte("0123456789abcdef0123456789abcdef"), "correct horse battery", "")
	if rec := next(); rec.Code != http.StatusForbidden || !strings.Contains(rec.Body.String(), "instanceNeedsSignin") {
		t.Errorf("a step once this instance has a password = %d %s, want it refused", rec.Code, rec.Body)
	}
	if s.feeds.get(f.id, "caller") != nil {
		t.Error("the refused stream goes on")
	}
}

func TestAPageTheFortressOpenedLeavesTheGroupTheRelayAndTheSettingsFileAlone(t *testing.T) {
	for route, want := range map[string]bool{
		"DELETE /api/connect":                     true,
		"POST /api/connect/activate":              true,
		"POST /api/connect/join":                  true,
		"POST /api/connect/devices/abc/approve":   true,
		"PUT /api/relay/config":                   true,
		"DELETE /api/fortress":                    true,
		"PUT /api/fortress/permissions":           true,
		"POST /api/fortress/phrase":               true,
		"GET /api/config/raw":                     true,
		"PUT /api/config/raw":                     true,
		"POST /api/config/restore":                true,
		"POST /api/config/waiting":                true,
		"PUT /api/x/../relay/config":              true,
		"GET /api/connect":                        false,
		"PUT /api/connect":                        false,
		"GET /api/relay/config":                   false,
		"GET /api/fortress":                       false,
		"PUT /api/fortress/device":                false,
		"PUT /api/config":                         false,
		"POST /api/jobs/photos/run":               false,
		"POST /api/instances/abc/jobs/photos/run": false,
	} {
		method, p, _ := strings.Cut(route, " ")
		if got := closedToOpened(method, p); got != want {
			t.Errorf("%s closed to an opened page = %v, want %v", route, got, want)
		}
	}
}
