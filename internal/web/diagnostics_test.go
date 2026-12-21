package web_test

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/logring"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// reportParts are the parts of the bug report after its summary, in order.
var reportParts = []string{
	"system.json", "process.json", "cpu-top.txt", "goroutines.txt", "heap.txt", "tools.json",
	"state.json", "settings.json", "jobs.json", "runs.json", "findings.json", "systemlog.json", "log.txt",
}

type bundled struct{ name, body string }

// reportFrom fetches the bug report from srv and splits it into the summary,
// under the name "summary", and its folded parts.
func reportFrom(t *testing.T, srv *httptest.Server) (string, []bundled) {
	t.Helper()
	resp, err := srv.Client().Get(srv.URL + "/api/diagnostics")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp.Body.Close()
	var got struct {
		Report string `json:"report"`
	}
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(resp.Body)
		t.Fatalf("status %s: %s", resp.Status, raw)
	}
	if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
		t.Fatalf("decode: %v", err)
	}
	return got.Report, partsOf(t, got.Report)
}

func partsOf(t *testing.T, report string) []bundled {
	t.Helper()
	chunks := strings.Split(report, "<details><summary>")
	out := []bundled{{"summary", chunks[0]}}
	for _, c := range chunks[1:] {
		title, rest, ok := strings.Cut(c, "</summary>\n\n")
		name, _, _ := strings.Cut(title, ":")
		fence, rest, ok2 := strings.Cut(rest, "\n")
		fence = strings.TrimRight(fence, "abcdefghijklmnopqrstuvwxyz")
		body, _, ok3 := strings.Cut(rest, "\n"+fence+"\n\n</details>")
		if !ok || !ok2 || !ok3 || !strings.HasPrefix(fence, "```") {
			t.Fatalf("a part of the report is not folded as expected:\n%s", c)
		}
		out = append(out, bundled{name, body})
	}
	return out
}

func bundleFrom(t *testing.T, srv *httptest.Server) []bundled {
	t.Helper()
	_, parts := reportFrom(t, srv)
	return parts
}

func byName(members []bundled) map[string]string {
	out := map[string]string{}
	for _, m := range members {
		out[m.name] = m.body
	}
	return out
}

func TestTheBugReportHoldsItsPartsInTheirOrder(t *testing.T) {
	h := newHarness(t)
	report, parts := reportFrom(t, h.srv)
	var names []string
	for _, p := range parts[1:] {
		names = append(names, p.name)
	}
	if !slices.Equal(names, reportParts) {
		t.Fatalf("the report holds %q, want %q", names, reportParts)
	}
	if !strings.HasPrefix(report, "## ArrowLoop diagnostics") {
		t.Errorf("the report does not open with its summary:\n%.300s", report)
	}
	for _, want := range []string{
		"This is a bug report, not a backup of the configuration.",
		"the pairing and fortress phrases, member keys and names",
		"the values of environment variables, APP_KEY among them",
		"<details><summary>runs.json: The last runs with their errors scrubbed.</summary>",
	} {
		if !strings.Contains(report, want) {
			t.Errorf("the report does not say %q", want)
		}
	}
	if strings.Contains(report, "cpu.pprof") {
		t.Errorf("the report names the binary profile, which a text cannot carry")
	}
}

