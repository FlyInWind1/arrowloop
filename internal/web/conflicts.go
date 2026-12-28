package web

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
)

// conflictView is one open conflict as the screen shows it.
type conflictView struct {
	Job   string `json:"job"`
	JobID string `json:"jobId,omitempty"`
	// Copy names the conflict when deciding it: the set-aside version's path.
	Copy  string `json:"copy"`
	Plain string `json:"plain"`
	// Side is the side the set-aside version came from.
	Side string `json:"side"`
	// At is when the run that kept both versions began.
	At    string   `json:"at"`
	Left  sideView `json:"left"`
	Right sideView `json:"right"`
	// Why is the reason code of the conflict, empty where it was not kept.
	Why string `json:"why,omitempty"`
}

// unreadView is a job whose conflicts could not be read. Unchecked is one
// whose VPN is off, which the list does not bring up unless asked for the job.
type unreadView struct {
	Job       string           `json:"job"`
	JobID     string           `json:"jobId,omitempty"`
	Error     string           `json:"error"`
	Failure   *failure.Failure `json:"failure,omitempty"`
	Unchecked bool             `json:"unchecked,omitempty"`
}

func versionView(v apply.Version) sideView {
	return sideView{Path: v.Path, Size: v.Size, Mod: v.Mod.UTC().Format(time.RFC3339)}
}

// listConflicts answers with every open conflict, or those of the one job asked
// for, and the jobs that could not be read.
func (s *Server) listConflicts(w http.ResponseWriter, r *http.Request) {
	only := r.URL.Query().Get("job")
	found, unread := s.Runner.Conflicts(r.Context(), only, only != "" && r.URL.Query().Get("connect") != "")
	out := struct {
		Conflicts []conflictView `json:"conflicts"`
		Unread    []unreadView   `json:"unread"`
	}{Conflicts: make([]conflictView, 0, len(found)), Unread: make([]unreadView, 0, len(unread))}
	for _, c := range found {
		out.Conflicts = append(out.Conflicts, conflictView{
			Job: c.Job, JobID: c.JobID, Copy: c.Copy, Plain: c.Plain, Side: c.Side.String(),
			At:   c.At.UTC().Format(time.RFC3339),
			Left: versionView(c.Left), Right: versionView(c.Right),
			Why: c.Why,
		})
	}
	for _, u := range unread {
		if errors.Is(u.Err, vpnconn.ErrNotUp) {
			out.Unread = append(out.Unread, unreadView{Job: u.Job, JobID: u.JobID, Unchecked: true})
			continue
		}
		out.Unread = append(out.Unread, unreadView{Job: u.Job, JobID: u.JobID, Error: u.Err.Error(), Failure: failure.OfError(u.Err)})
	}
	writeJSON(w, http.StatusOK, out)
}

// seenVersion is a version as the page listed it.
type seenVersion struct {
	Size int64     `json:"size"`
	Mod  time.Time `json:"mod"`
}

func (v seenVersion) version() apply.Version {
	return apply.Version{Size: v.Size, Mod: v.Mod}
}

// decideConflicts carries out the choices made on one job's conflicts and
// answers once they are done, with the run that did it. The work runs on a
// context of its own, so leaving the page does not stop it halfway.
func (s *Server) decideConflicts(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Decisions []struct {
			Copy string `json:"copy"`
			Keep string `json:"keep"`
			// Left and Right are the versions the choice was made on. A
			// request without them decides on whatever is there.
			Left  *seenVersion `json:"left"`
			Right *seenVersion `json:"right"`
		} `json:"decisions"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	name := r.PathValue("name")
	if _, ok := s.Runner.Config().Find(name); !ok {
		writeError(w, http.StatusNotFound, fmt.Errorf("no job called %q", name))
		return
	}
	decisions := make([]apply.Decision, 0, len(body.Decisions))
	for _, d := range body.Decisions {
		decision := apply.Decision{Copy: d.Copy, Keep: plan.ParseResolution(d.Keep)}
		if d.Left != nil && d.Right != nil {
			decision.Shown = &apply.Shown{Left: d.Left.version(), Right: d.Right.version()}
		}
		decisions = append(decisions, decision)
	}
	if len(decisions) == 0 {
		writeError(w, http.StatusBadRequest, errors.New("nothing was decided"))
		return
	}

	run, err := s.Runner.Decide(context.WithoutCancel(r.Context()), name, decisions)
	switch {
	case errors.Is(err, daemon.ErrAlreadyRunning):
		writeError(w, http.StatusConflict, err)
	case errors.Is(err, daemon.ErrOneWay):
		writeError(w, http.StatusBadRequest, err)
	case err != nil && run.Started.IsZero():
		writeError(w, http.StatusBadGateway, err)
	default:
		// A run that went wrong halfway is still a run, and its record says
		// what it managed.
		writeJSON(w, http.StatusOK, map[string]any{"job": name, "run": run})
	}
}

// comparedView is one version of a conflict with what it holds: its text, or
// its picture as a data address an img element shows as it is.
type comparedView struct {
	sideView
	Kind     string  `json:"kind"`
	Text     *string `json:"text,omitempty"`
	Picture  string  `json:"picture,omitempty"`
	TooLarge bool    `json:"tooLarge,omitempty"`
	Limit    int64   `json:"limit,omitempty"`
}

func comparedOf(c daemon.Content) comparedView {
	out := comparedView{sideView: versionView(c.Version), Kind: c.Kind, TooLarge: c.TooLarge, Limit: c.Limit}
	switch {
	case c.Body == nil:
	case c.Kind == daemon.KindText:
		text := string(c.Body)
		out.Text = &text
	case c.Kind == daemon.KindPicture:
		out.Picture = "data:" + c.Type + ";base64," + base64.StdEncoding.EncodeToString(c.Body)
	}
	return out
}

// compareConflict answers with both versions of one open conflict, named by
// its set-aside copy, so they can be told apart before one is kept. Only a
// copy the job's record holds is read, through the job's own sides.
func (s *Server) compareConflict(w http.ResponseWriter, r *http.Request) {
	got, err := s.Runner.CompareConflict(r.Context(), r.PathValue("name"), r.URL.Query().Get("copy"))
	switch {
	case errors.Is(err, daemon.ErrNoSuchJob), errors.Is(err, apply.ErrNotOpen):
		writeError(w, http.StatusNotFound, err)
	case errors.Is(err, daemon.ErrOneWay):
		writeError(w, http.StatusBadRequest, err)
	case err != nil:
		writeError(w, http.StatusBadGateway, err)
	default:
		writeJSON(w, http.StatusOK, struct {
			Left  comparedView `json:"left"`
			Right comparedView `json:"right"`
		}{comparedOf(got.Left), comparedOf(got.Right)})
	}
}
