package web

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	rclonefs "github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/trash"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
)

// The trash and versions handlers only translate between requests and
// internal/trash, which holds every decision, including the path check.

// keptEntry is one thing in a reserved directory, as the screen sees it.
type keptEntry struct {
	// Path is where the file was in the synced tree, which is where restoring
	// it puts it back.
	Path  string `json:"path"`
	RunID string `json:"runId"`
	// Remote is where the file is right now, for somebody using a file
	// manager.
	Remote string `json:"remote"`
	Size   int64  `json:"size"`

	// Filed is when the run that put this here happened, or null when that is
	// not known, which keeps the entry safe from pruning by age.
	Filed *string `json:"filed"`

	// Modified is the file's own modification time, which a move into the
	// trash preserves; it is not when the file was deleted.
	Modified string `json:"modified"`
}

type keptAnswer struct {
	Job   string `json:"job"`
	Side  string `json:"side"`
	Store string `json:"store"`
	Dir   string `json:"dir"`
	// Total and Bytes are how many entries the side holds and their size,
	// counting those beyond the ones listed.
	Total   int         `json:"total"`
	Bytes   int64       `json:"bytes"`
	Entries []keptEntry `json:"entries"`

	// Mark fingerprints every entry, the unlisted ones too. Emptying or
	// pruning carries it back, so what goes is what was shown.
	Mark string `json:"mark"`
}

// listTrash reads what one side's trash holds.
func (s *Server) listTrash(w http.ResponseWriter, r *http.Request) {
	store, ok := trashStore(w, r)
	if !ok {
		return
	}
	s.listKept(w, r, store)
}

// listVersions reads the versions one side has kept.
func (s *Server) listVersions(w http.ResponseWriter, r *http.Request) {
	s.listKept(w, r, trash.Versions)
}

func (s *Server) listKept(w http.ResponseWriter, r *http.Request, store trash.Store) {
	name, side := r.PathValue("name"), r.PathValue("side")
	f, code, err := s.sideOf(r.Context(), name, side)
	if err != nil {
		writeError(w, code, err)
		return
	}

	entries, err := trash.List(r.Context(), f, store)
	if err != nil {
		writeError(w, http.StatusBadGateway, err)
		return
	}
	writeJSON(w, http.StatusOK, answerOf(name, side, store, entries, keptLimit(r)))
}

// answerOf renders a listing, sending at most limit entries.
func answerOf(name, side string, store trash.Store, entries []trash.Entry, limit int) keptAnswer {
	out := keptAnswer{Job: name, Side: side, Store: store.Name(), Dir: store.Dir(), Total: len(entries), Mark: markOf(entries)}
	for _, e := range entries {
		out.Bytes += e.Size
	}
	// The cap is on what is sent, not on what is counted.
	entries = entries[:min(len(entries), limit)]
	out.Entries = make([]keptEntry, 0, len(entries))
	for _, e := range entries {
		view := keptEntry{
			Path:     e.Path,
			RunID:    e.RunID,
			Remote:   e.Remote,
			Size:     e.Size,
			Modified: e.Modified.UTC().Format(time.RFC3339),
		}
		if e.Known() {
			filed := e.Filed.UTC().Format(time.RFC3339)
			view.Filed = &filed
		}
		out.Entries = append(out.Entries, view)
	}
	return out
}

// sideTrash is one side of one job in the listing across every job. A side
// that cannot be read carries the reason instead of failing the rest, with the
// kind of failure where the reason names one. Unchecked is a side only its
// job's VPN reaches while that VPN is off, which the listing leaves alone.
type sideTrash struct {
	keptAnswer
	Error     string           `json:"error,omitempty"`
	Failure   *failure.Failure `json:"failure,omitempty"`
	Unchecked bool             `json:"unchecked,omitempty"`
}

// trashWait bounds listing one side, since rclone waits minutes on a server
// that accepts the connection and never answers.
var trashWait = time.Minute

