package web_test

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	_ "github.com/rclone/rclone/backend/local"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
	"github.com/junkerderprovinz/arrowloop/internal/web"
	webui "github.com/junkerderprovinz/arrowloop/web"
)

type harness struct {
	srv   *httptest.Server
	left  string
	right string

	// dir is the sandbox the configuration lives in.
	dir string

	// configPath lets a test read the file back rather than trust the
	// response about it.
	configPath string

	// history and runner let a test stand a second server on the same engine.
	history *history.DB
	runner  *daemon.Runner

	log *engineLog
}

// engineLog keeps what the engine said, for a test that waited in vain.
type engineLog struct {
	mu    sync.Mutex
	lines []string
}

func (l *engineLog) add(format string, args ...any) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.lines = append(l.lines, time.Now().Format("15:04:05.000 ")+fmt.Sprintf(format, args...))
}

func (l *engineLog) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return strings.Join(l.lines, "\n")
}

func newHarness(t *testing.T) *harness {
	t.Helper()
	return engineFor(t, `{"jobs":[{"name":"photos","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/photos.db","quietPeriod":"0s"}]}`)
}

// engineFor stands an engine up on a configuration of the test's own. Every
// %[1]s in config is the sandbox, which holds an empty left and right folder.
func engineFor(t *testing.T, config string) *harness {
	t.Helper()
	ctx := context.Background()
	dir := t.TempDir()
	left := filepath.Join(dir, "left")
	right := filepath.Join(dir, "right")
	for _, d := range []string{left, right} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
	}
	cfgPath := filepath.Join(dir, "arrowloop.json")
	if err := os.WriteFile(cfgPath, []byte(fmt.Sprintf(config, filepath.ToSlash(dir))), 0o644); err != nil {
		t.Fatalf("write config: %v", err)
	}
	cfg, err := job.Load(cfgPath)
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	hist, err := history.Open(ctx, cfg.History)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	t.Cleanup(func() { hist.Close() })

	log := &engineLog{}
	runner := daemon.New(cfg, hist, log.add)
	s := &web.Server{History: hist, Runner: runner}
	srv := httptest.NewServer(s.Handler())
	t.Cleanup(srv.Close)
	return &harness{srv: srv, left: left, right: right, dir: dir, configPath: cfgPath, history: hist, runner: runner, log: log}
}

