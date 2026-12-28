package daemon

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// backupRetry is how long the schedule waits after a failed backup. Trying on
// every tick would log the same full disk once a minute.
const backupRetry = time.Hour

// BackupRun is how the last automatic backup went.
type BackupRun struct {
	At time.Time `json:"at"`
	// File is the backup written, empty when none was.
	File string `json:"file,omitempty"`
	// Unchanged says the file matched the newest backup, so none was needed.
	Unchanged bool   `json:"unchanged,omitempty"`
	Error     string `json:"error,omitempty"`
}

// Backups is what the settings show about the automatic backups.
type Backups struct {
	On     bool   `json:"on"`
	Folder string `json:"folder"`
	// Files is newest first and never nil.
	Files []autobackup.File `json:"files"`
	// Last is nil until this process has made or tried one.
	Last *BackupRun `json:"last"`
	// Locked says the next backup opens only with a password.
	Locked bool `json:"locked"`
}

// backupState is the schedule's memory in this process. Losing it in a
// restart costs one extra look at the newest file.
type backupState struct {
	mu sync.Mutex
	// checked is when a look last found nothing new to back up.
	checked time.Time
	retryAt time.Time
	last    *BackupRun
	// lock is nil until SetBackupLock.
	lock *autobackup.Lock
}

// SetBackupLock gives the runner what its backups are locked with.
func (r *Runner) SetBackupLock(l *autobackup.Lock) {
	r.backups.mu.Lock()
	r.backups.lock = l
	r.backups.mu.Unlock()
}

// lockExport returns a writer that locks an export on its way to w while the
// backups are locked.
func (r *Runner) lockExport(w io.Writer) (io.WriteCloser, error) {
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	if r.backups.lock == nil {
		return autobackup.Unlocked{Writer: w}, nil
	}
	return r.backups.lock.LockExport(w)
}

func (r *Runner) openExport(from io.Reader, password string) (io.Reader, error) {
	r.backups.mu.Lock()
	lock := r.backups.lock
	r.backups.mu.Unlock()
	if lock == nil {
		return security.OpenExport(from, nil, password)
	}
	return lock.OpenExport(from, password)
}

// LockBackups locks the next backups to the password of account as well, and
// those already made that anyone can read.
func (r *Runner) LockBackups(account, password string) error {
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	older, err := r.backups.lock.Set(account, password)
	if err != nil {
		return err
	}
	return r.lockKeptBackups(older)
}

// UnlockBackups leaves the password of account out of the next backups. Those
// locked with it stay as they are.
func (r *Runner) UnlockBackups(account string) error {
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	return r.backups.lock.Remove(account)
}

// lockKeptBackups locks the backups that are not locked as a whole, in the
// folder in use and in every other one that got some in the clear. Those of an
// older version with only their targets locked open with older, and stay as they
// are when it does not fit. The caller holds the state's lock.
func (r *Runner) lockKeptBackups(older string) error {
	lock := r.backups.lock
	if lock == nil || !lock.On() {
		return nil
	}
	cfg := r.config()
	lockIn := func(dir string) error {
		readable := 0
		defer func() {
			if readable > 0 {
				r.log("older backups in %s with readable settings: %d. Their targets are locked with a password you used before, so the new one cannot lock them. Delete the ones you don't need", dir, readable)
			}
		}()
		return autobackup.Rewrite(dir, func(doc []byte) ([]byte, error) {
			if _, ok := security.BackupMark(doc); ok {
				return doc, nil
			}
			config, targets, err := security.TakeBackupTargets(doc, older)
			if err != nil {
				readable++
				return doc, nil
			}
			if targets != nil {
				if doc, err = security.AddBackupTargets(config, targets, ""); err != nil {
					return nil, err
				}
			}
			return lock.Lock(doc)
		})
	}

	folders, err := clearBackups(cfg)
	if err != nil {
		return errors.Join(err, lockIn(cfg.BackupDir()))
	}
	var left []string
	for _, dir := range folders {
		if samePath(dir, cfg.BackupDir()) {
			continue
		}
		// A folder on a drive that is not attached is locked once it is back.
		_, err := os.Stat(dir)
		if err == nil {
			err = lockIn(dir)
		}
		if err == nil {
			continue
		}
		left = append(left, dir)
		if !errors.Is(err, fs.ErrNotExist) {
			r.log("the backups in %s, a folder used before, are not locked yet: %v", dir, err)
		}
	}
	err = lockIn(cfg.BackupDir())
	if err != nil {
		left = append(left, cfg.BackupDir())
	}
	return errors.Join(err, setClearBackups(cfg, left))
}

// clearBackupsFile lists, beside the configuration, the folders that got
// backups anyone can read. A password set later locks those as well.
const clearBackupsFile = "clear-backups.json"

func clearBackups(cfg *job.Config) ([]string, error) {
	path := filepath.Join(cfg.Dir(), clearBackupsFile)
	data, err := sealed.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	var dirs []string
	if err == nil {
		err = json.Unmarshal(data, &dirs)
	}
	if err != nil {
		return nil, fmt.Errorf("read which folders hold open backups from %s: %w", path, err)
	}
	return dirs, nil
}

