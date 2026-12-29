package web

import (
	"fmt"
	"net/http"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/verify"
)

// readFileCheck answers with the last check the engine made of a job's files
// by itself, what it found, and the one going now.
func (s *Server) readFileCheck(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	j, ok := s.Runner.Config().Find(name)
	if !ok {
		writeError(w, http.StatusNotFound, fmt.Errorf("no job called %q", name))
		return
	}
	check, found, err := s.Runner.CheckFound(r.Context(), j.Key())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if found == nil {
		found = []verify.Finding{}
	}
	writeJSON(w, http.StatusOK, struct {
		daemon.Check
		Findings []verify.Finding `json:"findings"`
	}{check, found})
}

// checkDue names the job whose files are due for a check, for Android to
// decide whether a wake-up is worth it. It answers {} when none is.
func (s *Server) checkDue(w http.ResponseWriter, r *http.Request) {
	var due struct {
		Job   string `json:"job,omitempty"`
		JobID string `json:"jobId,omitempty"`
	}
	if j, ok := s.Runner.Config().Find(s.Runner.CheckDue(r.Context(), time.Now())); ok {
		due.Job, due.JobID = j.Name, j.ID
	}
	writeJSON(w, http.StatusOK, due)
}

// runCheckDue makes that check. Like runDue it blocks, since the caller is
// Android, and closing the request stops the check until the next call.
func (s *Server) runCheckDue(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.Runner.RunCheck(r.Context(), time.Now()))
}
