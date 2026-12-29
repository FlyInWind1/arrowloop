package web_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/joblock"
)

// A leftover -wal could be opened against the next database of the same name.
func TestForgettingAJobsStateTakesItsSiblings(t *testing.T) {
	h := newHarness(t)

	var cfg struct {
		Jobs []map[string]any `json:"jobs"`
	}
	getJSON(t, h.srv, "/api/config", &cfg)
	if len(cfg.Jobs) == 0 {
		t.Fatal("the harness has no job to work with")
	}
	name, _ := cfg.Jobs[0]["name"].(string)
	state, _ := cfg.Jobs[0]["state"].(string)
	if name == "" || state == "" {
		t.Fatalf("job has no name or no state: %+v", cfg.Jobs[0])
	}
	if !filepath.IsAbs(state) {
		state = filepath.Join(h.dir, state)
	}

	made := []string{state, state + "-wal", state + "-shm"}
	if err := os.MkdirAll(filepath.Dir(state), 0o755); err != nil {
		t.Fatal(err)
	}
	for _, p := range made {
		if err := os.WriteFile(p, []byte("x"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	resp, body := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/"+name+"/state", "")
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("deleting the state: %s %s", resp.Status, body)
	}
	for _, p := range made {
		if _, err := os.Stat(p); !os.IsNotExist(err) {
			t.Errorf("%s survived", filepath.Base(p))
		}
	}

	// A job whose database was never created must still be deletable.
	if resp, body := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/"+name+"/state", ""); resp.StatusCode != http.StatusOK {
		t.Errorf("deleting it twice: %s %s", resp.Status, body)
	}
}

func TestForgettingTheStateOfARunningJobIsRefused(t *testing.T) {
	h := newHarness(t)
	j := h.runner.Config().Jobs[0]
	release, held, err := joblock.Take(filepath.Dir(j.State), j.Key())
	if held || err != nil {
		t.Fatalf("lock the job: held %v, %v", held, err)
	}
	if err := os.WriteFile(j.State, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}

	resp, body := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/"+j.Name+"/state", "")
	if resp.StatusCode != http.StatusConflict || !strings.Contains(body, `"code":"job-running"`) || !strings.Contains(body, `"job":"`+j.Name+`"`) {
		t.Errorf("answered %s %s", resp.Status, body)
	}
	if _, err := os.Stat(j.State); err != nil {
		t.Errorf("the record of the run is gone: %v", err)
	}

	release()
	if resp, body := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/"+j.Name+"/state", ""); resp.StatusCode != http.StatusOK {
		t.Errorf("after the run: %s %s", resp.Status, body)
	}
}

// A name nothing matches is refused rather than turned into a path.
func TestForgettingTheStateOfAJobThatIsNotThere(t *testing.T) {
	h := newHarness(t)
	resp, _ := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/no-such-job/state", "")
	if resp.StatusCode != http.StatusNotFound {
		t.Errorf("an unknown job answered %s rather than saying there is no such job", resp.Status)
	}
}

// A separator or a dot segment is refused rather than cleaned, so the folder
// cannot land somewhere other than "here".
func TestMakingAFolderTakesANameAndNeverAPath(t *testing.T) {
	h := newHarness(t)
	parent := t.TempDir()

	refused := []string{
		"..",
		".",
		"../escaped",
		"sub/deeper",
		`sub\deeper`,
		"",
		"   ",
	}
	for _, name := range refused {
		body, _ := json.Marshal(map[string]string{"parent": parent, "name": name})
		resp, said := doJSON(t, h.srv, http.MethodPost, "/api/browse/mkdir", string(body))
		if resp.StatusCode == http.StatusOK {
			t.Errorf("%q was accepted as a folder name", name)
		}
		_ = said
	}

	// A status code alone would not show something landing beside the parent.
	beside, err := os.ReadDir(filepath.Dir(parent))
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range beside {
		if strings.Contains(e.Name(), "escaped") {
			t.Errorf("something called %q appeared beside the parent", e.Name())
		}
	}
	if entries, err := os.ReadDir(parent); err != nil {
		t.Fatal(err)
	} else if len(entries) != 0 {
		t.Errorf("the parent is not empty after only refusals: %v", entries)
	}

	body, _ := json.Marshal(map[string]string{"parent": parent, "name": "Fotos"})
	resp, said := doJSON(t, h.srv, http.MethodPost, "/api/browse/mkdir", string(body))
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("an ordinary name was refused: %s %s", resp.Status, said)
	}
	if info, err := os.Stat(filepath.Join(parent, "Fotos")); err != nil || !info.IsDir() {
		t.Errorf("the folder was not made: %v", err)
	}
}

func TestMakingAFolderIsNotRecursive(t *testing.T) {
	h := newHarness(t)
	missing := filepath.Join(t.TempDir(), "not", "there")

	body, _ := json.Marshal(map[string]string{"parent": missing, "name": "Fotos"})
	resp, _ := doJSON(t, h.srv, http.MethodPost, "/api/browse/mkdir", string(body))
	if resp.StatusCode == http.StatusOK {
		t.Error("a folder was made under a parent that does not exist")
	}
	if _, err := os.Stat(missing); !os.IsNotExist(err) {
		t.Error("the missing parent was created")
	}
}

