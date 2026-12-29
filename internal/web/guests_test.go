package web_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rclone/rclone/fs/config"

	"github.com/junkerderprovinz/arrowloop/internal/appdata"
	"github.com/junkerderprovinz/arrowloop/internal/jobid"
)

// jobNamed is the stored job called name.
func jobNamed(t *testing.T, h *harness, name string) map[string]any {
	t.Helper()
	for _, j := range jobsOf(t, h) {
		if j["name"] == name {
			return j
		}
	}
	t.Fatalf("no job is called %s", name)
	return nil
}

func TestAGuestDoesNotChooseWhereAJobKeepsItsRecord(t *testing.T) {
	config, left, _ := apart(t)
	h := engineFor(t, config)
	ownFolder(t, h)
	theirs := filepath.ToSlash(left) + "/notes.db"
	for who, as := range map[string]*harness{"a window": windowOn(t, h), "a program": programOn(t, h)} {
		for _, key := range []string{"state", "State"} {
			name := who + " " + key
			job := map[string]any{"name": name, "left": filepath.ToSlash(left) + "/a", "right": filepath.ToSlash(left) + "/b", key: theirs}
			if status, said := as.add(t, job); status != http.StatusCreated {
				t.Fatalf("%s made no job: %d %s", who, status, said)
			}
			got := jobNamed(t, h, name)
			if got["state"] != "state/"+got["id"].(string)+".db" {
				t.Errorf("the job of %s keeps its record in %v", who, got["state"])
			}
		}
	}

	photos := jobNamed(t, h, "photos")
	was := photos["state"]
	photos["state"] = theirs
	if status, said := windowOn(t, h).saveJobs(t, photos); status != http.StatusOK {
		t.Fatalf("the window could not save the job: %d %s", status, said)
	}
	if got := jobNamed(t, h, "photos")["state"]; got != was {
		t.Errorf("a window moved the record from %v to %v", was, got)
	}
	photos["state"] = theirs
	if status, said := h.saveJobs(t, photos); status != http.StatusOK {
		t.Fatalf("the owner could not save the job: %d %s", status, said)
	}
	if got := jobNamed(t, h, "photos")["state"]; got != theirs {
		t.Errorf("the owner's record is in %v", got)
	}
}

func TestAWindowsNewJobTakesNoRecordWithTheNameItTakes(t *testing.T) {
	config, left, _ := apart(t)
	h := engineFor(t, config)
	ownFolder(t, h)
	photos := jobNamed(t, h, "photos")
	was := photos["state"]
	photos["name"] = "pictures"
	next := map[string]any{"name": "photos", "left": filepath.ToSlash(left) + "/a", "right": filepath.ToSlash(left) + "/b"}
	if status, said := windowOn(t, h).saveJobs(t, next, photos); status != http.StatusOK {
		t.Fatalf("the window could not save the jobs: %d %s", status, said)
	}
	if got := jobNamed(t, h, "pictures")["state"]; got != was {
		t.Errorf("the renamed job moved its record from %v to %v", was, got)
	}
	if got := jobNamed(t, h, "photos")["state"]; got == was {
		t.Errorf("the new job shares the record %v", got)
	}
}

func TestANewJobKeepsNoIDThatReadsLikeAnotherJob(t *testing.T) {
	h := newHarness(t)
	for _, key := range []string{"id", "ID"} {
		for _, id := range []string{"photos", "../photos"} {
			name := key + " " + strings.TrimPrefix(id, "../") + strings.Repeat("x", len(id))
			job := map[string]any{key: id, "name": name, "left": filepath.ToSlash(h.dir) + "/a", "right": filepath.ToSlash(h.dir) + "/b"}
			if status, said := h.add(t, job); status != http.StatusCreated {
				t.Fatalf("%s %s = %d %s", key, id, status, said)
			}
			if got := jobNamed(t, h, name)["id"].(string); !jobid.Made(got) {
				t.Errorf("the new job goes by %q", got)
			}
		}
	}
}

