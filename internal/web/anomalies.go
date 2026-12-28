package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
)

// listAnomalies answers with the open findings, loudest first, and the ones
// closed lately.
func (s *Server) listAnomalies(w http.ResponseWriter, r *http.Request) {
	open, closed := s.Runner.Findings(r.Context())
	if open == nil {
		open = []anomaly.Finding{}
	}
	if closed == nil {
		closed = []anomaly.Finding{}
	}
	named(open)
	named(closed)
	writeJSON(w, http.StatusOK, map[string]any{"open": open, "closed": closed})
}

// named reads the kind of failure out of each failing finding's own words.
func named(findings []anomaly.Finding) {
	for i := range findings {
		if findings[i].Kind == anomaly.Failing {
			findings[i].Failure = failure.Of(findings[i].Detail)
		}
	}
}

// listLearning answers with every job and how far its habits are learned.
func (s *Server) listLearning(w http.ResponseWriter, r *http.Request) {
	learning := s.Runner.Learning(r.Context())
	if learning == nil {
		learning = []daemon.JobLearning{}
	}
	writeJSON(w, http.StatusOK, learning)
}

// heldAgain is the code of a refused answer to a change that has grown since
// it was shown.
const heldAgain = "held-again"

// answerAnomaly starts the run that answers a held job: letting the refused
// change run, or taking it back. Like any run it gets a context of its own and
// reports through the event stream, where a brake that refuses again shows as
// the finding's new figures. A change that is no longer the one the question
// showed is refused before anything starts.
func (s *Server) answerAnomaly(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	f, ok := s.Runner.Finding(id)
	if !ok || !f.Held {
		writeError(w, http.StatusNotFound, fmt.Errorf("no held job behind %q; it may have been answered already", id))
		return
	}
	answer := s.Runner.TakeBack
	switch r.PathValue("answer") {
	case "run":
		var body struct {
			Mark string `json:"mark"`
		}
		if r.ContentLength > 0 {
			if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
				writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
				return
			}
		}
		if body.Mark != "" && body.Mark != f.Mark {
			writeJSON(w, http.StatusConflict, map[string]any{
				"error": anomaly.ErrChanged.Error(), "code": heldAgain, "values": map[string]string{"job": f.Job},
			})
			return
		}
		answer = func(ctx context.Context, id string) (history.Run, error) {
			return s.Runner.Approve(ctx, id, body.Mark)
		}
	case "back":
	default:
		writeError(w, http.StatusNotFound, fmt.Errorf("no such address: %s", r.URL.Path))
		return
	}
	go func() {
		// A failure is in the run log, and a second refusal in the finding.
		_, _ = answer(context.Background(), id)
	}()
	writeJSON(w, http.StatusAccepted, map[string]string{"job": f.Job, "status": "started"})
}

// acknowledgeAnomaly closes a note somebody has seen.
func (s *Server) acknowledgeAnomaly(w http.ResponseWriter, r *http.Request) {
	err := s.Runner.Acknowledge(r.PathValue("id"))
	switch {
	case errors.Is(err, anomaly.ErrUnknown):
		writeError(w, http.StatusNotFound, err)
	case err != nil:
		writeError(w, http.StatusBadRequest, err)
	default:
		writeJSON(w, http.StatusOK, map[string]bool{"acknowledged": true})
	}
}