func (h *harness) get(t *testing.T, path string, into any) {
	t.Helper()
	resp, err := h.srv.Client().Get(h.srv.URL + path)
	if err != nil {
		t.Fatalf("GET %s: %v", path, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET %s: %s", path, resp.Status)
	}
	if err := json.NewDecoder(resp.Body).Decode(into); err != nil {
		t.Fatalf("decode %s: %v", path, err)
	}
}

func (h *harness) post(t *testing.T, path, body string) *http.Response {
	t.Helper()
	resp, err := h.srv.Client().Post(h.srv.URL+path, "application/json", strings.NewReader(body))
	if err != nil {
		t.Fatalf("POST %s: %v", path, err)
	}
	return resp
}

func write(t *testing.T, dir, name, content string) {
	t.Helper()
	full := filepath.Join(dir, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(full, []byte(content), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
}

func TestPreviewChangesNothing(t *testing.T) {
	h := newHarness(t)
	write(t, h.left, "a.txt", "hello")

	var view struct {
		Actions []struct {
			Path, Kind, From, To string
			Reason               struct{ Code, Text string }
		}
	}
	h.get(t, "/api/jobs/photos/plan", &view)

	if len(view.Actions) != 1 {
		t.Fatalf("expected one proposed change, got %+v", view.Actions)
	}
	got := view.Actions[0]
	if got.Path != "a.txt" || got.Kind != "copy" || got.From != "left" || got.To != "right" {
		t.Errorf("the preview does not say what would happen: %+v", got)
	}
	if got.Reason.Text == "" {
		t.Error("a proposed change with no reason is not something anybody can decide on")
	}
	// The code is what the interface translates.
	if got.Reason.Code == "" {
		t.Error("the reason carries no code, so nothing can translate it")
	}
	if _, err := os.Stat(filepath.Join(h.right, "a.txt")); !os.IsNotExist(err) {
		t.Fatal("asking for a preview moved a file")
	}
}

func TestRunOnlyTouchesWhatWasTicked(t *testing.T) {
	h := newHarness(t)
	write(t, h.left, "wanted.txt", "yes")
	write(t, h.left, "unwanted.txt", "no")

	resp := h.post(t, "/api/jobs/photos/run", `{"only":["wanted.txt"]}`)
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("run: %s", resp.Status)
	}
	waitForRun(t, h, 1)

	if _, err := os.Stat(filepath.Join(h.right, "wanted.txt")); err != nil {
		t.Errorf("the ticked file did not cross: %v", err)
	}
	if _, err := os.Stat(filepath.Join(h.right, "unwanted.txt")); !os.IsNotExist(err) {
		t.Error("a file nobody ticked was synced anyway")
	}
}

// The desktop app's window can hand a body over without saying how long it is.
func TestTickedRowsCountInABodyOfUnknownLength(t *testing.T) {
	h := newHarness(t)
	write(t, h.left, "wanted.txt", "yes")
	write(t, h.left, "unwanted.txt", "no")

	body := struct{ io.Reader }{strings.NewReader(`{"only":["wanted.txt"]}`)}
	resp, err := h.srv.Client().Post(h.srv.URL+"/api/jobs/photos/run", "application/json", body)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("run: %s", resp.Status)
	}
	waitForRun(t, h, 1)

	if _, err := os.Stat(filepath.Join(h.right, "unwanted.txt")); !os.IsNotExist(err) {
		t.Error("a file nobody ticked was synced")
	}
}

func TestARowTurnedAroundRunsTheOtherWay(t *testing.T) {
	h := newHarness(t)
	write(t, h.left, "new.txt", "only here")

	resp := h.post(t, "/api/jobs/photos/run", `{"only":["new.txt"],"flip":["new.txt"]}`)
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("run: %s", resp.Status)
	}
	waitForRun(t, h, 1)

	if _, err := os.Stat(filepath.Join(h.right, "new.txt")); !os.IsNotExist(err) {
		t.Error("the turned row was copied across")
	}
	if _, err := os.Stat(filepath.Join(h.left, "new.txt")); !os.IsNotExist(err) {
		t.Error("the turned row is still on the left")
	}
}

// An absent list means everything and an empty list means nothing, or
// unticking every row would run the whole plan.
func TestAnEmptySelectionDoesNothing(t *testing.T) {
	h := newHarness(t)
	write(t, h.left, "a.txt", "hello")

	resp := h.post(t, "/api/jobs/photos/run", `{"only":[]}`)
	resp.Body.Close()
	waitForRun(t, h, 1)

	if _, err := os.Stat(filepath.Join(h.right, "a.txt")); !os.IsNotExist(err) {
		t.Fatal("unticking everything ran the whole plan")
	}
}

func TestNoSelectionRunsEverything(t *testing.T) {
	h := newHarness(t)
	write(t, h.left, "a.txt", "hello")
	write(t, h.left, "b.txt", "world")

	resp := h.post(t, "/api/jobs/photos/run", ``)
	resp.Body.Close()
	waitForRun(t, h, 1)

	for _, name := range []string{"a.txt", "b.txt"} {
		if _, err := os.Stat(filepath.Join(h.right, name)); err != nil {
			t.Errorf("%s did not cross: %v", name, err)
		}
	}
}

func TestJobListReportsLastSuccess(t *testing.T) {
	h := newHarness(t)
	var before []struct {
		Name        string
		LastSuccess *string
	}
	h.get(t, "/api/jobs", &before)
	if len(before) != 1 || before[0].LastSuccess != nil {
		t.Fatalf("a job that never ran reports a success: %+v", before)
	}

	write(t, h.left, "a.txt", "hello")
	resp := h.post(t, "/api/jobs/photos/run", ``)
	resp.Body.Close()
	waitForRun(t, h, 1)

	var after []struct {
		Name        string
		LastSuccess *string
	}
	h.get(t, "/api/jobs", &after)
	if after[0].LastSuccess == nil {
		t.Fatal("a successful run left the job looking like it never worked")
	}
}

