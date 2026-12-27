package web_test

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/web"
	"github.com/junkerderprovinz/arrowloop/internal/wifi"
)

type fakeWifi struct {
	state wifi.State
	err   error
	asked int
}

func (f *fakeWifi) Read() (wifi.State, error) { return f.state, f.err }
func (f *fakeWifi) Ask() error                { f.asked++; return f.err }

func answer(t *testing.T, s *web.Server, method, path string) *httptest.ResponseRecorder {
	t.Helper()
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	return rec
}

func TestAnAppThatReadsTheWifiSaysSoAndNamesIt(t *testing.T) {
	h := newHarness(t)
	on := &fakeWifi{state: wifi.State{Name: "Home"}}
	s := &web.Server{History: h.history, Runner: h.runner, Wifi: on}

	var can struct{ Wifi bool }
	if err := json.Unmarshal(answer(t, s, http.MethodGet, "/api/capabilities").Body.Bytes(), &can); err != nil || !can.Wifi {
		t.Errorf("the capabilities leave the wifi out (%v)", err)
	}
	if got := answer(t, s, http.MethodGet, "/api/wifi").Body.String(); got != `{"name":"Home","denied":false}`+"\n" {
		t.Errorf("GET /api/wifi answered %q", got)
	}
	if rec := answer(t, s, http.MethodPost, "/api/wifi/access"); rec.Code != http.StatusNoContent || on.asked != 1 {
		t.Errorf("POST /api/wifi/access answered %d and asked the system %d times", rec.Code, on.asked)
	}

	on.err = errors.New("no answer")
	for method, path := range map[string]string{http.MethodGet: "/api/wifi", http.MethodPost: "/api/wifi/access"} {
		if rec := answer(t, s, method, path); rec.Code != http.StatusInternalServerError {
			t.Errorf("%s %s answered %d when the system failed", method, path, rec.Code)
		}
	}
}

func TestWithoutAWifiReaderThereAreNoWifiRoutes(t *testing.T) {
	h := newHarness(t)
	s := &web.Server{History: h.history, Runner: h.runner}
	var can struct{ Wifi bool }
	if err := json.Unmarshal(answer(t, s, http.MethodGet, "/api/capabilities").Body.Bytes(), &can); err != nil || can.Wifi {
		t.Errorf("the capabilities claim a wifi (%v)", err)
	}
	for method, path := range map[string]string{http.MethodGet: "/api/wifi", http.MethodPost: "/api/wifi/access"} {
		if rec := answer(t, s, method, path); rec.Code != http.StatusNotFound {
			t.Errorf("%s %s answered %d", method, path, rec.Code)
		}
	}
}

func TestTheJobListSaysWhichJobsWaitForTheirWifi(t *testing.T) {
	h := engineFor(t, `{"jobs":[
		{"name":"notes","left":"%[1]s/left","right":"cloud:notes","state":"%[1]s/b.db","schedule":"@hourly"},
		{"name":"photos","left":"%[1]s/left","right":"cloud:photos","state":"%[1]s/a.db","schedule":"@hourly","wifis":["Home"]}]}`)
	s := &web.Server{History: h.history, Runner: h.runner, Wifi: &fakeWifi{state: wifi.State{Name: "Airport"}}}
	var jobs []struct{ Name, Held string }
	if err := json.Unmarshal(answer(t, s, http.MethodGet, "/api/jobs").Body.Bytes(), &jobs); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if len(jobs) != 2 || jobs[0].Held != "" || jobs[1].Held != "otherWifi" {
		t.Errorf("the list says %+v", jobs)
	}
}
