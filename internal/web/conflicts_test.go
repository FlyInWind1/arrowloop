package web_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type conflictList struct {
	Conflicts []struct {
		Job, Copy, Plain, Side, At string
		Left, Right                struct {
			Path string
			Size int64
			Mod  string
		}
	}
	Unread []struct{ Job, Error string }
}

// keepBoth leaves notes.txt as a conflict a run kept both versions of, with
// the left edit the older one.
func keepBoth(t *testing.T, h *harness) {
	t.Helper()
	ctx := context.Background()
	stamp := func(dir string, when time.Time) {
		if err := os.Chtimes(filepath.Join(dir, "notes.txt"), when, when); err != nil {
			t.Fatalf("stamp: %v", err)
		}
	}
	write(t, h.left, "notes.txt", "first")
	stamp(h.left, time.Now().Add(-2*time.Hour))
	if _, err := h.runner.Run(ctx, "photos"); err != nil {
		t.Fatalf("first run: %v", err)
	}
	write(t, h.left, "notes.txt", "left edit")
	stamp(h.left, time.Now().Add(-time.Hour))
	write(t, h.right, "notes.txt", "right edit, and longer")
	if _, err := h.runner.Run(ctx, "photos"); err != nil {
		t.Fatalf("second run: %v", err)
	}
}

func TestTheConflictListShowsBothVersions(t *testing.T) {
	h := newHarness(t)
	keepBoth(t, h)

	var list conflictList
	h.get(t, "/api/conflicts", &list)
	if len(list.Conflicts) != 1 {
		t.Fatalf("expected one conflict, got %+v", list)
	}
	c := list.Conflicts[0]
	if c.Job != "photos" || c.Plain != "notes.txt" || c.Side != "left" || !strings.Contains(c.Copy, ".conflict-left-") {
		t.Fatalf("the conflict reads wrong: %+v", c)
	}
	if c.Left.Size != int64(len("left edit")) || c.Right.Size != int64(len("right edit, and longer")) {
		t.Errorf("the sizes are %d and %d", c.Left.Size, c.Right.Size)
	}
	if c.Left.Mod >= c.Right.Mod {
		t.Errorf("the right version is the newer, got %s and %s", c.Left.Mod, c.Right.Mod)
	}
}

func TestDecidingOverTheAPIChangesTheFilesOnDisk(t *testing.T) {
	h := newHarness(t)
	keepBoth(t, h)
	var list conflictList
	h.get(t, "/api/conflicts", &list)

	resp := h.post(t, "/api/jobs/photos/conflicts", `{"decisions":[{"copy":"`+list.Conflicts[0].Copy+`","keep":"left"}]}`)
	body, _ := io.ReadAll(resp.Body)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("decide: %s %s", resp.Status, body)
	}
	for _, dir := range []string{h.left, h.right} {
		got, err := os.ReadFile(filepath.Join(dir, "notes.txt"))
		if err != nil || string(got) != "left edit" {
			t.Errorf("%s holds %q (%v), not the chosen version", dir, got, err)
		}
	}

	h.get(t, "/api/conflicts", &list)
	if len(list.Conflicts) != 0 {
		t.Errorf("the decided conflict is still listed: %+v", list.Conflicts)
	}
}

func TestAChoiceMadeOnAnOlderListLeavesTheConflictOpen(t *testing.T) {
	h := newHarness(t)
	keepBoth(t, h)
	var list conflictList
	h.get(t, "/api/conflicts", &list)
	was := list.Conflicts[0]
	write(t, h.right, "notes.txt", "edited and synced since the page was read")
	if _, err := h.runner.Run(context.Background(), "photos"); err != nil {
		t.Fatalf("third run: %v", err)
	}

	decide := func(c any) {
		body, err := json.Marshal(map[string]any{"decisions": []any{c}})
		if err != nil {
			t.Fatal(err)
		}
		resp := h.post(t, "/api/jobs/photos/conflicts", string(body))
		answer, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Fatalf("decide: %s %s", resp.Status, answer)
		}
	}
	keepLeft := func() map[string]any {
		h.get(t, "/api/conflicts", &list)
		if len(list.Conflicts) != 1 {
			t.Fatalf("expected one conflict, got %+v", list)
		}
		c := list.Conflicts[0]
		return map[string]any{"copy": c.Copy, "keep": "left",
			"left":  map[string]any{"size": c.Left.Size, "mod": c.Left.Mod},
			"right": map[string]any{"size": c.Right.Size, "mod": c.Right.Mod}}
	}
	stale := keepLeft()
	stale["right"] = map[string]any{"size": was.Right.Size, "mod": was.Right.Mod}

	decide(stale)
	if got, _ := os.ReadFile(filepath.Join(h.right, "notes.txt")); string(got) != "edited and synced since the page was read" {
		t.Errorf("the right side holds %q", got)
	}
	decide(keepLeft())
	if got, _ := os.ReadFile(filepath.Join(h.right, "notes.txt")); string(got) != "left edit" {
		t.Errorf("the right side holds %q after the choice on the current list", got)
	}
}

func TestDecidingNothingIsRefused(t *testing.T) {
	h := newHarness(t)
	for path, want := range map[string]int{
		"/api/jobs/photos/conflicts": http.StatusBadRequest,
		"/api/jobs/nobody/conflicts": http.StatusNotFound,
	} {
		resp := h.post(t, path, `{"decisions":[]}`)
		resp.Body.Close()
		if resp.StatusCode != want {
			t.Errorf("%s answered %s, want %d", path, resp.Status, want)
		}
	}
}

// The phone asks before a decided conflict deletes the other version for good.
func TestTheJobListNamesAJobThatKeepsNoTrash(t *testing.T) {
	h := engineFor(t, `{"jobs":[{"name":"photos","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/photos.db","noTrash":true}]}`)
	var jobs []struct{ NoTrash bool }
	h.get(t, "/api/jobs", &jobs)
	if len(jobs) != 1 || !jobs[0].NoTrash {
		t.Errorf("got %+v, want the job without a trash", jobs)
	}
}