func TestAProgramsJobStartsNoOther(t *testing.T) {
	config, left, _ := apart(t)
	h := engineFor(t, config)
	ownFolder(t, h)
	job := func(name string) map[string]any {
		return map[string]any{"name": name, "left": filepath.ToSlash(left) + "/a", "right": filepath.ToSlash(left) + "/b", "Then": "photos"}
	}
	if status, said := programOn(t, h).add(t, job("sent")); status != http.StatusCreated {
		t.Fatalf("the program made no job: %d %s", status, said)
	}
	if got := jobNamed(t, h, "sent"); got["then"] != nil || got["Then"] != nil {
		t.Errorf("the job of a program starts another: %v", got)
	}
	if status, said := h.add(t, job("own")); status != http.StatusCreated {
		t.Fatalf("the owner made no job: %d %s", status, said)
	}
	if got := jobNamed(t, h, "own"); got["then"] == nil && got["Then"] == nil {
		t.Errorf("the owner's job starts none: %v", got)
	}
}

func TestAWindowLeavesTheDoorsOfTheInstanceAlone(t *testing.T) {
	h := newHarness(t)
	folder := filepath.ToSlash(filepath.Join(h.dir, "kept"))
	if resp, body := h.put(t, "/api/settings", `{"allowedHosts":["files.example.com"],"autoBackup":{"everyDays":1,"folder":"`+folder+`"}}`); resp.StatusCode != http.StatusOK {
		t.Fatalf("the owner's settings = %d %s", resp.StatusCode, body)
	}
	window := windowOn(t, h)
	before := readFile(t, h.configPath)
	for _, body := range []string{
		`{"allowedHosts":["files.example.com","elsewhere.example"]}`,
		`{"AllowedHosts":["elsewhere.example"]}`,
		`{"allowedHosts":null}`,
		`{"autoBackup":{"everyDays":1,"folder":"` + folder + `/other"}}`,
		`{"autobackup":{"everyDays":1,"Folder":"` + folder + `/other"}}`,
		`{"autoBackup":null}`,
		`{"history":"` + folder + `/history.db"}`,
	} {
		if resp, said := window.put(t, "/api/settings", body); resp.StatusCode != http.StatusForbidden || !strings.Contains(said, "closedFromInstance") {
			t.Errorf("%s from a window = %d %s", body, resp.StatusCode, said)
		}
	}
	for path, method := range map[string]string{"/api/hosts": http.MethodPost, "/api/hosts/dismiss": http.MethodPost, "/api/hosts/files.example.com": http.MethodDelete} {
		if resp, said := doJSON(t, window.srv, method, path, `{"host":"elsewhere.example"}`); resp.StatusCode != http.StatusForbidden || !strings.Contains(said, "closedFromInstance") {
			t.Errorf("%s %s from a window = %d %s", method, path, resp.StatusCode, said)
		}
	}
	if after := readFile(t, h.configPath); after != before {
		t.Errorf("a refused change reached the file:\n%s", after)
	}

	var settings map[string]any
	window.get(t, "/api/settings", &settings)
	settings["language"] = "fr"
	same, err := json.Marshal(settings)
	if err != nil {
		t.Fatal(err)
	}
	if resp, said := window.put(t, "/api/settings", string(same)); resp.StatusCode != http.StatusOK {
		t.Errorf("the settings as a window read them = %d %s", resp.StatusCode, said)
	}
	if resp, said := window.put(t, "/api/settings", `{"autoBackup":{"everyDays":7,"folder":"`+folder+`"}}`); resp.StatusCode != http.StatusOK {
		t.Errorf("another schedule from a window = %d %s", resp.StatusCode, said)
	}
}

func TestAWindowSetsTheSettingsOfAnInstanceWithoutHostNames(t *testing.T) {
	h := newHarness(t)
	if resp, said := windowOn(t, h).put(t, "/api/settings", `{"allowedHosts":[],"autoBackup":{"everyDays":1,"folder":""}}`); resp.StatusCode != http.StatusOK {
		t.Errorf("empty values for what was never set = %d %s", resp.StatusCode, said)
	}
}

