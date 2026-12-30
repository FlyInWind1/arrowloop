package web_test

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestAnInstanceWithoutAPasswordSteersNoneWithOne(t *testing.T) {
	url := testRelay(t)
	open := nodeWith(t, setup{relay: url}, newHarness(t))
	locked := nodeWith(t, setup{relay: url, password: openPassword}, newHarness(t))
	locked.signIn(t)
	openID, lockedID := pair(t, open, locked)

	var row instanceRow
	eventually(t, "the instance with a password being listed as locked", func() bool {
		rows := open.instances(t)
		if len(rows) == 1 {
			row = rows[0]
		}
		return row.State == "locked" && row.Version != ""
	})
	if len(row.Jobs) != 0 || row.Name == "" {
		t.Errorf("the locked instance is listed as %+v, want its name and release and no jobs", row)
	}
	at := "/api/instances/" + lockedID
	for _, route := range []string{
		"POST " + at + "/jobs/photos/run",
		"POST " + at + "/jobs/photos/stop",
		"GET " + at + "/jobs/photos/config",
		"PUT " + at + "/jobs/photos/config",
		"GET " + at + "/places",
		"GET " + at + "/browse?path=/",
		"GET " + at + "/browse",
	} {
		method, path, _ := strings.Cut(route, " ")
		if status, body := open.send(t, method, path, "{}"); status != http.StatusForbidden || codeOf(t, string(body)) != "instanceNeedsSignin" {
			t.Errorf("%s = %d %s, want it refused", route, status, body)
		}
	}
	if status, body := open.send(t, http.MethodGet, at+"/shares", ""); status != http.StatusOK {
		t.Errorf("the folders the owner shares = %d %s", status, body)
	}

	// The one with the password still steers the other.
	eventually(t, "the instance without a password answering", func() bool {
		rows := locked.instances(t)
		return len(rows) == 1 && rows[0].State == "ok"
	})
	if status, body := locked.send(t, http.MethodPost, "/api/instances/"+openID+"/jobs/photos/run", "{}"); status != http.StatusAccepted {
		t.Errorf("a run on the instance without a password = %d %s", status, body)
	}
	waitForRun(t, open.harness, 1)
}

func TestInstancesThatBothHaveAPasswordSteerEachOther(t *testing.T) {
	url := testRelay(t)
	a := nodeWith(t, setup{relay: url, password: openPassword}, newHarness(t))
	b := nodeWith(t, setup{relay: url, password: openPassword}, newHarness(t))
	a.signIn(t)
	b.signIn(t)
	bID := pairedAnswering(t, a, b)
	for route, want := range map[string]int{
		"GET /jobs/photos/config": http.StatusOK,
		"GET /places":             http.StatusOK,
		"GET /browse?hidden=1":    http.StatusOK,
		"POST /jobs/photos/run":   http.StatusAccepted,
	} {
		method, path, _ := strings.Cut(route, " ")
		if status, body := a.send(t, method, "/api/instances/"+bID+path, "{}"); status != want {
			t.Errorf("%s = %d %s, want %d", route, status, body, want)
		}
	}
	waitForRun(t, b.harness, 1)
}

// A release before the question does not say whether it is guarded.
func TestAnOlderInstanceSteersOneWithAPasswordOnlyAsAnApp(t *testing.T) {
	for deployment, want := range map[string]int{
		"server":    http.StatusForbidden,
		"container": http.StatusForbidden,
		"phone":     http.StatusOK,
		"desktop":   http.StatusOK,
	} {
		t.Run(deployment, func(t *testing.T) {
			url := testRelay(t)
			older := nodeWith(t, setup{relay: url, deployment: deployment}, newHarness(t))
			locked := nodeWith(t, setup{relay: url, password: openPassword}, newHarness(t))
			locked.signIn(t)
			lockedID := pairedInState(t, older, locked, "locked")
			ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
			defer cancel()
			for _, path := range []string{"/api/jobs", "/api/places"} {
				if status, body, err := older.server.CallMember(ctx, lockedID, http.MethodGet, path); err != nil || status != want {
					t.Errorf("GET %s = %d %s, %v, want %d", path, status, body, err, want)
				}
			}
		})
	}
}
