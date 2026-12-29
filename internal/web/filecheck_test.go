package web_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/verify"
)

type jobCheck struct {
	daemon.Check
	Findings []verify.Finding `json:"findings"`
}

// checkedJob is an engine whose job copied one file and has been due for a
// check since yesterday.
func checkedJob(t *testing.T) *harness {
	t.Helper()
	ctx := context.Background()
	h := newHarness(t)
	if err := os.WriteFile(filepath.Join(h.left, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := h.runner.Run(ctx, "photos"); err != nil {
		t.Fatalf("run: %v", err)
	}
	if err := h.history.AwaitCheck(ctx, h.runner.Config().Jobs[0].Key(), "", time.Now().Add(-48*time.Hour)); err != nil {
		t.Fatalf("await: %v", err)
	}
	return h
}

func (h *harness) runCheck(t *testing.T) daemon.CheckRun {
	t.Helper()
	resp := h.post(t, "/api/check-due", "{}")
	defer resp.Body.Close()
	var run daemon.CheckRun
	if err := json.NewDecoder(resp.Body).Decode(&run); err != nil {
		t.Fatalf("decode: %v", err)
	}
	return run
}

// rot changes the bytes of the copied file under its size and time.
func rot(t *testing.T, path string) {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat: %v", err)
	}
	if err := os.WriteFile(path, []byte("hullo"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if err := os.Chtimes(path, info.ModTime(), info.ModTime()); err != nil {
		t.Fatalf("chtimes: %v", err)
	}
}

func (h *harness) openFindings(t *testing.T) []anomaly.Finding {
	t.Helper()
	var list struct{ Open []anomaly.Finding }
	h.get(t, "/api/anomalies", &list)
	return list.Open
}

func TestAPhoneRunsTheCheckThatIsDue(t *testing.T) {
	h := checkedJob(t)
	var due struct{ Job, JobID string }
	h.get(t, "/api/check-due", &due)
	if due.Job != "photos" || due.JobID != h.runner.Config().Jobs[0].ID {
		t.Fatalf("due is %+v, want the job", due)
	}

	rot(t, filepath.Join(h.right, "a.txt"))
	if run := h.runCheck(t); run.Job != "photos" || !run.Finished || len(run.Found) != 1 || run.Found[0].Kind != "damaged" {
		t.Errorf("the check answered %+v", run)
	}
	if run := h.runCheck(t); run.Job != "" {
		t.Errorf("the job was checked twice: %+v", run)
	}

	var jobs []struct{ Check *daemon.Check }
	h.get(t, "/api/jobs", &jobs)
	if c := jobs[0].Check; c == nil || c.Last == nil || c.Last.Compared != 1 || c.Last.Found != 1 || c.Going != nil {
		t.Errorf("the job list shows %+v", c)
	}
	var one jobCheck
	h.get(t, "/api/jobs/photos/file-check", &one)
	if one.Last == nil || len(one.Findings) != 1 || one.Findings[0].Code != "contentChanged" || one.Findings[0].Side != "right" {
		t.Errorf("the job's check is %+v", one)
	}
}

func TestStartingARecordOverForgetsTheCheck(t *testing.T) {
	h := checkedJob(t)
	rot(t, filepath.Join(h.right, "a.txt"))
	h.runCheck(t)
	if open := h.openFindings(t); len(open) != 1 || open[0].Kind != anomaly.Damaged {
		t.Fatalf("the open findings are %+v", open)
	}
	req, err := http.NewRequest(http.MethodDelete, h.srv.URL+"/api/jobs/photos/state", nil)
	if err != nil {
		t.Fatal(err)
	}
	resp, err := h.srv.Client().Do(req)
	if err != nil {
		t.Fatalf("DELETE: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("DELETE: %s", resp.Status)
	}

	var one jobCheck
	h.get(t, "/api/jobs/photos/file-check", &one)
	if one.Last != nil || one.Findings == nil || len(one.Findings) != 0 {
		t.Errorf("left with %+v", one)
	}
	var jobs []struct{ Check *daemon.Check }
	h.get(t, "/api/jobs", &jobs)
	if jobs[0].Check != nil {
		t.Errorf("the job list still shows %+v", jobs[0].Check)
	}
	if open := h.openFindings(t); len(open) != 0 {
		t.Errorf("the findings %+v outlived the record", open)
	}
}
