package web_test

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestThePreviewShowsWhichVersionANewerWinsJobKeeps(t *testing.T) {
	h := engineFor(t, `{"jobs":[{"name":"docs","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/docs.db","quietPeriod":"0s","newerWins":true}]}`)
	write(t, h.left, "report.docx", "first")
	if _, err := h.runner.Run(context.Background(), "docs"); err != nil {
		t.Fatalf("first run: %v", err)
	}
	now := time.Now()
	for _, side := range []struct {
		dir, content string
		mod          time.Time
	}{
		{h.left, "edited on the left", now.Add(-time.Hour)},
		{h.right, "edited on the right", now},
	} {
		write(t, side.dir, "report.docx", side.content)
		if err := os.Chtimes(filepath.Join(side.dir, "report.docx"), side.mod, side.mod); err != nil {
			t.Fatalf("chtimes: %v", err)
		}
	}

	var view struct {
		Actions []struct{ Path, Kind, Resolve string }
	}
	h.get(t, "/api/jobs/docs/plan", &view)
	if len(view.Actions) != 1 || view.Actions[0].Kind != "conflict" || view.Actions[0].Resolve != "right" {
		t.Fatalf("the conflict the newer right side wins shows as %+v", view.Actions)
	}
}

// A page sends back the versions it got from the plan, whose times are cut to
// the second.
func TestARunTakesTheVersionsThePreviewListed(t *testing.T) {
	h := engineFor(t, `{"jobs":[{"name":"docs","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/docs.db","quietPeriod":"0s","modWindow":"1ms"}]}`)
	write(t, h.left, "report.docx", "first")
	var view struct {
		Actions []struct {
			Path, Kind, From, To string
			Left, Right          json.RawMessage
		}
	}
	h.get(t, "/api/jobs/docs/plan", &view)
	if len(view.Actions) != 1 {
		t.Fatalf("the plan lists %+v, want the one new file", view.Actions)
	}
	a := view.Actions[0]
	body, err := json.Marshal(map[string]any{
		"only": []string{a.Path},
		"shown": map[string]any{a.Path: map[string]any{
			"kind": a.Kind, "from": a.From, "to": a.To, "versions": map[string]any{"left": a.Left},
		}},
	})
	if err != nil {
		t.Fatal(err)
	}
	resp := h.post(t, "/api/jobs/docs/run", string(body))
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("the run answered %d, want it started", resp.StatusCode)
	}
	deadline := time.Now().Add(20 * time.Second)
	for {
		if _, err := os.Stat(filepath.Join(h.right, "report.docx")); err == nil {
			return
		}
		if time.Now().After(deadline) {
			t.Fatal("the file never arrived, so the run did not take the row as it was listed")
		}
		time.Sleep(50 * time.Millisecond)
	}
}