func TestJobListCarriesEachJobsLastRunsNewestFirst(t *testing.T) {
	h := newHarness(t)
	var before []struct {
		Recent []history.Run
	}
	h.get(t, "/api/jobs", &before)
	if len(before) != 1 || before[0].Recent == nil || len(before[0].Recent) != 0 {
		t.Fatalf("a job that never ran should carry an empty list, got %+v", before)
	}

	for i, name := range []string{"a.txt", "b.txt"} {
		write(t, h.left, name, "hello")
		resp := h.post(t, "/api/jobs/photos/run", ``)
		resp.Body.Close()
		waitForRun(t, h, i+1)
	}

	var after []struct {
		Recent []history.Run
	}
	h.get(t, "/api/jobs", &after)
	runs := after[0].Recent
	if len(runs) != 2 {
		t.Fatalf("expected both runs, got %d", len(runs))
	}
	if !runs[0].Started.After(runs[1].Started) {
		t.Errorf("runs are not newest first: %v then %v", runs[0].Started, runs[1].Started)
	}
}

// A typo must not look like an empty plan.
func TestAnUnknownJobIsRefused(t *testing.T) {
	h := newHarness(t)
	resp, err := h.srv.Client().Get(h.srv.URL + "/api/jobs/nosuchjob/plan")
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("got %s, want a refusal", resp.Status)
	}
	var body struct{ Error string }
	json.NewDecoder(resp.Body).Decode(&body)
	if !strings.Contains(body.Error, "nosuchjob") {
		t.Errorf("the error does not name the job that was asked for: %q", body.Error)
	}
}

// A Run from a window that still shows a deleted job, or on a job without both
// sides, would otherwise say started and then do nothing.
func TestRunningAJobThatCannotRunIsRefused(t *testing.T) {
	h := engineFor(t, `{"jobs":[{"name":"draft","state":"%[1]s/draft.db"}]}`)
	for path, want := range map[string]int{
		"/api/jobs/nosuchjob/run": http.StatusNotFound,
		"/api/jobs/draft/run":     http.StatusConflict,
	} {
		resp := h.post(t, path, ``)
		resp.Body.Close()
		if resp.StatusCode != want {
			t.Errorf("POST %s: %s, want %d", path, resp.Status, want)
		}
	}
}

// A preview that fails says what kind of failure it was, as a failed run does,
// so the interface can say it in the reader's language.
func TestAFailedPreviewNamesItsFailure(t *testing.T) {
	real := volume.Candidates
	volume.Candidates = func() []string { return nil }
	t.Cleanup(func() { volume.Candidates = real })
	h := engineFor(t, `{"jobs":[{"name":"stick","left":"%[1]s/left","right":"volume:0123456789abcdef01234567/photos","state":"%[1]s/stick.db"}]}`)

	resp, err := h.srv.Client().Get(h.srv.URL + "/api/jobs/stick/plan")
	if err != nil {
		t.Fatalf("get: %v", err)
	}
	defer resp.Body.Close()
	var body struct {
		Error   string
		Failure *failure.Failure
	}
	if err := json.NewDecoder(resp.Body).Decode(&body); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if body.Failure == nil || body.Failure.Code != failure.VolumeMissing || body.Failure.Params["side"] != "right" {
		t.Errorf("the failed preview says %+v about %q, want the missing drive on the right", body.Failure, body.Error)
	}
}

// waitForRun blocks until the history holds the expected number of finished
// runs, so the tests do not race the goroutine the run request starts.
func waitForRun(t *testing.T, h *harness, want int) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	var all []history.Run
	for time.Now().Before(deadline) {
		all = nil
		h.get(t, "/api/history", &all)
		// The history lists a run that is still going as well.
		runs := slices.DeleteFunc(slices.Clone(all), func(r history.Run) bool { return r.Running })
		if len(runs) >= want {
			return
		}
		time.Sleep(20 * time.Millisecond)
	}
	t.Fatalf("no run was recorded within ten seconds, the history lists %+v and the engine said:\n%s", all, h.log)
}

func (h *harness) put(t *testing.T, path, body string) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPut, h.srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatalf("build request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := h.srv.Client().Do(req)
	if err != nil {
		t.Fatalf("PUT %s: %v", path, err)
	}
	defer resp.Body.Close()
	var buf strings.Builder
	io.Copy(&buf, resp.Body)
	return resp, buf.String()
}

