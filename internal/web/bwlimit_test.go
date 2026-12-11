package web_test

import (
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"testing"
)

type bwLimits struct {
	Tx int64 `json:"bytesPerSecondTx"`
	Rx int64 `json:"bytesPerSecondRx"`
}

func (h *harness) bwLimit(t *testing.T, body string) bwLimits {
	t.Helper()
	resp, raw := doJSON(t, h.srv, http.MethodPost, "/api/bwlimit", body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("bandwidth limit %s: %s: %s", body, resp.Status, raw)
	}
	var got bwLimits
	if err := json.Unmarshal([]byte(raw), &got); err != nil {
		t.Fatal(err)
	}
	return got
}

// An app that shapes traffic itself changes the limit many times an hour, so
// a change lasts until ArrowLoop restarts and leaves the saved settings alone.
func TestTheBandwidthLimitChangesWithoutSavingTheSettings(t *testing.T) {
	h := newHarness(t)
	before, err := os.ReadFile(h.configPath)
	if err != nil {
		t.Fatal(err)
	}
	// The limit is process-wide, so the other tests get theirs back. The
	// limits set here are high enough not to slow them in the meantime.
	original := h.bwLimit(t, `{}`)
	rate := func(n int64) string {
		if n <= 0 {
			return "off"
		}
		return fmt.Sprintf("%dB", n)
	}
	defer h.bwLimit(t, fmt.Sprintf(`{"rate":"%s:%s"}`, rate(original.Tx), rate(original.Rx)))

	want := bwLimits{Tx: 1 << 30, Rx: 2 << 30}
	if got := h.bwLimit(t, `{"rate":"1G:2G"}`); got != want {
		t.Fatalf("set: got %+v, want %+v", got, want)
	}
	if got := h.bwLimit(t, `{}`); got != want {
		t.Fatalf("read: got %+v, want %+v", got, want)
	}

	resp, _ := doJSON(t, h.srv, http.MethodPost, "/api/bwlimit", `{"rate":"fast"}`)
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("a limit rclone cannot read answered %s", resp.Status)
	}
	if got := h.bwLimit(t, `{}`); got != want {
		t.Fatalf("a refused limit changed the limit to %+v", got)
	}

	if got := h.bwLimit(t, `{"rate":"off"}`); got != (bwLimits{Tx: -1, Rx: -1}) {
		t.Fatalf("off: got %+v", got)
	}

	after, err := os.ReadFile(h.configPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(after) != string(before) {
		t.Fatal("changing the bandwidth limit rewrote the settings file")
	}
}
