package web_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/cookiejar"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/signin"

	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

const (
	homeName    = "tower:8422"
	strangeName = "arrowloop.attacker.example"
)

// openNode is an instance on a network port that asks nobody for a password.
func openNode(t *testing.T) *node {
	t.Helper()
	t.Setenv(web.PasswordHashEnv, "")
	return nodeWith(t, setup{relay: testRelay(t), guard: true, ui: shownUI, at: net.IPv4(192, 168, 1, 5)}, newHarness(t))
}

func TestOnlyThisMachinesNamesWorkOverLoopback(t *testing.T) {
	t.Setenv(web.PasswordHashEnv, "")
	n := nodeWith(t, setup{relay: testRelay(t), guard: true, ui: shownUI}, newHarness(t))
	for _, host := range []string{"127.0.0.1:8422", "[::1]:8422", "localhost:8422", "arrowloop.localhost"} {
		if status, body := n.under(t, host, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
			t.Errorf("%s = %d %s", host, status, body)
		}
	}
	homes := []string{"tower", "tower.local", "portal.lan", "nas.tail1234.ts.net"}
	for _, host := range homes {
		if status, body := n.under(t, host, http.MethodGet, "/api/jobs", ""); !refusedName(status, body) {
			t.Errorf("%s = %d %s before anybody allowed it", host, status, body)
		}
		if status, _ := n.under(t, host, http.MethodGet, "/", ""); status != http.StatusOK {
			t.Errorf("the page that asks for %s = %d", host, status)
		}
		if status, body := n.under(t, "127.0.0.1:8422", http.MethodPost, "/api/hosts", `{"host":"`+host+`"}`); status != http.StatusOK {
			t.Errorf("allowing %s = %d %s", host, status, body)
		}
		if status, body := n.under(t, host, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
			t.Errorf("%s = %d %s after it was allowed", host, status, body)
		}
	}
}

// under makes one request as the page of a browser that reached n as host.
func (n *node) under(t *testing.T, host, method, path, body string, header ...string) (int, string) {
	t.Helper()
	return underAs(t, n.srv.Client(), n, host, method, path, body, header...)
}

