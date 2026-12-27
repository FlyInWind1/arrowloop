package web

import "net/http"

func (s *Server) readWifi(w http.ResponseWriter, _ *http.Request) {
	now, err := s.Wifi.Read()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, now)
}

func (s *Server) askForWifi(w http.ResponseWriter, _ *http.Request) {
	if err := s.Wifi.Ask(); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
