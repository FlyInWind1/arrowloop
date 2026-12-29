package web

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	jobpkg "github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/joblock"
	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
)

// forgetJobState deletes a job's own state database, for a job being deleted
// for good; removing a job leaves it so the same pair can be set up again.
// The path comes from the job's configuration, never from the caller, so this
// has to be called while the job still exists.
func (s *Server) forgetJobState(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	job, ok := s.Runner.Config().Find(name)
	if !ok {
		writeError(w, http.StatusNotFound, fmt.Errorf("no job named %q", name))
		return
	}
	if job.State == "" {
		writeError(w, http.StatusBadRequest, fmt.Errorf("job %q has no state database", name))
		return
	}

	if jobpkg.SamePlace(job.State, s.Runner.Config().History) || !maybeDatabase(job.State) {
		s.logf("%s stays: job %q named it as its record, and it is none", job.State, job.Name)
		writeJSON(w, http.StatusOK, map[string]any{"removed": 0})
		return
	}

	// Two jobs can keep their record in one file, under the same name or
	// another spelling of it, and deleting it would cost the other job too.
	for _, other := range s.Runner.Config().Jobs {
		if other.Name == name || other.State == "" || jobpkg.Apart(other.State, job.State) {
			continue
		}
		if other.State == job.State || jobpkg.SamePlace(other.State, job.State) {
			writeError(w, http.StatusConflict, fmt.Errorf("job %q keeps its record in the same file, so it stays", other.Name))
		} else {
			writeError(w, http.StatusConflict, fmt.Errorf("the record of job %q cannot be checked, and it may be this same file, so it stays", other.Name))
		}
		return
	}

	// A run writes to the database until it ends, here or in another process.
	release, held, err := joblock.Take(filepath.Dir(job.State), job.Key())
	switch {
	case held:
		writeJSON(w, http.StatusConflict, map[string]any{
			"error":  daemon.ErrAlreadyRunning.Error(),
			"code":   jobRunning,
			"values": map[string]string{"job": job.Name},
		})
		return
	case err != nil:
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	defer release()

	// A check still reading the record would keep Windows from removing it.
	s.Runner.StopCheck()
	// A leftover -wal could be opened against the next database created under
	// the same name.
	removed := 0
	for _, p := range []string{job.State, job.State + "-wal", job.State + "-shm"} {
		err := os.Remove(p)
		switch {
		case err == nil:
			removed++
		case errors.Is(err, fs.ErrNotExist):
			// Already gone is the state the caller asked for.
		default:
			writeError(w, http.StatusInternalServerError, fmt.Errorf("remove %s: %w", p, err))
			return
		}
	}
	s.Runner.ForgetChecks(r.Context(), job.Key())
	writeJSON(w, http.StatusOK, map[string]any{"removed": removed})
}

// jobRunning is the code for a change that has to wait for the job's run.
const jobRunning = "job-running"

// maybeDatabase reports whether the file at path can be one of ArrowLoop's
// databases: it is named or begins as one, or does not exist yet. The
// configuration can name any file as one, and an encrypted database has no
// beginning to tell it by.
func maybeDatabase(path string) bool {
	if ownfiles.IsConfiguration(path) {
		return false
	}
	if strings.EqualFold(filepath.Ext(path), ".db") {
		return true
	}
	f, err := os.Open(path)
	if err != nil {
		return errors.Is(err, fs.ErrNotExist)
	}
	defer f.Close()
	head := make([]byte, 16)
	_, _ = io.ReadFull(f, head)
	return string(head) == "SQLite format 3\x00"
}

// takenHistory is the path a settings update gives the history when that is a
// file of another kind, which the next start could not open, and "" otherwise.
func takenHistory(update map[string]any, current *jobpkg.Config) string {
	for _, k := range keysLike(update, "history") {
		file, _ := update[k].(string)
		if file == "" {
			continue
		}
		if !filepath.IsAbs(file) {
			file = filepath.Join(current.Dir(), file)
		}
		if file == current.History {
			continue
		}
		if !maybeDatabase(file) || slices.ContainsFunc(current.Jobs, func(j jobpkg.Job) bool { return jobpkg.SamePlace(j.State, file) }) {
			return file
		}
	}
	return ""
}
