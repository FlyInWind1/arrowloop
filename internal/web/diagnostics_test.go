package web_test

import (
	"archive/zip"
	"bytes"
	"compress/gzip"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/logring"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// bundleMembers are the members of the bug report in the order it holds them.
var bundleMembers = []string{
	"summary.md", "manifest.json", "system.json", "process.json", "cpu.pprof", "cpu-top.txt",
	"goroutines.txt", "heap.txt", "tools.json", "state.json", "settings.json", "jobs.json",
	"runs.json", "findings.json", "systemlog.json", "log.txt",
}

type bundled struct{ name, body string }

// bundleFrom downloads the bug report from srv and unpacks it. The CPU
// profile is gzipped, so it is unpacked too, for a search to see inside it.
func bundleFrom(t *testing.T, srv *httptest.Server) []bundled {
	t.Helper()
	resp, err := srv.Client().Get(srv.URL + "/api/diagnostics")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status %s: %s", resp.Status, raw)
	}
	zr, err := zip.NewReader(bytes.NewReader(raw), int64(len(raw)))
	if err != nil {
		t.Fatalf("the report is not a zip: %v", err)
	}
	var out []bundled
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatalf("open %s: %v", f.Name, err)
		}
		body, err := io.ReadAll(rc)
		rc.Close()
		if err != nil {
			t.Fatalf("read %s: %v", f.Name, err)
		}
		if strings.HasSuffix(f.Name, ".pprof") {
			gz, err := gzip.NewReader(bytes.NewReader(body))
			if err != nil {
				t.Fatalf("%s is not gzipped: %v", f.Name, err)
			}
			if body, err = io.ReadAll(gz); err != nil {
				t.Fatalf("unpack %s: %v", f.Name, err)
			}
		}
		out = append(out, bundled{f.Name, string(body)})
	}
	return out
}

func byName(members []bundled) map[string]string {
	out := map[string]string{}
	for _, m := range members {
		out[m.name] = m.body
	}
	return out
}

func TestTheBugReportHoldsItsMembersInTheirOrder(t *testing.T) {
	h := newHarness(t)
	resp, err := h.srv.Client().Get(h.srv.URL + "/api/diagnostics")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	resp.Body.Close()
	if got := resp.Header.Get("Content-Type"); got != "application/zip" {
		t.Errorf("Content-Type = %q", got)
	}
	if got := resp.Header.Get("Content-Disposition"); !regexp.MustCompile(`^attachment; filename="arrowloop-diagnostics-\d{4}-\d\d-\d\d\.zip"$`).MatchString(got) {
		t.Errorf("Content-Disposition = %q", got)
	}

	members := bundleFrom(t, h.srv)
	var names []string
	for _, m := range members {
		names = append(names, m.name)
	}
	if !slices.Equal(names, bundleMembers) {
		t.Fatalf("the report holds %q, want %q", names, bundleMembers)
	}

	var manifest struct {
		Product   string   `json:"product"`
		Version   string   `json:"version"`
		Redacted  bool     `json:"redacted"`
		RemovedOn []string `json:"removedOnPurpose"`
		Files     []struct {
			Name  string `json:"name"`
			About string `json:"about"`
		} `json:"files"`
	}
	if err := json.Unmarshal([]byte(byName(members)["manifest.json"]), &manifest); err != nil {
		t.Fatalf("decode the manifest: %v", err)
	}
	if manifest.Product != "ArrowLoop" || !manifest.Redacted {
		t.Errorf("the manifest says %+v", manifest)
	}
	for _, want := range []string{"the pairing and fortress phrases, member keys and names", "the values of environment variables, APP_KEY among them"} {
		if !slices.Contains(manifest.RemovedOn, want) {
			t.Errorf("the manifest does not say it left out %q: %q", want, manifest.RemovedOn)
		}
	}
	var listed []string
	for _, f := range manifest.Files {
		listed = append(listed, f.Name)
		if strings.TrimSpace(f.About) == "" {
			t.Errorf("the manifest says nothing about %s", f.Name)
		}
	}
	if !slices.Equal(listed, bundleMembers) {
		t.Errorf("the manifest lists %q, want %q", listed, bundleMembers)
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
		hostName   = "loop.anna.example"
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
	a.seesName(t, otherName)
	pairingPhrase, ownKey := phraseOf(t, a), a.connect(t).Fingerprint
	fortressPhrase := newWords(t)
	a.join(t, fortressPhrase)

	settings := `{"allowedHosts":["` + hostName + `"],"notify":{"channels":[` +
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
		"10:00:01  fortress: KnightLoader on "+otherName+" opened this interface\n"+
		"10:00:02  pairing: the instance "+bID+" saved the job\n")
	if err := a.history.AddSystemLog(t.Context(), []history.SystemLine{{
		At: time.Now(), Source: "integration", Text: `pairing: refused the change the instance "` + otherName + `" (` + bID + `) sent`,
	}}); err != nil {
		t.Fatal(err)
	}

	members := bundleFrom(t, a.srv)
	planted := []string{
		appKey, smtpPass, matrixTok, hookURL, ntfyTok, remotePass, sidePass, hookCmd, loggedPass,
		pairingPhrase, fortressPhrase, ownKey, aID, bID, ownName, otherName, hostName, "/home/anna",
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
		"process.json":   security.KeyEnv,
		"log.txt":        "did not answer",
		"state.json":     `"active": true`,
		"jobs.json":      `"~/Pictures"`,
		"settings.json":  `"allowedHosts": 1`,
		"systemlog.json": "refused the change",
	} {
		if !strings.Contains(got[name], want) {
			t.Errorf("%s does not carry %q, so it proves nothing:\n%s", name, want, got[name])
		}
	}
	if !strings.Contains(got["state.json"], `"joined": true`) {
		t.Errorf("state.json does not show the fortress:\n%s", got["state.json"])
	}
}

