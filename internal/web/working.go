package web

import (
	"net/http"
	"sort"
)

// workView is one run or preview under way, in the shape the phone's engine
// service reads to keep the app in the foreground and to word its
// notification.
type workView struct {
	Job     string `json:"job"`
	ID      string `json:"id,omitempty"`
	Preview bool   `json:"preview,omitempty"`
	// Queued is a run still waiting for another one to finish.
	Queued bool `json:"queued,omitempty"`
	// Stage, Side, Done, Total and Guess are as on a progress event.
	Stage string `json:"stage,omitempty"`
	Side  string `json:"side,omitempty"`
	Done  int    `json:"done,omitempty"`
	Total int    `json:"total,omitempty"`
	Guess bool   `json:"guess,omitempty"`
	// Speed is the bytes a second a run moves.
	Speed int64 `json:"speed,omitempty"`
	// Share is how much of a run's plan is done, from 0 to 1.
	Share float64 `json:"share,omitempty"`
}

// listWorking lists the runs under way, the oldest first, then the runs
// waiting for their turn and the previews. It reads nothing from disk, so it
// can be asked every second.
func (s *Server) listWorking(w http.ResponseWriter, r *http.Request) {
	out := []workView{}
	for _, run := range s.Runner.Working() {
		v := workView{Job: run.Job, ID: run.JobID, Done: run.Done, Total: run.Total, Speed: run.Speed, Share: run.Share}
		if read := run.Reading; read.Stage != "" {
			v.Stage, v.Side, v.Done, v.Total, v.Guess = string(read.Stage), read.Side, read.Done, read.Total, read.Guess
		}
		out = append(out, v)
	}
	var queued []string
	for name := range s.Runner.Queued() {
		queued = append(queued, name)
	}
	sort.Strings(queued)
	for _, name := range queued {
		out = append(out, workView{Job: name, Queued: true})
	}
	previews := s.Runner.Previewing()
	keys := make([]string, 0, len(previews))
	for key := range previews {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		p := previews[key]
		out = append(out, workView{
			Job: p.Job, ID: key, Preview: true,
			Stage: p.Stage, Side: p.Side, Done: p.Done, Total: p.Total, Guess: p.Guess,
		})
	}
	writeJSON(w, http.StatusOK, out)
}
