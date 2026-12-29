package daemon

import (
	"archive/tar"
	"context"
	"crypto/hmac"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/dbfile"
	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// ErrBadBackup and ErrBusy are why Import turns a backup away.
var (
	ErrBadBackup = errors.New("this is not a whole backup of an ArrowLoop configuration")
	ErrBusy      = errors.New("a job is running, so the backup cannot go back now")
)

// reserveName is where Import keeps what it replaced, beside the
// configuration, in the form Export writes.
const reserveName = "before-import.tar"

// Sender is the app that hands a backup back, and the device it runs on.
type Sender struct {
	App    string `json:"app"`
	Device string `json:"device"`
}

func (s Sender) String() string {
	if s.Device == "" {
		return s.App
	}
	return s.App + " on " + s.Device
}

// Import puts back a backup Export made, once all n bytes of it are read to
// the end and its configuration holds: until then it changes nothing. What it
// replaces stays as before-import.tar, and no job runs meanwhile. Commands come
// back only from a backup this install made, since whoever keeps backups for it
// could write any into one. A backup locked with a password this install cannot
// do without is security.ErrBackupLocked and waits for ImportWaiting.
func (r *Runner) Import(ctx context.Context, backup io.Reader, n int64, from Sender) error {
	stage, err := liveStages.make(r.config().Dir())
	if err != nil {
		return fmt.Errorf("stage the import: %w", err)
	}
	defer liveStages.remove(stage)

	path := filepath.Join(stage, "backup.tar")
	if err := receive(backup, n, path); err != nil {
		return err
	}
	f, err := sealed.Open(path)
	if err != nil {
		return err
	}
	err = r.putBack(ctx, f, "", from, stage)
	f.Close()
	switch {
	case errors.Is(err, security.ErrBackupLocked):
		if kept := r.keepWaiting(path, from); kept != nil {
			return kept
		}
	case err == nil:
		// A backup from before this one has nothing left to bring.
		r.forgetWaiting()
	}
	return err
}

// putBack replaces the configuration and the state databases with those of
// backup, which it unpacks in stage.
func (r *Runner) putBack(ctx context.Context, backup io.Reader, password string, from Sender, stage string) error {
	cfg := r.config()
	plain, err := r.openExport(backup, password)
	if errors.Is(err, security.ErrBackupLocked) || errors.Is(err, security.ErrBackupPassword) {
		return err
	}
	if err != nil {
		return fmt.Errorf("%w: %w", ErrBadBackup, err)
	}
	files, own, err := r.unpack(plain, stage)
	if err != nil {
		return err
	}
	name := configName(cfg)
	staged, ok := files[name]
	if !ok {
		return fmt.Errorf("%w: it holds no %s", ErrBadBackup, name)
	}
	doc, err := sealed.ReadFile(staged)
	if err != nil {
		return err
	}
	checked, err := job.Load(staged)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrBadBackup, err)
	}

	keys := jobKeys(cfg, checked)
	if !r.claimAll(keys) {
		return ErrBusy
	}
	defer r.releaseAll(keys)

	if err := r.keepReserve(ctx, cfg); err != nil {
		return err
	}
	_ = r.BackUp(time.Now())
	replace := cfg.Replace
	if own {
		replace = cfg.Reinstate
	}
	next, err := replace(doc)
	if err != nil {
		return fmt.Errorf("%w: %w", ErrBadBackup, err)
	}
	putBack := func() {
		if back, err := next.Reinstate(cfg.Raw()); err == nil {
			r.Reload(back)
		}
	}
	here := cfg
	if own {
		// What this install wrote comes back as it was.
		here = checked
	}
	lost := lostCommands(here, checked, next)
	if len(lost) > 0 {
		paused, err := pause(next, lost)
		if err != nil {
			putBack()
			return err
		}
		next = paused
	}
	// Only the file in its place says where its relative paths lead.
	if err := checkDatabases(cfg, next); err != nil {
		putBack()
		return fmt.Errorf("%w: %w", ErrBadBackup, err)
	}
	moved, err := placeDatabases(ctx, next, files)
	if err != nil {
		moved.undo()
		putBack()
		return err
	}
	moved.done()
	r.ForgetChecks(ctx, jobKeys(cfg, next)...)
	r.Reload(next)
	r.log("put back the backup from %s: %d jobs", from, len(next.Jobs))
	for _, j := range lost {
		r.log("job %q is paused: the backup was not made by this install, so the job came back without its commands", j.Name)
	}
	return nil
}