func TestTheBugReportOpensWithASummary(t *testing.T) {
	h := newHarness(t)
	summary := byName(bundleFrom(t, h.srv))["summary.md"]
	for _, want := range []string{"## ArrowLoop diagnostics", "Uptime", "CPU", "Memory", "Goroutines", "Jobs running", "Failed runs", "### What looks wrong"} {
		if !strings.Contains(summary, want) {
			t.Errorf("summary.md does not say %q:\n%s", want, summary)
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
	defer close(stop)
	h := newHarness(t)
	var got map[string]string
	// On a loaded machine the process may get no time at all while it is
	// profiled.
	eventually(t, "cpu-top.txt naming the busy function", func() bool {
		got = byName(bundleFrom(t, h.srv))
		return strings.Contains(got["cpu-top.txt"], "spinUntil")
	})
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

func TestTheBugReportKeepsAMegabyteOfLog(t *testing.T) {
	logged(t, strings.Repeat(strings.Repeat("x", 999)+"\n", 600))
	h := newHarness(t)
	if n := len(byName(bundleFrom(t, h.srv))["log.txt"]); n < 500<<10 {
		t.Errorf("log.txt holds %d bytes of the 600 KB logged", n)
	}
}

// The phone app hands out the logs its engine wrote before, which the bug
// report does not hold.
func TestALogToHandOutIsScrubbedAsTheBugReportsIs(t *testing.T) {
	url := testRelay(t)
	h := engineFor(t, `{"jobs":[{"name":"photos","left":"/home/anna/Pictures","right":":sftp,host=127.0.0.1,user=bob,pass=side-secret:/x","state":"%[1]s/photos.db"}]}`)
	a := nodeOn(t, url, "phone", h)
	b := newNode(t, url)
	pair(t, a, b)
	if status, body := b.send(t, http.MethodPut, "/api/connect", `{"name":"Bergers Cellar"}`); status != http.StatusOK {
		t.Fatalf("rename = %d %s", status, body)
	}
	a.seesName(t, "Bergers Cellar")

	resp := h.post(t, "/api/diagnostics/scrub", `{"texts":["10:00:00  photos: open :sftp,host=127.0.0.1,user=bob,pass=side-secret:/x: refused\n10:00:01  Bergers Cellar is here","killed by signal 9"]}`)
	defer resp.Body.Close()
	var got struct{ Texts []string }
	if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
		t.Fatalf("status %s: %v", resp.Status, err)
	}
	want := []string{"10:00:00  photos: open :sftp:/x: refused\n10:00:01  <member> is here", "killed by signal 9"}
	if !slices.Equal(got.Texts, want) {
		t.Errorf("got %q, want %q", got.Texts, want)
	}
}

func TestALogToHandOutNamesNoMemberThatWasRenamedOrLeft(t *testing.T) {
	h := engineFor(t, `{"jobs":[]}`)
	lines := []string{
		`10:00:00  pairing: the instance "Anna's \"old\" phone" (12D3KooWabcdef) started the job "photos" here`,
		`10:00:01  fortress: BombVault on Bergers Cellar (wabcdef1) opened this interface`,
		`10:00:02  bombvault on Bergers Cellar added the job backup, from left to right`,
	}
	want := []string{
		`10:00:00  pairing: the instance "<member>" (<member>) started the job "photos" here`,
		`10:00:01  fortress: BombVault on <member> (<member>) opened this interface`,
		`10:00:02  bombvault on <member> added the job backup, from left to right`,
	}
	body, err := json.Marshal(map[string]any{"texts": []string{strings.Join(lines, "\n")}})
	if err != nil {
		t.Fatal(err)
	}
	resp := h.post(t, "/api/diagnostics/scrub", string(body))
	defer resp.Body.Close()
	var got struct{ Texts []string }
	if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
		t.Fatalf("status %s: %v", resp.Status, err)
	}
	if text := strings.Join(want, "\n"); !slices.Equal(got.Texts, []string{text}) {
		t.Errorf("got %q, want %q", got.Texts, text)
	}
}

func TestTheBugReportNamesNoFileAndNoVPNServer(t *testing.T) {
	h := engineFor(t, `{"jobs":[{"name":"photos","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/photos.db"}]}`)
	now := time.Now()
	run := history.Run{Job: "photos", Started: now.Add(-time.Minute), Finished: now, Skipped: 3,
		Err: "copy letters/Dr Berger.pdf: permission denied"}
	if err := h.history.Record(t.Context(), run, []history.Entry{
		{Kind: "skip", Side: "left", Path: "letters/Dr Berger.pdf"},
		{Kind: "skip", Side: "left", Path: "letters/Dr Berger.pdf.bak"},
		{Kind: "error", Side: "left", Path: "photos"},
	}); err != nil {
		t.Fatal(err)
	}
	if err := h.history.AddSystemLog(t.Context(), []history.SystemLine{
		{At: now, Source: "rclone", Text: "letters/Dr Berger.pdf.bak: Failed to copy: permission denied"},
	}); err != nil {
		t.Fatal(err)
	}
	logged(t, `10:00:00  photos: open "D:\\data\\letters\\Dr Berger.pdf": access denied`+"\n"+
		"10:00:01  photos: reading diary.txt to its end for a checksum, since size and time do not settle it\n"+
		"10:00:02  photos: will.odt changed since the preview and is left for the next run\n"+
		"10:00:03  vpn: Your own VPN (custom) connected through home.example.net:51820\n"+
		"10:00:04  vpn: Your own VPN: no handshake with 203.0.113.7:51820 within 20s\n"+
		"10:00:05  vpn: resolve anna.example.org: lookup anna.example.org: no such host\n")

	got := bundleFrom(t, h.srv)
	for _, m := range got {
		for _, s := range []string{"Berger", "diary", "will.odt", "home.example.net", "203.0.113.7", "anna.example.org"} {
			if strings.Contains(m.body, s) {
				t.Errorf("%s names %q", m.name, s)
			}
		}
	}
	members := byName(got)
	for name, want := range map[string]string{
		"log.txt":        "photos: reading <file> to its end",
		"systemlog.json": `file\u003e: Failed to copy`,
		"runs.json":      `file\u003e: permission denied`,
	} {
		if !strings.Contains(members[name], want) {
			t.Errorf("%s lost more than the names: no %q in\n%s", name, want, members[name])
		}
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
	if !strings.Contains(got["summary.md"], "off cannot be reached") {
		t.Errorf("the summary does not name the target that does not answer:\n%s", got["summary.md"])
	}
}

func TestTheBugReportWaitsForASignIn(t *testing.T) {
	n := nodeWith(t, setup{password: "correct horse battery staple"}, newHarness(t))
	if status, body := n.send(t, http.MethodGet, "/api/diagnostics", ""); status != http.StatusUnauthorized {
		t.Errorf("the bug report without a sign-in = %d %s", status, body)
	}
}