// A change made in the browser has to reach the running daemon without a
// restart.
func TestEditingAJobSurvivesAReload(t *testing.T) {
	h := newHarness(t)

	var before struct{ Jobs []map[string]any }
	h.get(t, "/api/config", &before)
	if len(before.Jobs) != 1 {
		t.Fatalf("expected the one configured job, got %+v", before.Jobs)
	}

	edited := before.Jobs[0]
	edited["schedule"] = "0 4 * * *"
	body, _ := json.Marshal(map[string]any{"jobs": []map[string]any{edited}})

	resp, _ := h.put(t, "/api/config", string(body))
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("the edit was refused: %s", resp.Status)
	}

	var after []struct {
		Name     string
		Schedule string
	}
	h.get(t, "/api/jobs", &after)
	if len(after) != 1 || after[0].Schedule != "0 4 * * *" {
		t.Fatalf("the running configuration did not pick up the edit: %+v", after)
	}
}

// A half-written configuration would leave a daemon that will not start.
func TestARefusedEditLeavesTheFileAlone(t *testing.T) {
	h := newHarness(t)

	var before struct{ Jobs []map[string]any }
	h.get(t, "/api/config", &before)

	broken := map[string]any{
		"name": "broken", "left": "/a", "right": "/b", "state": "b.db",
		"schedule": "every second tuesday",
	}
	body, _ := json.Marshal(map[string]any{"jobs": []map[string]any{broken}})

	resp, text := h.put(t, "/api/config", string(body))
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("an unparseable schedule was accepted: %s", resp.Status)
	}
	if !strings.Contains(text, "schedule") {
		t.Errorf("the refusal does not say what was wrong: %s", text)
	}

	var after struct{ Jobs []map[string]any }
	h.get(t, "/api/config", &after)
	if len(after.Jobs) != len(before.Jobs) || after.Jobs[0]["name"] != before.Jobs[0]["name"] {
		t.Fatalf("a refused edit changed the file anyway: %+v", after.Jobs)
	}

	var jobs []struct{ Name string }
	h.get(t, "/api/jobs", &jobs)
	if len(jobs) != 1 || jobs[0].Name != "photos" {
		t.Fatalf("a refused edit reached the running configuration: %+v", jobs)
	}
}

// The editor enforces the file's rules in the same words, since a second
// validator would eventually disagree with the daemon's.
func TestTheEditorUsesTheSameValidator(t *testing.T) {
	h := newHarness(t)
	twins := []map[string]any{
		{"name": "same", "left": "/a", "right": "/b", "state": "one.db"},
		{"name": "same", "left": "/c", "right": "/d", "state": "two.db"},
	}
	body, _ := json.Marshal(map[string]any{"jobs": twins})

	resp, text := h.put(t, "/api/config", string(body))
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("two jobs with one name were accepted: %s", resp.Status)
	}
	if !strings.Contains(text, "both called") {
		t.Errorf("the message is not the validator's own: %s", text)
	}
}

// "excludes" for "exclude" would otherwise leave the filter silently empty.
func TestAnUnknownFieldIsRefusedThroughTheEditor(t *testing.T) {
	h := newHarness(t)
	body, _ := json.Marshal(map[string]any{"jobs": []map[string]any{
		{"name": "typo", "left": "/a", "right": "/b", "state": "t.db", "excludes": []string{"*.tmp"}},
	}})

	resp, text := h.put(t, "/api/config", string(body))
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("a misspelled field was accepted: %s", resp.Status)
	}
	if !strings.Contains(text, "excludes") {
		t.Errorf("the message does not name the field: %s", text)
	}
}

