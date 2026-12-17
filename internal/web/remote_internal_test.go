package web

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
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
	for _, p := range []string{"/api/signin/v1/accounts", "/signin/oidc/start", "/api/signin/v1/../v1/me", "/remote/abc/", "/remote-enter/x", "/api/remote/abc/ticket"} {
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
	f, ok := feeds.add("member", func() {})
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