// lostCommands are the jobs of next that run other commands than the backup
// had for them, or none where they ran some here.
func lostCommands(here, backup, next *job.Config) []job.Job {
	lacks := func(was, j job.Job) bool {
		return was.Before != "" && was.Before != j.Before || was.After != "" && was.After != j.After
	}
	var lost []job.Job
	for i, j := range next.Jobs {
		was, _ := here.Find(j.ID)
		if lacks(backup.Jobs[i], j) || lacks(was, j) {
			lost = append(lost, j)
		}
	}
	return lost
}

func pause(cfg *job.Config, jobs []job.Job) (*job.Config, error) {
	entries, err := cfg.JobsAsMaps()
	if err != nil {
		return nil, err
	}
	for _, e := range entries {
		if slices.ContainsFunc(jobs, func(j job.Job) bool { return e["id"] == j.ID }) {
			e["disabled"] = true
		}
	}
	return cfg.SaveJobs(entries)
}

// checkDatabases refuses a configuration that names a file as its database
// which is neither in ArrowLoop's folder nor in use as that already. The import
// writes to those files, and whoever sent it may not own them.
func checkDatabases(cfg, next *job.Config) error {
	if !isDatabaseIn(cfg.Dir(), next.History) && !samePath(next.History, cfg.History) {
		return fmt.Errorf("its history is %s, which is no database in ArrowLoop's folder", next.History)
	}
	for _, j := range next.Jobs {
		if slices.ContainsFunc(cfg.Jobs, func(here job.Job) bool { return samePath(here.State, j.State) }) {
			continue
		}
		if !isDatabaseIn(cfg.Dir(), j.State) || isHistory(j.State, next) || isHistory(j.State, cfg) {
			return fmt.Errorf("job %q keeps its record in %s, which is no database of its own in ArrowLoop's folder", j.Name, j.State)
		}
	}
	return nil
}

func isDatabaseIn(dir, path string) bool {
	rel, err := filepath.Rel(dir, path)
	return err == nil && filepath.IsLocal(rel) && strings.EqualFold(filepath.Ext(rel), ".db")
}

// isHistory ignores case on every system, since a disk may too.
func isHistory(path string, cfg *job.Config) bool {
	return strings.EqualFold(filepath.Clean(path), filepath.Clean(cfg.History))
}

func samePath(a, b string) bool {
	return ownfiles.FoldCase(filepath.Clean(a)) == ownfiles.FoldCase(filepath.Clean(b))
}

func configName(cfg *job.Config) string {
	if cfg.Path() != "" {
		return filepath.Base(cfg.Path())
	}
	return "arrowloop.json"
}

// receive reads the backup to its end into a file at path.
func receive(backup io.Reader, n int64, path string) error {
	out, err := sealed.Create(path, 0o600)
	if err != nil {
		return fmt.Errorf("stage the import: %w", err)
	}
	// One byte past n, so that the read reaches the end, which is where a
	// damaged stream says so.
	got, err := io.Copy(out, io.LimitReader(backup, n+1))
	err = errors.Join(err, out.Close())
	if err == nil && got != n {
		err = fmt.Errorf("%w: it said %d bytes and brought %d", ErrBadBackup, n, got)
	}
	return err
}

// unpack unpacks the tar of a backup in stage. It returns where each file of it
// was put, by its name in the tar, and whether this install made it.
func (r *Runner) unpack(backup io.Reader, stage string) (files map[string]string, own bool, err error) {
	proof := r.proof()
	files = map[string]string{}
	tr := tar.NewReader(backup)
	for {
		h, err := tr.Next()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, false, fmt.Errorf("%w: %w", ErrBadBackup, err)
		}
		// Export writes slashes, but Windows reads a backslash as a separator
		// too, so the name is checked as the system will read it.
		name := filepath.FromSlash(h.Name)
		if !filepath.IsLocal(name) {
			return nil, false, fmt.Errorf("%w: it holds %q, which leaves its folder", ErrBadBackup, h.Name)
		}
		if h.Typeflag != tar.TypeReg {
			continue
		}
		// It counts at the very end only, since it covers nothing behind it.
		own = false
		if h.Name == proofName {
			sum, err := io.ReadAll(tr)
			if err != nil {
				return nil, false, fmt.Errorf("%w: %w", ErrBadBackup, err)
			}
			own = proof != nil && hmac.Equal(sum, []byte(hex.EncodeToString(proof.Sum(nil))))
			continue
		}
		// Under the name it had, so that the configuration finds its state
		// paths inside the stage when it is checked.
		dest := filepath.Join(stage, "files", name)
		if err := os.MkdirAll(filepath.Dir(dest), 0o700); err != nil {
			return nil, false, err
		}
		out, err := sealed.Create(dest, 0o600)
		if err != nil {
			return nil, false, err
		}
		var from io.Reader = tr
		if proof != nil {
			prove(proof, h.Name, h.Size)
			from = io.TeeReader(tr, proof)
		}
		_, err = io.Copy(out, from)
		if cerr := out.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			return nil, false, fmt.Errorf("%w: %w", ErrBadBackup, err)
		}
		files[h.Name] = dest
	}
	return files, own, nil
}