func TestTheBugReportCarriesNoPlantedSecret(t *testing.T) {
	const (
		appKey     = "PLANTED-APP-KEY"
		smtpPass   = "PLANTED-SMTP-PASSWORD"
		matrixTok  = "PLANTED-MATRIX-TOKEN"
		hookURL    = "PLANTED-WEBHOOK"
		ntfyTok    = "PLANTED-NTFY-TOKEN"
		remotePass = "PLANTED-REMOTE-PASSWORD"
		sidePass   = "PLANTED-SIDE-PASSWORD"
		hookCmd    = "PLANTED-HOOK-COMMAND"
		loggedPass = "PLANTED-LOGGED-PASSWORD"
		ownName    = "Annas Attic"
		otherName  = "Bergers Cellar"
	)
	t.Setenv(security.KeyEnv, appKey)
	url := testRelay(t)
	h := engineFor(t, `{"jobs":[{"name":"photos","left":"/home/anna/Pictures","right":":sftp,host=127.0.0.1,port=1,user=bob,pass=`+sidePass+`:/x",`+
		`"state":"%[1]s/photos.db","before":"curl -u bob:`+hookCmd+` https://backup.example"}]}`)
	a := nodeOn(t, url, "server", h)
	b := newNode(t, url)
	aID, bID := pair(t, a, b)
	for n, name := range map[*node]string{a: ownName, b: otherName} {
		if status, body := n.send(t, http.MethodPut, "/api/connect", `{"name":"`+name+`"}`); status != http.StatusOK {
			t.Fatalf("rename = %d %s", status, body)
		}
	}
	pairingPhrase, ownKey := phraseOf(t, a), a.connect(t).Fingerprint
	fortressPhrase := newWords(t)
	a.join(t, fortressPhrase)

	settings := `{"notify":{"channels":[` +
		`{"id":"mail","kind":"smtp","enabled":true,"smtp":{"host":"mail.example","port":587,"username":"bob","from":"a@example.org","to":"b@example.org","password":"` + smtpPass + `"}},` +
		`{"id":"room","kind":"matrix","enabled":true,"matrix":{"homeserver":"https://m.example","room":"!r:m.example","token":"` + matrixTok + `"}},` +
		`{"id":"hook","kind":"discord","enabled":true,"discord":{"url":"https://hooks.example/` + hookURL + `"}},` +
		`{"id":"push","kind":"ntfy","enabled":true,"ntfy":{"url":"https://ntfy.example/topic","token":"` + ntfyTok + `"}}]}}`
	if status, body := a.send(t, http.MethodPut, "/api/settings", settings); status != http.StatusOK {
		t.Fatalf("save settings: %d %s", status, body)
	}
	if err := remotes.Save("vault", "sftp", map[string]string{"host": "127.0.0.1", "port": "1", "user": "bob", "pass": remotePass}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = remotes.Delete("vault") })
	logged(t, "10:00:00  photos: rest:https://admin:"+loggedPass+"@backup.example:8000/repo did not answer\n"+
		"10:00:01  fortress: KnightLoader on "+otherName+" opened this interface\n")

	members := bundleFrom(t, a.srv)
	planted := []string{
		appKey, smtpPass, matrixTok, hookURL, ntfyTok, remotePass, sidePass, hookCmd, loggedPass,
		pairingPhrase, fortressPhrase, ownKey, aID, bID, ownName, otherName, "/home/anna",
	}
	for _, m := range members {
		for _, s := range planted {
			if strings.Contains(m.body, s) {
				t.Errorf("%s carries the planted %q", m.name, s)
			}
		}
	}
	// The report has to see what it hides, or this test passes on empty
	// members.
	got := byName(members)
	for name, want := range map[string]string{
		"process.json":  security.KeyEnv,
		"log.txt":       "did not answer",
		"state.json":    `"active": true`,
		"jobs.json":     `"~/Pictures"`,
		"settings.json": `"kind": "ntfy"`,
	} {
		if !strings.Contains(got[name], want) {
			t.Errorf("%s does not carry %q, so it proves nothing:\n%s", name, want, got[name])
		}
	}
	if !strings.Contains(got["state.json"], `"joined": true`) {
		t.Errorf("state.json does not show the fortress:\n%s", got["state.json"])
	}
}

func TestTheBugReportOpensWithASummaryToPaste(t *testing.T) {
	h := newHarness(t)
	summary := byName(bundleFrom(t, h.srv))["summary"]
	for _, want := range []string{"## ArrowLoop diagnostics", "Uptime", "CPU", "Memory", "Goroutines", "Jobs running", "Failed runs", "### What looks wrong"} {
		if !strings.Contains(summary, want) {
			t.Errorf("the summary does not say %q:\n%s", want, summary)
		}
	}
}

func TestTheBugReportNamesTheEnvironmentWithoutItsValues(t *testing.T) {
	t.Setenv("ARROWLOOP_DIAG_PROBE", "value-that-stays-at-home")
	h := newHarness(t)
	members := bundleFrom(t, h.srv)
	if !strings.Contains(byName(members)["process.json"], "ARROWLOOP_DIAG_PROBE") {
		t.Fatalf("process.json does not name the variable")
	}
	for _, m := range members {
		if strings.Contains(m.body, "value-that-stays-at-home") {
			t.Errorf("%s carries the value of an environment variable", m.name)
		}
	}
}

// spinUntil keeps a CPU busy, so the profile has something to find.
func spinUntil(stop <-chan struct{}) int {
	n := 0
	for {
		select {
		case <-stop:
			return n
		default:
			n++
		}
	}
}

