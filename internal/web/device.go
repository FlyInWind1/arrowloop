package web

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/hold"
)

// The phone decides whether its state should hold scheduled runs and sends the
// verdict with a sentence for the log, rather than raw flags this layer would
// have to interpret.

// readDevice says what was last reported, and whether it is still believed: a
// killed reporter's hold expires, and a client can say the app has not
// reported for a while.
func (s *Server) readDevice(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.Hold.State())
}

// writeDevice records a report. An empty reason clears the hold.
func (s *Server) writeDevice(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Reason  string    `json:"reason"`
		Offline bool      `json:"offline"`
		Wifi    hold.Wifi `json:"wifi"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	s.Hold.Report(body.Reason, body.Offline, body.Wifi)
	writeJSON(w, http.StatusOK, s.Hold.State())
}

// runDue runs every job whose schedule has come round since it last succeeded.
// Unlike the other run routes it blocks until they are done, because the caller
// is Android holding a wake lock until the copying has finished. The summary
// lets the phone's notification tell success from failure. A wake-up because
// the phone's media changed runs the watching jobs it reached as well.
func (s *Server) runDue(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Changed    bool     `json:"changed"`
		Paths      []string `json:"paths"`
		Unresolved bool     `json:"unresolved"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	var due dueAnswer
	if body.Changed {
		due.Due = s.Runner.RunChanged(r.Context(), daemon.Change{Paths: body.Paths, Unresolved: body.Unresolved})
	} else {
		due.Due = s.Runner.RunDue(r.Context())
	}
	if due.Reason != "" {
		due.Failure = failure.Of(due.Reason)
		for _, j := range s.Runner.Config().Jobs {
			if strings.HasPrefix(due.Reason, j.Name+": ") && len(j.Name) > len(due.FailedJob) {
				due.FailedJob = j.Name
			}
		}
	}
	writeJSON(w, http.StatusOK, due)
}

// dueAnswer is a wake-up's summary with the first failure named, so the
// phone's notification can say it in the phone's language.
type dueAnswer struct {
	daemon.Due
	FailedJob string           `json:"failedJob,omitempty"`
	Failure   *failure.Failure `json:"failure,omitempty"`
}