func underAs(t *testing.T, c *http.Client, n *node, host, method, path, body string, header ...string) (int, string) {
	t.Helper()
	req, err := http.NewRequest(method, n.srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Host = host
	req.Header.Set("Sec-Fetch-Site", "same-origin")
	req.Header.Set("Content-Type", "application/json")
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	// An event stream that was let in never ends.
	if resp.Header.Get("Content-Type") == "text/event-stream" {
		return resp.StatusCode, ""
	}
	out, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(out)
}

// signInUnder gives n's test client a session under each of the names, which a
// browser keeps apart.
func (n *node) signInUnder(t *testing.T, hosts ...string) {
	t.Helper()
	n.srv.Client().Jar, _ = cookiejar.New(nil)
	for _, host := range hosts {
		if status, body := n.under(t, host, http.MethodPost, signin.APIPrefix+"login", `{"password":"`+openPassword+`"}`); status != http.StatusOK {
			t.Fatalf("signing in under %s = %d %s", host, status, body)
		}
	}
}

func refusedName(status int, body string) bool {
	return status == http.StatusForbidden && strings.Contains(body, `"code":"unknownHost"`)
}

type hostsView struct {
	Asks    bool     `json:"asks"`
	Allowed []string `json:"allowed"`
	Waiting []string `json:"waiting"`
}

func (n *node) hosts(t *testing.T) hostsView {
	t.Helper()
	status, body := n.under(t, homeName, http.MethodGet, "/api/hosts", "")
	var v hostsView
	if err := json.Unmarshal([]byte(body), &v); status != http.StatusOK || err != nil {
		t.Fatalf("the host names = %d %s", status, body)
	}
	return v
}

func (n *node) allow(t *testing.T, host string) {
	t.Helper()
	if status, body := n.under(t, homeName, http.MethodPost, "/api/hosts", `{"host":"`+host+`"}`); status != http.StatusOK {
		t.Fatalf("allowing %s = %d %s", host, status, body)
	}
}

// ownRoutes is one route of every kind the interface has.
var ownRoutes = []struct{ method, path, body string }{
	{http.MethodGet, "/api/jobs", ""},
	{http.MethodPost, "/api/jobs", `{"name":"theft"}`},
	{http.MethodPost, "/api/jobs/photos/run", "{}"},
	{http.MethodGet, "/api/jobs/photos/plan", ""},
	{http.MethodGet, "/api/events", ""},
	{http.MethodGet, "/api/capabilities", ""},
	{http.MethodGet, "/api/versions", ""},
	{http.MethodGet, "/api/history", ""},
	{http.MethodGet, "/api/system-log", ""},
	{http.MethodGet, "/api/diagnostics", ""},
	{http.MethodGet, "/api/config", ""},
	{http.MethodPut, "/api/config", `{"jobs":[]}`},
	{http.MethodGet, "/api/config/raw", ""},
	{http.MethodPut, "/api/config/raw", `{"jobs":[]}`},
	{http.MethodPost, "/api/config/restore", "{}"},
	{http.MethodPost, "/api/key/backup", "{}"},
	{http.MethodGet, "/api/settings", ""},
	{http.MethodPut, "/api/settings", `{"allowedHosts":["` + strangeName + `"]}`},
	{http.MethodGet, "/api/browse?path=/", ""},
	{http.MethodPost, "/api/browse/mkdir", "{}"},
	{http.MethodGet, "/api/remotes", ""},
	{http.MethodDelete, "/api/remotes/cloud", ""},
	{http.MethodPost, "/api/notify/test", "{}"},
	{http.MethodPost, "/api/run-due", "{}"},
	{http.MethodPost, "/api/check-due", "{}"},
	{http.MethodGet, "/api/connect", ""},
	{http.MethodPost, "/api/connect/activate", "{}"},
	{http.MethodPost, "/api/connect/reveal", "{}"},
	{http.MethodGet, "/api/relay/config", ""},
	{http.MethodGet, "/api/instances", ""},
	{http.MethodPost, "/api/fortress/open/someone", ""},
	{http.MethodPost, "/api/remote/someone/window", "{}"},
	{http.MethodGet, "/api/fortress/v1/status", ""},
	{http.MethodGet, "/api/fortress/v1/log", ""},
	{http.MethodGet, "/api/hosts", ""},
	{http.MethodPost, "/api/hosts", `{"host":"` + strangeName + `"}`},
	{http.MethodPost, "/api/hosts/dismiss", `{"host":"` + strangeName + `"}`},
	{http.MethodDelete, "/api/hosts/files.example.com", ""},
	{http.MethodGet, "/api/no-such-route", ""},
	{http.MethodPut, signin.APIPrefix + "me/password", `{"next":"correct horse battery staple"}`},
	{http.MethodGet, signin.APIPrefix + "me", ""},
	{http.MethodGet, signin.APIPrefix + "settings", ""},
	{http.MethodPost, signin.APIPrefix + "login", `{"password":"x"}`},
	{http.MethodPost, signin.APIPrefix + "options", "{}"},
	// A path that only reads as an open one once it is unescaped.
	{http.MethodGet, "/api/config/backups/x%2F..%2F..%2F..%2F..%2Fapi%2Fsignin%2Fv1%2Foptions", ""},
	{http.MethodGet, "/api/history/1%2F..%2F..%2F..%2Fx/entries", ""},
}

func TestWithoutAPasswordAnUnknownNameGetsNothing(t *testing.T) {
	n := openNode(t)
	n.allow(t, "files.example.com")
	before, err := os.ReadFile(n.configPath)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range ownRoutes {
		if status, body := n.under(t, strangeName+":8422", r.method, r.path, r.body); !refusedName(status, body) {
			t.Errorf("%s %s under an unknown name = %d %s", r.method, r.path, status, body)
		}
	}
	if after, _ := os.ReadFile(n.configPath); string(after) != string(before) {
		t.Errorf("a refused request changed the configuration to %s", after)
	}
	if v := n.hosts(t); !slices.Equal(v.Waiting, []string{strangeName}) {
		t.Errorf("waiting = %v, want the one name that was refused", v.Waiting)
	}
}

func TestARefusalNamesTheHost(t *testing.T) {
	n := openNode(t)
	_, body := n.under(t, "Arrowloop.Attacker.Example.:8422", http.MethodGet, "/api/jobs", "")
	var said struct{ Code, Error, Host string }
	if err := json.Unmarshal([]byte(body), &said); err != nil || said.Host != strangeName || !strings.Contains(said.Error, strangeName) {
		t.Errorf("the refusal reads %s", body)
	}
}

func TestAnAddressThatIsNoHostNameIsNotRepeated(t *testing.T) {
	n := openNode(t)
	for _, host := range []string{"x;reboot.example.com", "$(reboot).example.com", "a'b.example.com"} {
		_, body := n.under(t, host, http.MethodGet, "/api/jobs", "")
		if !strings.Contains(body, `"hostNoName"`) || strings.Contains(body, "example.com") {
			t.Errorf("%s = %s, want a refusal without the name", host, body)
		}
	}
	if v := n.hosts(t); len(v.Waiting) != 0 {
		t.Errorf("waiting = %v, want none", v.Waiting)
	}
}

func TestWithoutAPasswordHomeNamesWorkWithoutAsking(t *testing.T) {
	n := openNode(t)
	for _, host := range []string{
		"192.168.1.5:8422", "127.0.0.1", "[::1]:8422", "[fe80::1%25eth0]:8422", "localhost:8422", "tower:8422", "Tower.Local",
		"nas.fritz.box", "tower.tail1234.ts.net", "nas.home.arpa.",
	} {
		if status, body := n.under(t, host, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
			t.Errorf("%s answered %d %s", host, status, body)
		}
	}
	if v := n.hosts(t); !v.Asks || len(v.Waiting) != 0 || len(v.Allowed) != 0 {
		t.Errorf("the host names = %+v, want none waiting or allowed", v)
	}
}

// A paired instance signs its calls, a member of the relay brings the group's
// key, a window and an opened page carry a key in their path, and neither the
// health check nor the page itself says anything about this install.
func TestWhatChecksItsCallerItselfAnswersUnderAnyName(t *testing.T) {
	n := openNode(t)
	makePhrase(t, n)
	n.saveRelay(t, `{"serve":true,"serveUrl":"https://`+strangeName+`"}`)
	for _, r := range []struct{ method, path string }{
		{http.MethodGet, "/"},
		{http.MethodGet, "/settings/security"},
		{http.MethodGet, "/assets/app.js"},
		{http.MethodGet, web.HealthPath},
		{http.MethodHead, web.HealthPath},
		{http.MethodPost, "/api/group/call"},
		{http.MethodGet, "/relay/connect"},
		{http.MethodGet, "/relay/bridge"},
		{http.MethodGet, "/fortress/open/0123456789abcdef0123456789abcdef/"},
		{http.MethodGet, "/remote/someone/key/api/jobs"},
		{http.MethodGet, "/signin/nobody/start"},
	} {
		if status, body := n.under(t, strangeName, r.method, r.path, ""); strings.Contains(body, "unknownHost") {
			t.Errorf("%s %s = %d %s, want its own answer", r.method, r.path, status, body)
		}
	}
	if v := n.hosts(t); len(v.Waiting) != 0 {
		t.Errorf("waiting = %v after requests nothing refused", v.Waiting)
	}
}

func TestPairedInstancesReachEachOtherAndTheirWindowsUnderAnyName(t *testing.T) {
	t.Setenv(web.PasswordHashEnv, "")
	url := testRelay(t)
	a := nodeWith(t, setup{relay: url, guard: true, ui: shownUI, at: net.IPv4(192, 168, 1, 5)}, newHarness(t))
	b := nodeWith(t, setup{relay: url, guard: true, ui: shownUI}, newHarness(t))
	_, bID := pair(t, a, b)
	eventually(t, "the other instance answering", func() bool {
		rows := a.instances(t)
		return len(rows) == 1 && rows[0].State == "ok"
	})
	a.allow(t, "files.example.com")
	status, body := a.under(t, "files.example.com", http.MethodPost, "/api/remote/"+bID+"/window", "{}")
	var window struct{ Path string }
	if err := json.Unmarshal([]byte(body), &window); status != http.StatusOK || err != nil {
		t.Fatalf("opening the window = %d %s", status, body)
	}
	for _, path := range []string{"", "api/jobs", "api/hosts"} {
		if status, body := a.under(t, "files.example.com", http.MethodGet, "/"+window.Path+path, "", "Origin", "null", "Sec-Fetch-Site", "cross-site"); status != http.StatusOK {
			t.Errorf("%q in the other instance's window = %d %s", path, status, body)
		}
	}
}

func TestAPageTheFortressOpensNeverAsks(t *testing.T) {
	a, _, bID := fortressOfTwo(t, false)
	status, body := a.send(t, http.MethodPost, "/api/fortress/open/"+bID, "")
	var tab struct{ Path string }
	if err := json.Unmarshal(body, &tab); status != http.StatusOK || err != nil {
		t.Fatalf("open = %d %s", status, body)
	}
	if got := insideTab(t, a, tab.Path+"/api/jobs"); got != http.StatusOK {
		t.Errorf("the other instance's jobs in the opened page = %d", got)
	}
}

func TestAllowingANameLetsItInAtOnceAndForGood(t *testing.T) {
	n := openNode(t)
	n.under(t, strangeName, http.MethodGet, "/api/jobs", "")
	n.under(t, "files.example.com", http.MethodGet, "/api/jobs", "")
	if v := n.hosts(t); !slices.Equal(v.Waiting, []string{"files.example.com", strangeName}) {
		t.Fatalf("waiting = %v, want the newest first", v.Waiting)
	}
	n.allow(t, "Files.Example.com")
	if v := n.hosts(t); !slices.Equal(v.Allowed, []string{"files.example.com"}) || !slices.Equal(v.Waiting, []string{strangeName}) {
		t.Fatalf("the host names = %+v", v)
	}
	for _, host := range []string{"files.example.com", "FILES.example.com.:443"} {
		if status, body := n.under(t, host, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
			t.Errorf("%s = %d %s after it was allowed", host, status, body)
		}
	}
	for _, host := range []string{"example.com", "other.example.com", "x.files.example.com", "files.example.com.attacker.example"} {
		if status, body := n.under(t, host, http.MethodGet, "/api/jobs", ""); !refusedName(status, body) {
			t.Errorf("%s = %d %s, though only files.example.com is allowed", host, status, body)
		}
	}
	kept, err := job.Load(n.configPath)
	if err != nil || !slices.Equal(kept.AllowedHosts, []string{"files.example.com"}) {
		t.Errorf("the configuration keeps %v, %v", kept, err)
	}

	if status, body := n.under(t, homeName, http.MethodDelete, "/api/hosts/files.example.com", ""); status != http.StatusOK {
		t.Fatalf("removing the name = %d %s", status, body)
	}
	if status, body := n.under(t, "files.example.com", http.MethodGet, "/api/jobs", ""); !refusedName(status, body) {
		t.Errorf("a removed name = %d %s", status, body)
	}
}

func TestWhatIsNoNameOrWorksAnywayIsNotAllowed(t *testing.T) {
	n := openNode(t)
	for host, code := range map[string]string{
		"": "hostNoName", "*.example.com": "hostNoName", "files example.com": "hostNoName",
		"192.168.1.5": "hostWorksAnyway", "localhost": "hostWorksAnyway", "http://arrowloop.localhost:8422/": "hostWorksAnyway",
	} {
		if status, body := n.under(t, homeName, http.MethodPost, "/api/hosts", `{"host":"`+host+`"}`); status != http.StatusBadRequest || codeOf(t, body) != code {
			t.Errorf("allowing %q = %d %s, want %s", host, status, body, code)
		}
	}
	if v := n.hosts(t); len(v.Allowed) != 0 {
		t.Errorf("allowed = %v", v.Allowed)
	}
}

func TestADismissedNameStaysQuiet(t *testing.T) {
	n := openNode(t)
	n.under(t, strangeName, http.MethodGet, "/api/jobs", "")
	if status, body := n.under(t, homeName, http.MethodPost, "/api/hosts/dismiss", `{"host":"`+strangeName+`"}`); status != http.StatusOK {
		t.Fatalf("dismissing = %d %s", status, body)
	}
	if status, body := n.under(t, strangeName, http.MethodGet, "/api/jobs", ""); !refusedName(status, body) {
		t.Errorf("a dismissed name = %d %s", status, body)
	}
	if v := n.hosts(t); len(v.Waiting) != 0 {
		t.Errorf("waiting = %v after it was dismissed", v.Waiting)
	}
	n.allow(t, strangeName)
	if status, _ := n.under(t, strangeName, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
		t.Errorf("a dismissed name that was allowed by hand = %d", status)
	}
}

func TestAPageCannotFillTheWaitingNames(t *testing.T) {
	n := openNode(t)
	for i := range 200 {
		n.under(t, fmt.Sprintf("x%d.attacker.example", i), http.MethodGet, "/api/jobs", "")
	}
	if v := n.hosts(t); len(v.Waiting) > 5 || v.Waiting[0] != "x199.attacker.example" {
		t.Errorf("waiting = %v, want the last few", v.Waiting)
	}
}

func TestWithAPasswordAnyNameSignsIn(t *testing.T) {
	setOpenPassword(t)
	n := nodeWith(t, setup{relay: testRelay(t), guard: true}, newHarness(t))
	if status, body := n.under(t, strangeName, http.MethodGet, "/api/jobs", ""); status != http.StatusUnauthorized || codeOf(t, body) != "signInFirst" {
		t.Errorf("an unknown name before a sign-in = %d %s", status, body)
	}
	n.signInUnder(t, homeName, strangeName)
	if v := n.hosts(t); v.Asks || len(v.Waiting) != 0 {
		t.Errorf("the host names = %+v with a password", v)
	}
	if status, body := n.under(t, strangeName, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
		t.Errorf("signed in under an unknown name = %d %s", status, body)
	}
}

func TestWithTheSignInTurnedOffOnlyACredentialPassesUnderAnUnknownName(t *testing.T) {
	setOpenPassword(t)
	n := nodeWith(t, setup{relay: testRelay(t), guard: true, at: net.IPv4(192, 168, 1, 5)}, newHarness(t))
	n.signInUnder(t, homeName, strangeName)
	status, body := n.under(t, homeName, http.MethodPost, signin.APIPrefix+"me/tokens", `{"name":"script","scopes":["all"]}`)
	var made struct{ Value string }
	if err := json.Unmarshal([]byte(body), &made); status/100 != 2 || err != nil || made.Value == "" {
		t.Fatalf("making a token = %d %s", status, body)
	}
	if status, body := n.under(t, homeName, http.MethodPatch, signin.APIPrefix+"settings", `{"signIn":false}`); status != http.StatusOK {
		t.Fatalf("turning the sign-in off = %d %s", status, body)
	}

	stranger := &http.Client{}
	if status, _ := underAs(t, stranger, n, homeName, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
		t.Fatalf("a home name with the sign-in off = %d", status)
	}
	for _, r := range ownRoutes {
		if status, body := underAs(t, stranger, n, strangeName, r.method, r.path, r.body); !refusedName(status, body) {
			t.Errorf("%s %s under an unknown name = %d %s", r.method, r.path, status, body)
		}
	}
	if status, body := underAs(t, stranger, n, strangeName, http.MethodGet, "/api/jobs", "", "Authorization", "Bearer "+made.Value); status != http.StatusOK {
		t.Errorf("a token under an unknown name = %d %s", status, body)
	}
	if status, body := underAs(t, stranger, n, strangeName, http.MethodGet, "/api/jobs", "", "Authorization", "Bearer guess"); status == http.StatusOK {
		t.Errorf("a made-up token under an unknown name = %d %s", status, body)
	}
	if status, body := n.under(t, strangeName, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
		t.Errorf("a session under an unknown name = %d %s", status, body)
	}
}

func TestTheEnvironmentsTokenPassesUnderAnyName(t *testing.T) {
	t.Setenv(web.APITokenEnv, "a-long-token")
	n := openNode(t)
	if status, body := n.under(t, strangeName, http.MethodGet, "/api/jobs", "", "X-ArrowLoop-Token", "a-long-token"); status != http.StatusOK {
		t.Errorf("the token = %d %s", status, body)
	}
	for _, path := range []string{"/api/jobs", "/api/settings"} {
		if status, body := n.under(t, strangeName, http.MethodGet, path, "", "X-ArrowLoop-Token", "guess"); status == http.StatusOK {
			t.Errorf("a wrong token on %s = %d %s", path, status, body)
		}
	}
	if status, body := n.under(t, strangeName, http.MethodGet, "/api/settings", "", "X-ArrowLoop-Token", "a-long-token"); status == http.StatusOK {
		t.Errorf("the token on a route it does not open = %d %s", status, body)
	}
}

// Without the variable the header is nothing but a word anybody may send.
func TestAMadeUpTokenDoesNotStandInForTheName(t *testing.T) {
	t.Setenv(web.APITokenEnv, "")
	n := openNode(t)
	for _, header := range [][2]string{{"X-ArrowLoop-Token", "guess"}, {"Authorization", "Bearer guess"}, {"X-Forwarded-Host", "tower"}, {"X-Forwarded-Host", "192.168.1.5"}, {"Forwarded", "host=tower"}, {"X-Forwarded-Prefix", "/remote/"}} {
		if status, body := n.under(t, strangeName, http.MethodGet, "/api/jobs", "", header[0], header[1]); !refusedName(status, body) {
			t.Errorf("with %s: %s = %d %s", header[0], header[1], status, body)
		}
	}
	if status, _ := n.under(t, homeName, http.MethodGet, "/api/jobs", "", "X-Forwarded-Host", strangeName); status != http.StatusOK {
		t.Errorf("X-Forwarded-Host counted against a home name: %d", status)
	}
}

func TestAStreamEndsOnceItsNameIsRemoved(t *testing.T) {
	web.ShortenSignInCheck(t, 50*time.Millisecond)
	n := openNode(t)
	n.allow(t, "files.example.com")
	req, _ := http.NewRequest(http.MethodGet, n.srv.URL+"/api/events", nil)
	req.Host = "files.example.com"
	stream, err := n.srv.Client().Do(req)
	if err != nil || stream.StatusCode != http.StatusOK {
		t.Fatalf("the stream = %v, %v", stream, err)
	}
	if status, body := n.under(t, homeName, http.MethodDelete, "/api/hosts/files.example.com", ""); status != http.StatusOK {
		t.Fatalf("removing the name = %d %s", status, body)
	}
	if !ends(stream) {
		t.Error("the stream outlived the name it was opened under")
	}
}

// The command writes the file while the engine runs.
func TestANameAddedToTheFileCountsWithoutARestart(t *testing.T) {
	n := openNode(t)
	if status, body := n.under(t, "files.example.com", http.MethodGet, "/api/jobs", ""); !refusedName(status, body) {
		t.Fatalf("an unknown name = %d %s", status, body)
	}
	cfg, err := job.Load(n.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := cfg.AllowHost("files.example.com"); err != nil {
		t.Fatal(err)
	}
	if status, body := n.under(t, "files.example.com", http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
		t.Errorf("a name the command added = %d %s", status, body)
	}
	if v := n.hosts(t); !slices.Equal(v.Allowed, []string{"files.example.com"}) || len(v.Waiting) != 0 {
		t.Errorf("the host names = %+v", v)
	}
}

func TestTheAllowedNamesAreASettingLikeAnyOther(t *testing.T) {
	n := openNode(t)
	n.allow(t, "files.example.com")
	_, body := n.under(t, homeName, http.MethodGet, "/api/settings", "")
	if !strings.Contains(body, `"allowedHosts":["files.example.com"]`) {
		t.Errorf("the settings read %s", body)
	}
	_, backup := n.under(t, homeName, http.MethodGet, "/api/config/raw", "")
	if status, out := n.under(t, homeName, http.MethodPut, "/api/settings", `{"allowedHosts":[]}`); status != http.StatusOK {
		t.Fatalf("emptying the list = %d %s", status, out)
	}
	if status, out := n.under(t, "files.example.com", http.MethodGet, "/api/jobs", ""); !refusedName(status, out) {
		t.Errorf("a name taken off the settings = %d %s", status, out)
	}
	if status, out := n.under(t, homeName, http.MethodPut, "/api/config/raw", backup); status != http.StatusOK {
		t.Fatalf("restoring the backup = %d %s", status, out)
	}
	if status, out := n.under(t, "files.example.com", http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
		t.Errorf("a name the backup brought back = %d %s", status, out)
	}
	if status, out := n.under(t, homeName, http.MethodPut, "/api/settings", `{"allowedHosts":["*.example.com"]}`); status != http.StatusBadRequest {
		t.Errorf("a pattern in the list = %d %s, want it refused", status, out)
	}
}

// The desktop window and the phone's engine reach nobody but their own app.
func TestTheAppsNeverAskForAName(t *testing.T) {
	t.Setenv(web.PasswordHashEnv, "")
	for _, deployment := range []string{"phone", "desktop"} {
		n := nodeWith(t, setup{relay: testRelay(t), deployment: deployment, ui: shownUI}, newHarness(t))
		if status, body := n.under(t, strangeName, http.MethodGet, "/api/jobs", ""); status != http.StatusOK {
			t.Errorf("%s = %d %s", deployment, status, body)
		}
		if status, _ := n.under(t, homeName, http.MethodGet, "/api/hosts", ""); status != http.StatusNotFound {
			t.Errorf("%s answers for the host names with %d", deployment, status)
		}
	}
	h := newHarness(t)
	if status := send(t, h.srv, http.MethodGet, "/api/jobs", nil, "wails.example"); status != http.StatusOK {
		t.Errorf("a server without a sign-in = %d", status)
	}
}

// raw sends a request as written and returns the status line and the answer.
func raw(t *testing.T, n *node, request string) string {
	t.Helper()
	c, err := net.Dial("tcp", n.srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	_ = c.SetDeadline(time.Now().Add(5 * time.Second))
	if _, err := io.WriteString(c, request); err != nil {
		t.Fatal(err)
	}
	out, _ := io.ReadAll(bufio.NewReader(c))
	return string(out)
}

func TestNoSpellingOfARequestHidesTheName(t *testing.T) {
	n := openNode(t)
	const end = "Connection: close\r\n\r\n"
	for name, request := range map[string]string{
		"a whole address as the target":    "GET http://" + strangeName + "/api/jobs HTTP/1.1\r\nHost: 192.168.1.5\r\n" + end,
		"two hosts":                        "GET /api/jobs HTTP/1.1\r\nHost: 192.168.1.5\r\nHost: " + strangeName + "\r\n" + end,
		"two hosts, the unknown one first": "GET /api/jobs HTTP/1.1\r\nHost: " + strangeName + "\r\nHost: tower\r\n" + end,
		"user information":                 "GET /api/jobs HTTP/1.1\r\nHost: tower@" + strangeName + "\r\n" + end,
		"user information in the target":   "GET http://tower@" + strangeName + "/api/jobs HTTP/1.1\r\nHost: tower\r\n" + end,
		"a home name in the port":          "GET /api/jobs HTTP/1.1\r\nHost: " + strangeName + ":80.local\r\n" + end,
		"brackets":                         "GET /api/jobs HTTP/1.1\r\nHost: [" + strangeName + "]\r\n" + end,
		"a list":                           "GET /api/jobs HTTP/1.1\r\nHost: " + strangeName + ",tower.local\r\n" + end,
		"only dots":                        "GET /api/jobs HTTP/1.1\r\nHost: .\r\n" + end,
		"two slashes":                      "GET //api/jobs HTTP/1.1\r\nHost: " + strangeName + "\r\n" + end,
		"a detour":                         "GET /assets/../api/jobs HTTP/1.1\r\nHost: " + strangeName + "\r\n" + end,
		"an escaped letter":                "GET /%61pi/jobs HTTP/1.1\r\nHost: " + strangeName + "\r\n" + end,
	} {
		answer := raw(t, n, request)
		if strings.Contains(answer, `"photos"`) || !strings.HasPrefix(answer, "HTTP/1.1 4") && !strings.HasPrefix(answer, "HTTP/1.1 3") {
			t.Errorf("%s: %s", name, answer)
		}
	}
	// The browser always names the host, so nobody is asked about a request
	// without one, such as an old program's.
	if answer := raw(t, n, "GET /api/jobs HTTP/1.0\r\n\r\n"); !strings.Contains(answer, `"photos"`) {
		t.Errorf("a request without a host: %s", answer)
	}
}