// A plain go build runs the engine and the API with no interface to draw.
func TestABinaryWithoutTheInterfaceSaysSo(t *testing.T) {
	h := newHarness(t)

	// What //go:embed produces from a dist directory nobody has built into.
	empty := fstest.MapFS{".gitkeep": &fstest.MapFile{}}
	s := &web.Server{
		History:     h.history,
		Runner:      h.runner,
		UI:          empty,
		Placeholder: []byte("<html><body>built without the interface</body></html>"),
	}
	srv := httptest.NewServer(s.Handler())
	defer srv.Close()

	resp, err := srv.Client().Get(srv.URL + "/")
	if err != nil {
		t.Fatalf("GET /: %v", err)
	}
	defer resp.Body.Close()

	// Not a 404: only a build step is missing.
	if resp.StatusCode != http.StatusOK {
		t.Errorf("a binary without the interface answered %s", resp.Status)
	}
	body, err := io.ReadAll(resp.Body)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if !strings.Contains(string(body), "built without the interface") {
		t.Errorf("the page does not explain itself: %q", string(body))
	}
	if len(body) == 0 {
		t.Error("a blank page is indistinguishable from a broken one")
	}

	jobs, err := srv.Client().Get(srv.URL + "/api/jobs")
	if err != nil {
		t.Fatalf("GET /api/jobs: %v", err)
	}
	defer jobs.Body.Close()
	if jobs.StatusCode != http.StatusOK {
		t.Errorf("the API answered %s while the page said it was working", jobs.Status)
	}
}

// The placeholder is served when the frontend build was skipped, so it cannot
// ask for a stylesheet or script.
func TestTheShippedPlaceholderNeedsNothingElse(t *testing.T) {
	page := string(webui.Placeholder)
	if page == "" {
		t.Fatal("no placeholder is shipped at all")
	}
	for _, forbidden := range []string{"<script src", "<link rel=\"stylesheet\"", "/assets/"} {
		if strings.Contains(page, forbidden) {
			t.Errorf("the placeholder asks for %s, which is exactly what is not there", forbidden)
		}
	}
}

// newServer stands a second engine-sharing server up, for the tests that need
// a Server built differently from the harness's own.
func newServer(t *testing.T, s *web.Server) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(s.Handler())
	t.Cleanup(srv.Close)
	return srv
}

func getJSON(t *testing.T, srv *httptest.Server, path string, into any) {
	t.Helper()
	resp, err := srv.Client().Get(srv.URL + path)
	if err != nil {
		t.Fatalf("GET %s: %v", path, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("GET %s: %s", path, resp.Status)
	}
	if err := json.NewDecoder(resp.Body).Decode(into); err != nil {
		t.Fatalf("decode %s: %v", path, err)
	}
}

func putJSON(t *testing.T, srv *httptest.Server, path, body string) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequest(http.MethodPut, srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatalf("build the request: %v", err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatalf("PUT %s: %v", path, err)
	}
	defer resp.Body.Close()
	var buf strings.Builder
	io.Copy(&buf, resp.Body)
	return resp, buf.String()
}

// doJSON sends any method with an optional JSON body.
func doJSON(t *testing.T, srv *httptest.Server, method, path, body string) (*http.Response, string) {
	t.Helper()
	req, err := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatalf("build the request: %v", err)
	}
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer resp.Body.Close()
	var buf strings.Builder
	io.Copy(&buf, resp.Body)
	return resp, buf.String()
}

// testKey stands in for the install's key, which peppers a password hash: a
// hash made for a test server has to be made under that server's key.
var testKey = []byte("0123456789abcdef0123456789abcdef")

// The jobs page sends the whole order it shows after a move, and every list
// the engine hands out follows it from then on.
func TestMovingAJobOrdersTheJobList(t *testing.T) {
	h := engineFor(t, `{"jobs":[
		{"name":"photos","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/photos.db"},
		{"name":"Music","left":"%[1]s/left/m","right":"%[1]s/right/m","state":"%[1]s/music.db"}]}`)
	listed := func() []string {
		var jobs []struct{ Name string }
		h.get(t, "/api/jobs", &jobs)
		var out []string
		for _, j := range jobs {
			out = append(out, j.Name)
		}
		return out
	}
	if got := strings.Join(listed(), ","); got != "Music,photos" {
		t.Fatalf("before any move the jobs are listed as %s, want them by name", got)
	}

	resp, text := h.put(t, "/api/jobs/order", `{"jobs":["photos","Music"]}`)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("the order was refused: %s %s", resp.Status, text)
	}
	if got := strings.Join(listed(), ","); got != "photos,Music" {
		t.Errorf("after the move the jobs are listed as %s", got)
	}
	raw, err := os.ReadFile(h.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(raw), `"keepJobOrder": true`) {
		t.Errorf("the file does not keep the order:\n%s", raw)
	}
}
