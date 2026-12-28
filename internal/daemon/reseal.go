package daemon

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/state"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
)

// The files New keeps beside the configuration.
const (
	anomaliesFile = "anomalies.json"
	volumesFile   = "volumes.json"
)

// Reseal brings everything the engine keeps about its jobs into the form
// package sealed has in use. The database of a job that is running changes its
// form when the run ends.
func (r *Runner) Reseal(ctx context.Context) error {
	cfg := r.config()
	if cfg.Path() == "" {
		return nil
	}
	errs := []error{sealed.Rewrite(cfg.Path())}
	for _, name := range []string{anomaliesFile, volumesFile, pairing.FileName, vpnconn.FileName, autobackup.LockFile, clearBackupsFile, reserveName, waitingName} {
		errs = append(errs, sealed.Rewrite(filepath.Join(filepath.Dir(cfg.Path()), name)))
	}
	r.backups.mu.Lock()
	errs = append(errs, r.lockKeptBackups(""))
	r.backups.mu.Unlock()
	if r.hist != nil {
		errs = append(errs, r.hist.Reseal(ctx))
	}
	for _, path := range databases(cfg) {
		if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
			continue
		}
		errs = append(errs, resealState(ctx, path))
	}
	return errors.Join(errs...)
}

// databases are the state databases of the jobs and of those that were removed,
// which stay in the state folder so the same pair can be set up again.
func databases(cfg *job.Config) []string {
	var out []string
	for _, j := range cfg.Jobs {
		out = append(out, j.State)
	}
	dir := filepath.Join(cfg.Dir(), "state")
	// An install that never ran a job has no such folder.
	entries, _ := os.ReadDir(dir)
	for _, e := range entries {
		path := filepath.Join(dir, e.Name())
		known := samePath(path, cfg.History) || slices.ContainsFunc(out, func(job string) bool { return samePath(job, path) })
		if e.Type().IsRegular() && filepath.Ext(path) == ".db" && !known {
			out = append(out, path)
		}
	}
	return out
}

// resealState brings one state database into the form in use, which opening it
// does.
func resealState(ctx context.Context, path string) error {
	db, err := state.Open(ctx, path)
	if err != nil {
		return err
	}
	return db.Close()
}