// listAllTrash reads the trash of every job's two sides, or of the one job
// asked for. The sides are read at once, since each can be a remote that takes
// its time to list. The page asks for it on every load and after every run, so
// it brings no VPN up unless connect says somebody asked for that job.
func (s *Server) listAllTrash(w http.ResponseWriter, r *http.Request) {
	only, limit := r.URL.Query().Get("job"), keptLimit(r)
	connect := only != "" && r.URL.Query().Get("connect") != ""
	var out []sideTrash
	for _, j := range s.Runner.Config().Jobs {
		if only != "" && j.Name != only {
			continue
		}
		for _, side := range []string{"left", "right"} {
			if spec, _ := sideSpec(j, side); spec != "" {
				out = append(out, sideTrash{keptAnswer: keptAnswer{Job: j.Name, Side: side, Store: trash.Trash.Name(), Dir: trash.Trash.Dir(), Entries: []keptEntry{}}})
			}
		}
	}

	var wg sync.WaitGroup
	for i := range out {
		wg.Add(1)
		go func(at *sideTrash) {
			defer wg.Done()
			ctx, cancel := context.WithTimeout(r.Context(), trashWait)
			defer cancel()
			f, _, err := s.openSide(ctx, at.Job, at.Side, connect)
			if errors.Is(err, vpnconn.ErrNotUp) {
				at.Unchecked = true
				return
			}
			var entries []trash.Entry
			if err == nil {
				entries, err = trash.List(ctx, f, trash.Trash)
			}
			if err != nil && errors.Is(ctx.Err(), context.DeadlineExceeded) {
				err = fmt.Errorf("no answer within %s: %w", trashWait, err)
			}
			if err != nil {
				at.Error, at.Failure = err.Error(), failure.OfError(err)
				return
			}
			at.keptAnswer = answerOf(at.Job, at.Side, trash.Trash, entries, limit)
		}(&out[i])
	}
	wg.Wait()
	if out == nil {
		out = []sideTrash{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"sides": out})
}

// deleteTrash removes one entry for good.
func (s *Server) deleteTrash(w http.ResponseWriter, r *http.Request) {
	store, ok := trashStore(w, r)
	if !ok {
		return
	}
	f, req, ok := s.entryRequest(w, r)
	if !ok {
		return
	}
	if err := trash.Delete(r.Context(), f, store, req.Path, req.RunID); err != nil {
		writeError(w, restoreStatus(err), err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"job": r.PathValue("name"), "side": r.PathValue("side"), "store": store.Name(), "deleted": req.Path,
	})
}

// markOf fingerprints a listing: every entry's place and size, in order.
func markOf(entries []trash.Entry) string {
	lines := make([]string, 0, len(entries))
	for _, e := range entries {
		lines = append(lines, fmt.Sprintf("%s\x00%d", e.Remote, e.Size))
	}
	sort.Strings(lines)
	sum := sha256.Sum256([]byte(strings.Join(lines, "\n")))
	return hex.EncodeToString(sum[:16])
}

// errTrashChanged refuses to empty or prune a trash that holds something
// other than what the confirmation showed.
var errTrashChanged = errors.New("the trash changed since it was shown; look at it again before deleting from it")

// sameTrash returns the side's trash while it is what the mark describes.
// Otherwise it answers 409 itself and reports false.
func sameTrash(w http.ResponseWriter, r *http.Request, f rclonefs.Fs, store trash.Store, mark string) ([]trash.Entry, bool) {
	if mark == "" {
		writeError(w, http.StatusBadRequest, errors.New("the request carries no mark of the trash it was shown"))
		return nil, false
	}
	entries, err := trash.List(r.Context(), f, store)
	if err != nil {
		writeError(w, http.StatusBadGateway, err)
		return nil, false
	}
	if markOf(entries) != mark {
		writeError(w, http.StatusConflict, errTrashChanged)
		return nil, false
	}
	return entries, true
}

