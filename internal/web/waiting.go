package web

import (
	"errors"
	"net/http"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
)

// backupBusy is the code a backup is refused with while a job runs.
const backupBusy = "backup-busy"

// readWaitingBackup tells which backup another app handed back waits for its
// password, null while none does.
func (s *Server) readWaitingBackup(w http.ResponseWriter, _ *http.Request) {
	waiting, err := s.Runner.Waiting()
	switch {
	case errors.Is(err, daemon.ErrNoneWaiting):
		writeJSON(w, http.StatusOK, map[string]any{"waiting": nil})
	case err != nil:
		writeError(w, http.StatusInternalServerError, err)
	default:
		writeJSON(w, http.StatusOK, map[string]any{"waiting": waiting})
	}
}

// restoreWaitingBackup puts that backup back with the password that was in
// force when it was made.
func (s *Server) restoreWaitingBackup(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Password string `json:"password"`
	}
	if !readBody(w, r, &body) {
		return
	}
	s.saving.Lock()
	defer s.saving.Unlock()
	err := s.Runner.ImportWaiting(r.Context(), body.Password)
	switch {
	case errors.Is(err, daemon.ErrNoneWaiting):
		writeError(w, http.StatusNotFound, err)
	case errors.Is(err, daemon.ErrBusy):
		writeJSON(w, http.StatusConflict, map[string]string{"code": backupBusy, "error": err.Error()})
	case err != nil:
		refuseBackup(w, err)
	default:
		writeJSON(w, http.StatusOK, map[string]any{"jobs": len(s.Runner.Config().Jobs)})
	}
}

// dropWaitingBackup throws that backup away. The app that brought it still has
// it.
func (s *Server) dropWaitingBackup(w http.ResponseWriter, _ *http.Request) {
	s.saving.Lock()
	defer s.saving.Unlock()
	if err := s.Runner.DropWaiting(); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
