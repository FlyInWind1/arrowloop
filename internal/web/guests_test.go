package web_test

import (
	"net/http"
	"path/filepath"
	"strings"
	"testing"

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