func setClearBackups(cfg *job.Config, dirs []string) error {
	path := filepath.Join(cfg.Dir(), clearBackupsFile)
	if len(dirs) == 0 {
		return sealed.Remove(path)
	}
	data, err := json.MarshalIndent(dirs, "", "  ")
	if err != nil {
		return err
	}
	return sealed.Replace(path, data, 0o600, nil)
}

func noteClearBackups(cfg *job.Config) error {
	dir := cfg.BackupDir()
	dirs, err := clearBackups(cfg)
	if err != nil || slices.ContainsFunc(dirs, func(d string) bool { return samePath(d, dir) }) {
		return err
	}
	return setClearBackups(cfg, append(dirs, dir))
}

// backUpIfDue makes an automatic backup when the schedule says one is due.
func (r *Runner) backUpIfDue(now time.Time) {
	cfg := r.config()
	if !cfg.AutoBackup.On() || cfg.Path() == "" {
		return
	}
	b := &r.backups
	b.mu.Lock()
	defer b.mu.Unlock()
	if now.Before(b.retryAt) {
		return
	}
	files, err := autobackup.List(cfg.BackupDir())
	// now is on the machine's clock, which the jobs' cron schedules follow
	// too.
	if err == nil && now.Before(autobackup.Next(files, b.checked, now, cfg.AutoBackup.Schedule(), now.Location())) {
		return
	}
	r.backUp(cfg, now)
}

// BackUp makes an automatic backup now, whatever the schedule says, unless
// they are switched off. An import calls it before it replaces everything.
func (r *Runner) BackUp(now time.Time) error {
	cfg := r.config()
	if !cfg.AutoBackup.On() || cfg.Path() == "" {
		return nil
	}
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	return r.backUp(cfg, now)
}

// backUp writes the backup and records how it went. The caller holds the
// state's lock. The error is only for a backup that was not written.
func (r *Runner) backUp(cfg *job.Config, now time.Time) error {
	b := &r.backups
	dir := cfg.BackupDir()
	run := BackupRun{At: now}
	var newest []byte
	if files, err := autobackup.List(dir); err == nil && len(files) > 0 {
		newest, _ = autobackup.Read(dir, files[0].Name)
	}
	doc, err := r.backupFile(cfg, newest)
	var f autobackup.File
	var wrote bool
	if err == nil {
		f, wrote, err = autobackup.Save(dir, doc, now, cfg.AutoBackup.KeepCount())
	}
	b.last = &run
	if err != nil && !wrote {
		run.Error = err.Error()
		b.retryAt = now.Add(backupRetry)
		r.log("the automatic backup failed and is tried again in an hour: %v", err)
		return err
	}
	b.retryAt = time.Time{}
	var kept error
	if b.lock != nil && b.lock.On() {
		kept = r.lockKeptBackups("")
	} else {
		kept = noteClearBackups(cfg)
	}
	if kept != nil {
		r.log("%v", kept)
	}
	switch {
	case err != nil:
		// The new backup is there, so the run counts.
		run.File = f.Name
		r.log("wrote the automatic backup %s, but the older ones stay: %v", f.Name, err)
	case !wrote:
		run.Unchanged = true
		b.checked = now
	default:
		run.File = f.Name
		r.log("wrote the automatic backup %s", filepath.Join(dir, f.Name))
	}
	return nil
}

// BackupFile is the configuration as it may leave the machine: locked, with
// the targets in it where the credentials go along, or without them in clear
// while there is no password.
func (r *Runner) BackupFile() ([]byte, error) {
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	return r.backupFile(r.config(), nil)
}

// backupFile returns newest when that is a locked backup of the same setup,
// which Save then finds unchanged. The caller holds the state's lock.
func (r *Runner) backupFile(cfg *job.Config, newest []byte) ([]byte, error) {
	lock := r.backups.lock
	doc := cfg.Raw()
	if lock == nil || !lock.On() {
		return doc, nil
	}
	if cfg.AutoBackup.KeepsCredentials() {
		var err error
		if doc, err = remotes.AddToBackup(doc, ""); err != nil {
			return nil, err
		}
	}
	if lock.Same(newest, doc) {
		return newest, nil
	}
	return lock.Lock(doc)
}

// Backups lists the automatic backups and how the last one went.
func (r *Runner) Backups() Backups {
	cfg := r.config()
	out := Backups{On: cfg.AutoBackup.On(), Folder: cfg.BackupDir()}
	// A folder that cannot be read is the failure the run itself records.
	out.Files, _ = autobackup.List(out.Folder)
	if out.Files == nil {
		out.Files = []autobackup.File{}
	}
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	if r.backups.last != nil {
		last := *r.backups.last
		out.Last = &last
	}
	out.Locked = r.backups.lock != nil && r.backups.lock.On()
	return out
}