// jobKeys are the jobs of both configurations, which the import holds.
func jobKeys(configs ...*job.Config) []string {
	seen := map[string]bool{}
	var out []string
	for _, c := range configs {
		for _, j := range c.Jobs {
			if !seen[j.Key()] {
				seen[j.Key()] = true
				out = append(out, j.Key())
			}
		}
	}
	return out
}

func (r *Runner) claimAll(keys []string) bool {
	for i, key := range keys {
		if !r.claim(key, func(error) {}) {
			r.releaseAll(keys[:i])
			return false
		}
	}
	// A check still reading a record would be in the way of replacing it.
	r.StopCheck()
	return true
}

func (r *Runner) releaseAll(keys []string) {
	for _, key := range keys {
		r.release(key)
	}
}

// keepReserve writes what the configuration and the state databases hold now
// beside the configuration.
func (r *Runner) keepReserve(ctx context.Context, cfg *job.Config) error {
	stage, err := liveStages.make(cfg.Dir())
	if err != nil {
		return fmt.Errorf("keep what the import replaces: %w", err)
	}
	defer liveStages.remove(stage)
	tmp := filepath.Join(stage, reserveName)
	f, err := sealed.Create(tmp, 0o600)
	if err != nil {
		return fmt.Errorf("keep what the import replaces: %w", err)
	}
	err = r.pack(ctx, cfg, stage, f)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = fsretry.Rename(tmp, filepath.Join(cfg.Dir(), reserveName))
	}
	if err != nil {
		return fmt.Errorf("keep what the import replaces: %w", err)
	}
	return nil
}

// moves are the databases placeDatabases set aside, to be put back or
// dropped.
type moves []string

func (m moves) undo() {
	for i := len(m) - 1; i >= 0; i-- {
		os.Remove(m[i])
		os.Rename(m[i]+".before-import", m[i])
	}
}

func (m moves) done() {
	for _, p := range m {
		os.Remove(p + ".before-import")
	}
}

// placeDatabases puts the state database of every job of next in place from
// files, and sets aside the one that was there with its write-ahead log, which
// SQLite would otherwise replay into the new one. A job without a database in
// the backup starts without one, as it did when the backup was made.
func placeDatabases(ctx context.Context, next *job.Config, files map[string]string) (moves, error) {
	var moved moves
	for _, j := range next.Jobs {
		for _, p := range []string{j.State, j.State + "-wal", j.State + "-shm"} {
			if _, err := os.Stat(p); err != nil {
				continue
			}
			if err := os.Rename(p, p+".before-import"); err != nil {
				return moved, fmt.Errorf("set aside %s: %w", p, err)
			}
			moved = append(moved, p)
		}
		src, ok := files[entryName(next.Dir(), j.State)]
		if !ok {
			continue
		}
		if err := dbfile.EnsureDir(j.State); err != nil {
			return moved, err
		}
		if err := copyInto(src, j.State); err != nil {
			return moved, err
		}
		if !slices.Contains(moved, j.State) {
			moved = append(moved, j.State)
		}
		if !sealed.On() {
			continue
		}
		// The backup has it in the clear.
		if err := resealState(ctx, j.State); err != nil {
			return moved, fmt.Errorf("put back %s: %w", j.State, err)
		}
	}
	return moved, nil
}

// copyInto writes src over dest through a file beside dest, so that dest is
// either whole or not there.
func copyInto(src, dest string) error {
	in, err := sealed.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := dest + ".importing"
	out, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = fsretry.Rename(tmp, dest)
	}
	if err != nil {
		os.Remove(tmp)
		return fmt.Errorf("put back %s: %w", dest, err)
	}
	return nil
}
