package remotes

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	_ "github.com/rclone/rclone/backend/drive"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
)

// google stands in for Google's token endpoint and, as the proxy every
// connection of the target goes through, for the Drive API behind it.
type google struct {
	refuse bool

	mu       sync.Mutex
	refresh  []string
	bearers  []string
	proxy    *httptest.Server
	driveAPI *httptest.Server
}

func newGoogle(t *testing.T, refuse bool) *google {
	g := &google{refuse: refuse}
	g.driveAPI = httptest.NewTLSServer(http.HandlerFunc(g.drive))
	t.Cleanup(g.driveAPI.Close)
	g.proxy = httptest.NewServer(http.HandlerFunc(g.serve))
	t.Cleanup(g.proxy.Close)
	return g
}

func (g *google) serve(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodConnect {
		g.tunnel(w)
		return
	}
	if r.URL.Path != "/token" {
		http.NotFound(w, r)
		return
	}
	_ = r.ParseForm()
	g.mu.Lock()
	g.refresh = append(g.refresh, r.PostForm.Get("refresh_token"))
	g.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	if grant := r.PostForm.Get("grant_type"); grant != "refresh_token" {
		w.WriteHeader(http.StatusBadRequest)
		_, _ = fmt.Fprintf(w, `{"error":"unsupported_grant_type","error_description":"Invalid grant_type: %s"}`, grant)
		return
	}
	if g.refuse {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = io.WriteString(w, `{"error":"invalid_client","error_description":"Unauthorized"}`)
		return
	}
	_, _ = io.WriteString(w, `{"access_token":"fresh-access","token_type":"Bearer","expires_in":3599}`)
}

// asked returns the refresh tokens the token endpoint was sent and the
// bearers Drive was called with.
func (g *google) asked() (refresh, bearers []string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	return slices.Clone(g.refresh), slices.Clone(g.bearers)
}

// tunnel carries a CONNECT to www.googleapis.com on to the fake Drive API.
func (g *google) tunnel(w http.ResponseWriter) {
	api, err := net.Dial("tcp", g.driveAPI.Listener.Addr().String())
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	client, _, err := w.(http.Hijacker).Hijack()
	if err != nil {
		api.Close()
		return
	}
	_, _ = io.WriteString(client, "HTTP/1.1 200 Connection established\r\n\r\n")
	go func() { _, _ = io.Copy(api, client); api.Close() }()
	go func() { _, _ = io.Copy(client, api); client.Close() }()
}

func (g *google) drive(w http.ResponseWriter, r *http.Request) {
	g.mu.Lock()
	g.bearers = append(g.bearers, r.Header.Get("Authorization"))
	g.mu.Unlock()
	w.Header().Set("Content-Type", "application/json")
	switch r.URL.Path {
	case "/drive/v3/files/root":
		_, _ = io.WriteString(w, `{"id":"root-id"}`)
	case "/drive/v3/files":
		_, _ = io.WriteString(w, `{"files":[]}`)
	default:
		http.NotFound(w, r)
	}
}

// expiredDrive saves a Drive target whose token, pasted from `rclone
// authorize drive`, ran out an hour ago, and returns a context whose
// connections reach g.
func expiredDrive(t *testing.T, g *google, settings map[string]string) (string, context.Context) {
	t.Helper()
	ownConfig(t)
	listening.Do(listen)
	expired, _ := json.Marshal(map[string]any{
		"access_token":  "stale-access",
		"token_type":    "Bearer",
		"refresh_token": "refresh-1",
		"expiry":        time.Now().Add(-time.Hour).Format(time.RFC3339),
	})
	const name = "drive-after-an-hour"
	form := map[string]string{"token": string(expired), "token_url": "http://oauth2.googleapis.test/token", "scope": "drive"}
	for k, v := range settings {
		form[k] = v
	}
	if err := Save(name, "drive", form); err != nil {
		t.Fatalf("save: %v", err)
	}
	ctx, ci := rclonefs.AddConfig(context.Background())
	ci.HTTPProxy = g.proxy.URL
	ci.InsecureSkipVerify = true
	ci.LowLevelRetries = 1
	return name, ctx
}

func savedToken(t *testing.T) map[string]any {
	t.Helper()
	raw, err := os.ReadFile(config.GetConfigPath())
	if err != nil {
		t.Fatal(err)
	}
	for _, line := range strings.Split(string(raw), "\n") {
		if value, ok := strings.CutPrefix(line, "token = "); ok {
			token := map[string]any{}
			if err := json.Unmarshal([]byte(value), &token); err != nil {
				t.Fatalf("the saved token is not JSON: %v", err)
			}
			return token
		}
	}
	t.Fatalf("rclone.conf holds no token:\n%s", raw)
	return nil
}

func TestARunRenewsAnExpiredOAuthTokenAndKeepsTheNewOne(t *testing.T) {
	g := newGoogle(t, false)
	name, ctx := expiredDrive(t, g, map[string]string{"client_id": "own-id.apps.googleusercontent.com", "client_secret": "own-secret"})

	f, err := rclonefs.NewFs(ctx, name+":")
	if err != nil {
		t.Fatalf("open the target: %v", err)
	}
	if _, err := f.List(ctx, ""); err != nil {
		t.Fatalf("list the target: %v", err)
	}

	refresh, bearers := g.asked()
	if len(refresh) == 0 || refresh[0] != "refresh-1" {
		t.Fatalf("the token endpoint was asked with refresh tokens %q", refresh)
	}
	for _, bearer := range bearers {
		if bearer != "Bearer fresh-access" {
			t.Errorf("Drive was called with %q", bearer)
		}
	}
	token := savedToken(t)
	if token["access_token"] != "fresh-access" || token["refresh_token"] != "refresh-1" {
		t.Errorf("rclone.conf kept the token %v", token)
	}
	if expiry, _ := time.Parse(time.RFC3339Nano, token["expiry"].(string)); !expiry.After(time.Now()) {
		t.Errorf("the saved token runs out at %v", token["expiry"])
	}
}