func TestTheBugReportCarriesWhatTheProcessSpendsItsTimeOn(t *testing.T) {
	stop := make(chan struct{})
	go spinUntil(stop)
	h := newHarness(t)
	got := byName(bundleFrom(t, h.srv))
	close(stop)
	if !strings.Contains(got["cpu-top.txt"], "spinUntil") {
		t.Errorf("cpu-top.txt does not name the busy function:\n%s", got["cpu-top.txt"])
	}
	for name, want := range map[string]string{
		"cpu-top.txt":    "flat",
		"goroutines.txt": "goroutine profile: total",
		"heap.txt":       "heap profile",
		"process.json":   `"gomaxprocs"`,
		"system.json":    `"interfaces"`,
		"tools.json":     `"rclone"`,
		"state.json":     `"pairing"`,
	} {
		if !strings.Contains(got[name], want) {
			t.Errorf("%s does not carry %s:\n%s", name, want, got[name])
		}
	}
}

func TestTheBugReportFitsAnIssueAndKeepsTheNewestLog(t *testing.T) {
	var log strings.Builder
	for i := range 2000 {
		fmt.Fprintf(&log, "line %04d %s\n", i, strings.Repeat("x", 490))
	}
	logged(t, log.String())
	h := newHarness(t)
	report, parts := reportFrom(t, h.srv)
	if n := len(report); n > 50_000 {
		t.Errorf("the report is %d characters, more than an issue takes beside its form", n)
	}
	got := byName(parts)["log.txt"]
	if !strings.Contains(got, "line 1999 ") || strings.Contains(got, "line 0000 ") {
		t.Errorf("the log does not keep its newest lines and leave out the oldest:\n%.200s", got)
	}
	if !strings.HasPrefix(got, "[older lines left out]") {
		t.Errorf("the log does not say lines were left out:\n%.200s", got)
	}
}

// logged gives the test a log of its own holding text, so what it plants
// stays out of the reports of the tests after it.
func logged(t *testing.T, text string) {
	t.Helper()
	before := logring.Default
	logring.Default = logring.New(1 << 20)
	_, _ = logring.Default.Write([]byte(text))
	t.Cleanup(func() { logring.Default = before })
}

func TestTheBugReportSaysWhichTargetsAnswer(t *testing.T) {
	h := engineFor(t, `{"jobs":[{"name":"photos","left":"%[1]s/left","right":"%[1]s/gone","state":"%[1]s/photos.db"}]}`)
	if err := remotes.Save("off", "webdav", map[string]string{"url": "http://127.0.0.1:1/"}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = remotes.Delete("off") })
	got := byName(bundleFrom(t, h.srv))
	var state struct {
		Targets []struct {
			Target    string `json:"target"`
			Checked   bool   `json:"checked"`
			Reachable bool   `json:"reachable"`
			Error     string `json:"error"`
		} `json:"targets"`
	}
	if err := json.Unmarshal([]byte(got["state.json"]), &state); err != nil {
		t.Fatalf("decode state.json: %v", err)
	}
	answers := map[string]bool{}
	for _, tg := range state.Targets {
		if !tg.Checked {
			t.Errorf("%s was not checked", tg.Target)
		}
		if !tg.Reachable && tg.Error == "" {
			t.Errorf("%s does not answer and says no reason", tg.Target)
		}
		answers[tg.Target] = tg.Reachable
	}
	dir := filepath.ToSlash(h.dir)
	for target, want := range map[string]bool{scrub.Side(dir + "/left"): true, scrub.Side(dir + "/gone"): false, "off": false} {
		if got, ok := answers[target]; !ok || got != want {
			t.Errorf("%s answers %v (listed %v), want %v; targets %+v", target, got, ok, want, state.Targets)
		}
	}
	if !strings.Contains(got["summary"], "off cannot be reached") {
		t.Errorf("the summary does not name the target that does not answer:\n%s", got["summary"])
	}
}

func TestTheBugReportWaitsForASignIn(t *testing.T) {
	n := nodeWith(t, setup{password: "correct horse battery staple"}, newHarness(t))
	if status, body := n.send(t, http.MethodGet, "/api/diagnostics", ""); status != http.StatusUnauthorized {
		t.Errorf("the report without a sign-in = %d %s", status, body)
	}
}