// emptyTrash removes everything in one side's trash.
func (s *Server) emptyTrash(w http.ResponseWriter, r *http.Request) {
	store, ok := trashStore(w, r)
	if !ok {
		return
	}
	name, side := r.PathValue("name"), r.PathValue("side")
	var req struct {
		Mark string `json:"mark"`
	}
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	f, code, err := s.sideOf(r.Context(), name, side)
	if err != nil {
		writeError(w, code, err)
		return
	}
	shown, ok := sameTrash(w, r, f, store, req.Mark)
	if !ok {
		return
	}
	emptied, err := trash.Empty(r.Context(), f, store, shown)
	status := http.StatusOK
	body := map[string]any{"job": name, "side": side, "store": store.Name(), "entries": emptied.Entries, "bytes": emptied.Bytes}
	if err != nil {
		// The counts go out with the failure, as a prune's do.
		status = http.StatusBadGateway
		body["error"] = err.Error()
	}
	writeJSON(w, status, body)
}

// keptRequest names one entry by path and run, never by the remote from the
// listing, which the caller could have changed. internal/trash rebuilds the
// location from these two values and checks both.
type keptRequest struct {
	Path  string `json:"path"`
	RunID string `json:"runId"`
}

// restoreTrash puts one trashed file back where it came from. It is a POST,
// since a prefetcher may fire a GET.
func (s *Server) restoreTrash(w http.ResponseWriter, r *http.Request) {
	store, ok := trashStore(w, r)
	if !ok {
		return
	}
	name, side := r.PathValue("name"), r.PathValue("side")
	f, req, ok := s.entryRequest(w, r)
	if !ok {
		return
	}

	if err := trash.Restore(r.Context(), f, store, req.Path, req.RunID); err != nil {
		writeError(w, restoreStatus(err), err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"job": name, "side": side, "store": store.Name(), "restored": req.Path,
	})
}

// restoreVersion puts one kept version back as the live file.
func (s *Server) restoreVersion(w http.ResponseWriter, r *http.Request) {
	name, side := r.PathValue("name"), r.PathValue("side")
	f, req, ok := s.entryRequest(w, r)
	if !ok {
		return
	}

	if err := trash.RestoreVersion(r.Context(), f, req.Path, req.RunID, time.Now()); err != nil {
		writeError(w, restoreStatus(err), err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"job": name, "side": side, "store": trash.Versions.Name(), "restored": req.Path,
	})
}