// A fresh install has exactly one job, and removing it has to reach the file.
// This goes through the API, where the editor and the validator meet.
func TestDeletingTheLastJobReachesTheFile(t *testing.T) {
	h := newHarness(t)

	var before struct {
		Jobs []map[string]any `json:"jobs"`
	}
	getJSON(t, h.srv, "/api/config", &before)
	if len(before.Jobs) != 1 {
		t.Fatalf("this test needs exactly one job to remove, found %d", len(before.Jobs))
	}

	if resp, said := putJSON(t, h.srv, "/api/config", `{"jobs":[]}`); resp.StatusCode != http.StatusOK {
		t.Fatalf("removing the only job: %s %s", resp.Status, said)
	}

	// The server re-reads the file.
	var after struct {
		Jobs []map[string]any `json:"jobs"`
	}
	getJSON(t, h.srv, "/api/config", &after)
	if len(after.Jobs) != 0 {
		t.Errorf("the job came back: %+v", after.Jobs)
	}
}

// Two jobs can keep their record in one file, and forgetting one job's state
// must not take the other's with it.
func TestForgettingAStateAnotherJobSharesIsRefused(t *testing.T) {
	h := newHarness(t)
	cfg := *h.runner.Config()
	first := cfg.Jobs[0]
	state := first.State
	if err := os.MkdirAll(filepath.Dir(state), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(state, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	other := first
	other.Name = "zweiter"
	other.State = filepath.Join(filepath.Dir(state), "x", "..", filepath.Base(state))
	cfg.Jobs = append(cfg.Jobs, other)
	h.runner.Reload(&cfg)

	resp, body := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/"+first.Name+"/state", "")
	if resp.StatusCode != http.StatusConflict || !strings.Contains(body, "zweiter") {
		t.Fatalf("forgetting a shared state answered %s %s", resp.Status, body)
	}
	if _, err := os.Stat(state); err != nil {
		t.Errorf("the shared record is gone: %v", err)
	}
}

// A record that cannot be looked at might be this one under another name, and
// a wrong "not shared" deletes the other job's record.
func TestForgettingAStateBesideOneThatCannotBeCheckedIsRefused(t *testing.T) {
	h := newHarness(t)
	cfg := *h.runner.Config()
	first := cfg.Jobs[0]
	if err := os.MkdirAll(filepath.Dir(first.State), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(first.State, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	other := first
	other.Name = "zweiter"
	// No file system takes a NUL in a name, so the record cannot be checked.
	other.State = filepath.Join(filepath.Dir(first.State), "unlesbar\x00", "photos.db")
	cfg.Jobs = append(cfg.Jobs, other)
	h.runner.Reload(&cfg)

	resp, body := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/"+first.Name+"/state", "")
	if resp.StatusCode != http.StatusConflict || !strings.Contains(body, "zweiter") {
		t.Fatalf("forgetting a state beside one that cannot be checked answered %s %s", resp.Status, body)
	}
	if _, err := os.Stat(first.State); err != nil {
		t.Errorf("the record is gone: %v", err)
	}
}

func TestForgettingARecordLeavesAnyOtherFile(t *testing.T) {
	h := newHarness(t)
	ownFolder(t, h)
	for _, name := range []string{"signin.json", "history.db", "notes.txt", "rclone.conf"} {
		path := filepath.Join(h.dir, name)
		if _, err := os.Stat(path); err != nil {
			if err := os.WriteFile(path, []byte("kept"), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		if status, said := h.add(t, map[string]any{"name": name, "state": name}); status != http.StatusCreated {
			if name == "rclone.conf" {
				continue
			}
			t.Fatalf("the job on %s = %d %s", name, status, said)
		}
		resp, body := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/"+name+"/state", "")
		if resp.StatusCode != http.StatusOK || !strings.Contains(body, `"removed":0`) {
			t.Errorf("forgetting %s = %d %s", name, resp.StatusCode, body)
		}
		if _, err := os.Stat(path); err != nil {
			t.Errorf("%s is gone: %v", name, err)
		}
	}
}

func TestForgettingARecordUnderAnyNameTakesADatabase(t *testing.T) {
	h := newHarness(t)
	path := filepath.Join(h.dir, "old.sqlite")
	if err := os.WriteFile(path, []byte("SQLite format 3\x00 and the rest"), 0o600); err != nil {
		t.Fatal(err)
	}
	if status, said := h.add(t, map[string]any{"name": "old", "state": "old.sqlite"}); status != http.StatusCreated {
		t.Fatalf("the job = %d %s", status, said)
	}
	if resp, body := doJSON(t, h.srv, http.MethodDelete, "/api/jobs/old/state", ""); resp.StatusCode != http.StatusOK || !strings.Contains(body, `"removed":1`) {
		t.Errorf("forgetting it = %d %s", resp.StatusCode, body)
	}
}
