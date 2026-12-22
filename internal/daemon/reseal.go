package daemon

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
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
// package sealed has in use. The database of a job that is running keeps its
// form until something opens it again.
func (r *Runner) Reseal(ctx context.Context) error {
	cfg := r.config()
	if cfg.Path() == "" {
		return nil
	}
	errs := []error{sealed.Rewrite(cfg.Path())}
	for _, name := range []string{anomaliesFile, volumesFile, pairing.FileName, vpnconn.FileName, autobackup.LockFile, reserveName} {
		errs = append(errs, sealed.Rewrite(filepath.Join(filepath.Dir(cfg.Path()), name)))
	}
	r.backups.mu.Lock()
	errs = append(errs, r.lockKeptBackups(""))
	r.backups.mu.Unlock()
	if r.hist != nil {
		errs = append(errs, r.hist.Reseal(ctx))
	}
	for _, j := range cfg.Jobs {
		if _, err := os.Stat(j.State); errors.Is(err, fs.ErrNotExist) {
			continue
		}
		db, err := state.Open(ctx, j.State)
		if err == nil {
			err = db.Close()
		}
		errs = append(errs, err)
	}
	return errors.Join(errs...)
}