func TestTheRelayProxysPasswordStaysWithTheOwner(t *testing.T) {
	h := newHarness(t)
	n := nodeWith(t, setup{relay: testRelay(t)}, h)
	n.saveRelay(t, `{"relayProxy":"socks5://someone:hunter2@127.0.0.1:9050"}`)
	if status, body := n.send(t, http.MethodGet, "/api/relay/config", ""); status != http.StatusOK || !strings.Contains(string(body), "hunter2") {
		t.Errorf("the owner reads the relay as %d %s", status, body)
	}
	resp, body := doJSON(t, windowOn(t, h).srv, http.MethodGet, "/api/relay/config", "")
	if resp.StatusCode != http.StatusOK || strings.Contains(body, "hunter2") || !strings.Contains(body, "127.0.0.1:9050") {
		t.Errorf("a window reads the relay as %d %s", resp.StatusCode, body)
	}
}

func TestTheRootTargetIsNoWayAroundTheSettingsFolder(t *testing.T) {
	cfg, left, _ := apart(t)
	h := engineFor(t, cfg)
	ownFolder(t, h)
	for key, value := range map[string]string{"type": "sftp", "host": "127.0.0.1", "description": appdata.Root.Marker} {
		config.LoadedData().SetValue(appdata.Root.Name, key, value)
	}
	t.Cleanup(func() { config.LoadedData().DeleteSection(appdata.Root.Name) })

	// A path on Root names no drive, so the test has to run on the right one.
	t.Chdir(h.dir)
	own := filepath.ToSlash(strings.TrimPrefix(h.dir, filepath.VolumeName(h.dir)))
	for who, as := range map[string]*harness{"a window": windowOn(t, h), "a program": programOn(t, h)} {
		for _, side := range []string{"Root:" + own, "Root:" + own + "/state", `:alias,remote="Root:` + own + `":`} {
			job := map[string]any{"name": "grab", "left": side, "right": filepath.ToSlash(left) + "/b", "direction": "leftToRight"}
			if status, said := as.add(t, job); status != http.StatusBadRequest || !strings.Contains(said, "settings") {
				t.Errorf("%s made a job on %s: %d %s", who, side, status, said)
			}
		}
	}
}

func TestACommandAddedToTheFileKeepsTheJobWhereItIs(t *testing.T) {
	config, left, _ := apart(t)
	h := engineFor(t, config)
	ownFolder(t, h)
	raw := readFile(t, h.configPath)
	withHook := strings.NewReplacer(`"name":"photos"`, `"name":"photos","before":"echo hi"`, `"name": "photos"`, `"name": "photos", "before": "echo hi"`).Replace(raw)
	if err := os.WriteFile(h.configPath, []byte(withHook), 0o600); err != nil {
		t.Fatal(err)
	}
	job := jobNamed(t, windowOn(t, h), "photos")
	job["left"] = filepath.ToSlash(left) + "/elsewhere"
	if status, said := windowOn(t, h).saveJobs(t, job); status != http.StatusBadRequest || !strings.Contains(said, "runs commands") {
		t.Errorf("another side from a window = %d %s", status, said)
	}
	if after := readFile(t, h.configPath); after != withHook {
		t.Errorf("the refused change reached the file:\n%s", after)
	}
}

func TestACommandAddedToTheFileKeepsTheJobFromThePairedInstance(t *testing.T) {
	config, left, _ := apart(t)
	a, b, _, bID := pairedPair(t, config)
	got := openOn(t, a, bID, "photos")
	raw := readFile(t, b.configPath)
	withHook := strings.NewReplacer(`"name":"photos"`, `"name":"photos","before":"echo hi"`, `"name": "photos"`, `"name": "photos", "before": "echo hi"`).Replace(raw)
	if err := os.WriteFile(b.configPath, []byte(withHook), 0o600); err != nil {
		t.Fatal(err)
	}
	got.Job["left"] = filepath.ToSlash(left) + "/elsewhere"
	if status, said := saveOn(t, a, bID, "photos", got.Job); status != http.StatusBadRequest || !strings.Contains(said, "runs commands") {
		t.Errorf("another side from a paired instance = %d %s", status, said)
	}
}