func TestAClientTheProviderRefusesEndsTheRunWithoutAToken(t *testing.T) {
	g := newGoogle(t, true)
	name, ctx := expiredDrive(t, g, map[string]string{"client_secret": "a-secret-of-another-client"})

	_, err := rclonefs.NewFs(ctx, name+":")
	if err == nil {
		t.Fatal("the target opened with a refused client")
	}
	t.Logf("rclone: %v", err)
	if refresh, _ := g.asked(); len(refresh) == 0 {
		t.Error("the token endpoint was never asked")
	}
	for _, mark := range []string{"couldn't find root directory id", "couldn't fetch token", "invalid_client"} {
		if !strings.Contains(strings.ToLower(err.Error()), mark) {
			t.Errorf("the error does not say %q: %v", mark, err)
		}
	}
	if got := failure.Of(err.Error()); got == nil || got.Code != failure.SignInNotRenewed {
		t.Errorf("the failure reads as %+v", got)
	}
	if token := savedToken(t); token["access_token"] != "stale-access" {
		t.Errorf("rclone.conf holds the token %v", token)
	}
}

// workingDrive is a Drive form whose token, pasted from `rclone authorize
// drive`, still has most of its hour, and a context whose connections reach g.
func workingDrive(t *testing.T, g *google) (map[string]string, context.Context) {
	t.Helper()
	ownConfig(t)
	listening.Do(listen)
	token, _ := json.Marshal(map[string]any{
		"access_token":  "valid-access",
		"token_type":    "Bearer",
		"refresh_token": "refresh-1",
		"expiry":        time.Now().Add(50 * time.Minute).Format(time.RFC3339),
	})
	form := map[string]string{
		"token":         string(token),
		"token_url":     "http://oauth2.googleapis.test/token",
		"scope":         "drive",
		"client_id":     "own-id.apps.googleusercontent.com",
		"client_secret": "a-secret-the-token-was-not-made-with",
	}
	ctx, ci := rclonefs.AddConfig(context.Background())
	ci.HTTPProxy = g.proxy.URL
	ci.InsecureSkipVerify = true
	ci.LowLevelRetries = 1
	return form, ctx
}

// A client that does not match the token works until the token's hour is up,
// so a test that only used the token would pass and the first run after the
// hour would fail.
func TestATestFindsAClientTheProviderWillNotRenewWith(t *testing.T) {
	g := newGoogle(t, true)
	form, ctx := workingDrive(t, g)

	_, err := Try(ctx, "", "drive", form)
	if err == nil {
		t.Fatal("the test passed with a client the provider refuses to renew with")
	}
	if got := failure.Of(err.Error()); got == nil || got.Code != failure.SignInNotRenewed {
		t.Errorf("the failure reads as %+v: %v", got, err)
	}
}

func TestATestRenewsAWorkingTokenAndTheSaveKeepsTheNewOne(t *testing.T) {
	g := newGoogle(t, false)
	form, ctx := workingDrive(t, g)

	if _, err := Try(ctx, "", "drive", form); err != nil {
		t.Fatalf("test: %v", err)
	}
	if refresh, _ := g.asked(); len(refresh) != 1 || refresh[0] != "refresh-1" {
		t.Fatalf("the token endpoint was asked with refresh tokens %q", refresh)
	}
	if err := Save("drive-tested", "drive", form); err != nil {
		t.Fatalf("save: %v", err)
	}
	if token := savedToken(t); token["access_token"] != "fresh-access" {
		t.Errorf("the save kept the token %v", token)
	}
}

func TestAGoogleTargetSavedWithClientCredentialsRenewsItsToken(t *testing.T) {
	g := newGoogle(t, false)
	name, ctx := expiredDrive(t, g, map[string]string{
		"client_id": "own-id.apps.googleusercontent.com", "client_secret": "own-secret", "client_credentials": "true",
	})

	if _, err := rclonefs.NewFs(ctx, name+":"); err != nil {
		t.Fatalf("open the target: %v", err)
	}
	if token := savedToken(t); token["access_token"] != "fresh-access" {
		t.Errorf("rclone.conf kept the token %v", token)
	}
}

func TestATestOfAGoogleTargetWithClientCredentialsRenewsItsToken(t *testing.T) {
	g := newGoogle(t, false)
	form, ctx := workingDrive(t, g)
	form["client_credentials"] = "true"

	if _, err := Try(ctx, "", "drive", form); err != nil {
		t.Fatalf("test: %v", err)
	}
}

func TestOnlyProvidersThatTakeClientCredentialsOfferThem(t *testing.T) {
	want := map[string]bool{"drive": false, "google photos": false, "google cloud storage": false, "onedrive": true}
	for _, b := range Backends() {
		offered, listed := want[b.Name]
		if !listed {
			continue
		}
		delete(want, b.Name)
		got := slices.ContainsFunc(b.Options, func(o Option) bool { return o.Name == "client_credentials" })
		if got != offered {
			t.Errorf("%s offers client credentials: %v, want %v", b.Name, got, offered)
		}
	}
	for name := range want {
		t.Errorf("this build has no %s backend", name)
	}
}
