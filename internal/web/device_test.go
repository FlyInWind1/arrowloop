package web_test

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/hold"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// deviceServer is a server with a hold store, as the phone build has.
func deviceServer(t *testing.T) (*httptest.Server, *hold.Store) {
	t.Helper()
	h := newHarness(t)
	held := hold.New()
	s := &web.Server{History: h.history, Runner: h.runner, Hold: held}
	srv := httptest.NewServer(s.Handler())
	t.Cleanup(srv.Close)
	return srv, held
}

func TestWithoutAHoldStoreThereIsNoDeviceRoute(t *testing.T) {
	h := newHarness(t)
	resp, err := h.srv.Client().Get(h.srv.URL + "/api/device")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp.Body.Close()
	// 404 rather than the interface's HTML with a 200.
	if resp.StatusCode != http.StatusNotFound {
		t.Fatalf("a build with nothing to report to answered /api/device with %s", resp.Status)
	}
}

func TestAReportReachesTheConditionThatHoldsRuns(t *testing.T) {
	srv, held := deviceServer(t)

	req, _ := http.NewRequest(http.MethodPut, srv.URL+"/api/device",
		strings.NewReader(`{"reason":"this phone is on battery"}`))
	req.Header.Set("Content-Type", "application/json")
	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatalf("PUT: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("PUT /api/device: %s", resp.Status)
	}

	// What was posted has to reach the condition the runner asks, not only
	// the endpoint that reads it back.
	if err := held.Condition()(context.Background(), job.Job{Name: "photos"}); err == nil {
		t.Fatal("a reported reason did not reach the condition")
	}

	var state hold.State
	resp2, err := srv.Client().Get(srv.URL + "/api/device")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp2.Body.Close()
	if err := json.NewDecoder(resp2.Body).Decode(&state); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if state.Reason != "this phone is on battery" {
		t.Fatalf("the reason read back wrong: %+v", state)
	}
}

func TestCapabilitiesSayWhetherAnythingCanReport(t *testing.T) {
	h := newHarness(t)
	var plain map[string]any
	h.get(t, "/api/capabilities", &plain)
	if plain["device"] != false {
		t.Fatalf("a container claimed something could report to it: %v", plain["device"])
	}

	srv, _ := deviceServer(t)
	resp, err := srv.Client().Get(srv.URL + "/api/capabilities")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp.Body.Close()
	var phone map[string]any
	if err := json.NewDecoder(resp.Body).Decode(&phone); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if phone["device"] != true {
		t.Fatalf("a build with a hold store denied it: %v", phone["device"])
	}
}

func TestAReportedWifiReachesTheRunner(t *testing.T) {
	from := hold.Leaves()
	if len(from) == 0 {
		t.Skip("this machine has no route to leave by")
	}
	srv, held := deviceServer(t)
	body, _ := json.Marshal(map[string]any{"reason": "", "wifi": hold.Wifi{Name: "Home", Addresses: from}})
	req, _ := http.NewRequest(http.MethodPut, srv.URL+"/api/device", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	resp, err := srv.Client().Do(req)
	if err != nil {
		t.Fatalf("PUT: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("PUT /api/device: %s", resp.Status)
	}
	if got := held.Wifi(); got != "Home" {
		t.Fatalf("the runner hears of the wifi %q, want Home", got)
	}
}

func TestAWakeUpForAChangeRunsTheWatchingJobs(t *testing.T) {
	h := engineFor(t, `{"jobs":[{"name":"camera","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/camera.db","direction":"leftToRight","schedule":"0 * * * *","watch":true,"quietPeriod":"0s"}]}`)
	ran := func(body string) int {
		t.Helper()
		resp := h.post(t, "/api/run-due", body)
		defer resp.Body.Close()
		var due struct{ Ran int }
		if err := json.NewDecoder(resp.Body).Decode(&due); err != nil {
			t.Fatalf("decode: %v", err)
		}
		return due.Ran
	}
	ran(`{}`)

	if got := ran(`{}`); got != 0 {
		t.Fatalf("a wake-up by the clock ran %d jobs before their turn, want none", got)
	}
	if got := ran(`{"changed":true}`); got != 1 {
		t.Errorf("a wake-up for a change ran %d jobs, want the watching one", got)
	}
}

func TestAWakeUpForAChangeRunsOnlyTheJobThatHoldsTheFile(t *testing.T) {
	h := engineFor(t, `{"jobs":[{"name":"camera","left":"%[1]s/left","right":"%[1]s/right","state":"%[1]s/camera.db","direction":"leftToRight","schedule":"0 * * * *","watch":true,"quietPeriod":"0s"}]}`)
	ran := func(paths ...string) int {
		t.Helper()
		body, _ := json.Marshal(map[string]any{"changed": true, "paths": paths})
		resp := h.post(t, "/api/run-due", string(body))
		defer resp.Body.Close()
		var due struct{ Ran int }
		if err := json.NewDecoder(resp.Body).Decode(&due); err != nil {
			t.Fatalf("decode: %v", err)
		}
		return due.Ran
	}
	h.post(t, "/api/run-due", `{}`).Body.Close()

	if got := ran(h.dir + "/elsewhere/IMG_1.jpg"); got != 0 {
		t.Fatalf("a change outside the job's folder ran %d jobs, want none", got)
	}
	if got := ran(h.left + "/IMG_1.jpg"); got != 1 {
		t.Errorf("a change inside the job's folder ran %d jobs, want the job", got)
	}
}