// pruneTrash removes whole runs older than the age it is given.
func (s *Server) pruneTrash(w http.ResponseWriter, r *http.Request) {
	store, ok := trashStore(w, r)
	if !ok {
		return
	}
	name, side := r.PathValue("name"), r.PathValue("side")
	f, code, err := s.sideOf(r.Context(), name, side)
	if err != nil {
		writeError(w, code, err)
		return
	}

	var body struct {
		OlderThanDays int    `json:"olderThanDays"`
		Mark          string `json:"mark"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	cutoff, err := trash.Cutoff(time.Now(), body.OlderThanDays)
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	if _, ok := sameTrash(w, r, f, store, body.Mark); !ok {
		return
	}

	pruned, err := trash.PruneOlderThan(r.Context(), f, store, cutoff)
	if err != nil {
		// The counts go out with the failure, since what was already pruned
		// cannot be undone.
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"error": err.Error(), "job": name, "side": side, "store": store.Name(),
			"runs": pruned.Runs, "entries": pruned.Entries, "bytes": pruned.Bytes, "unknown": pruned.Unknown,
		})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"job": name, "side": side, "store": store.Name(),
		"runs": pruned.Runs, "entries": pruned.Entries, "bytes": pruned.Bytes, "unknown": pruned.Unknown,
	})
}

// entryRequest reads the entry a write route names and opens its side,
// answering the request itself when either fails.
func (s *Server) entryRequest(w http.ResponseWriter, r *http.Request) (rclonefs.Fs, keptRequest, bool) {
	var req keptRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return nil, req, false
	}
	f, code, err := s.sideOf(r.Context(), r.PathValue("name"), r.PathValue("side"))
	if err != nil {
		writeError(w, code, err)
		return nil, req, false
	}
	return f, req, true
}

// restoreStatus turns a refusal into a status. A name that is already taken is
// a conflict, so the caller can offer somewhere else to put the old file.
func restoreStatus(err error) int {
	var exists *trash.ExistsError
	switch {
	case errors.As(err, &exists):
		return http.StatusConflict
	case errors.Is(err, trash.ErrNotAName):
		return http.StatusBadRequest
	default:
		return http.StatusBadGateway
	}
}

// trashStore reads which trash directory is meant, as a name from a closed set
// rather than a path, so a caller cannot name anything outside the tree. The
// default is the current trash.
func trashStore(w http.ResponseWriter, r *http.Request) (trash.Store, bool) {
	name := r.URL.Query().Get("store")
	if name == "" {
		return trash.Trash, true
	}
	store, ok := trash.StoreNamed(name)
	if !ok || store.Name() == trash.Versions.Name() {
		// Versions are filed differently and pruned by count, not by age.
		writeError(w, http.StatusBadRequest, fmt.Errorf("there is no trash called %q", name))
		return trash.Store{}, false
	}
	return store, true
}

// keptLimit is how many entries a listing sends, defaulting to enough that an
// ordinary trash arrives whole.
func keptLimit(r *http.Request) int {
	const fallback = 500
	raw := r.URL.Query().Get("limit")
	if raw == "" {
		return fallback
	}
	n, err := strconv.Atoi(raw)
	if err != nil || n < 1 {
		return fallback
	}
	return n
}

// sideOf opens one end of one job, by the job's name and the word "left" or
// "right". The path comes from the job's configuration, so a caller cannot
// name a folder of its own. The volume is resolved first, as the runner does,
// so a drive letter given to another disk is not opened. A side of a job that
// goes through the VPN holds the tunnel until ctx ends, unless it is a folder
// on this machine, which needs none.
func (s *Server) sideOf(ctx context.Context, name, side string) (rclonefs.Fs, int, error) {
	return s.openSide(ctx, name, side, true)
}

// openSide is sideOf, and without connect it brings no VPN up: a side that
// needs its job's tunnel while that is down fails with vpnconn.ErrNotUp.
func (s *Server) openSide(ctx context.Context, name, side string, connect bool) (rclonefs.Fs, int, error) {
	j, ok := s.Runner.Config().Find(name)
	if !ok {
		return nil, http.StatusNotFound, fmt.Errorf("no job called %q", name)
	}
	spec, err := sideSpec(j, side)
	if err != nil {
		return nil, http.StatusBadRequest, err
	}
	if spec == "" {
		return nil, http.StatusBadRequest, fmt.Errorf("job %q has no %s side yet", name, side)
	}

	resolved, err := volume.Resolve(spec)
	if err != nil {
		return nil, http.StatusServiceUnavailable, fmt.Errorf("the drive the %s side lives on is not attached: %s", side, volume.Describe(spec))
	}
	switch {
	case vpnconn.Offline(resolved):
	case connect:
		ctx, err = s.throughVPN(ctx, j)
	default:
		ctx, err = s.joinVPN(ctx, j)
	}
	if err != nil {
		return nil, http.StatusBadGateway, err
	}
	// A job that keeps symlinks put them in its trash as symlinks, and they
	// are only listed and restored as such with the same setting.
	ctx, ci := rclonefs.AddConfig(ctx)
	ci.Links = j.Links
	f, err := rclonefs.NewFs(ctx, job.Narrow(resolved))
	if err != nil {
		return nil, http.StatusBadGateway, fmt.Errorf("the %s side could not be opened: %w", side, err)
	}
	return f, http.StatusOK, nil
}

// sideSpec turns "left" or "right" into the side it names. Anything else is
// refused rather than defaulted, so a typo cannot restore onto the wrong side.
func sideSpec(j job.Job, side string) (string, error) {
	switch side {
	case "left":
		return j.Left, nil
	case "right":
		return j.Right, nil
	}
	return "", fmt.Errorf("a job has a left side and a right side, and %q is neither", side)
}
