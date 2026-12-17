package daemon

import (
	"errors"
	"path/filepath"
	"sync"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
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
	// TargetsLeftOut says why the backup written holds the file alone.
	TargetsLeftOut string `json:"targetsLeftOut,omitempty"`
}

// Backups is what the settings show about the automatic backups.
type Backups struct {
	On     bool   `json:"on"`
	Folder string `json:"folder"`
	// Files is newest first and never nil.
	Files []autobackup.File `json:"files"`
	// Last is nil until this process has made or tried one.
	Last *BackupRun `json:"last"`
	// Locked says a password locks the targets in each backup. The password
	// itself never leaves the engine.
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
	// lock is nil where nothing keeps a password, as for a single run from
	// the command line.
	lock *autobackup.Lock
}

// SetBackupLock gives the runner the password its backups are locked with.
func (r *Runner) SetBackupLock(l *autobackup.Lock) {
	r.backups.mu.Lock()
	r.backups.lock = l
	r.backups.mu.Unlock()
}

// LockBackups sets the password the next backups are locked with, or clears
// it when password is empty.
func (r *Runner) LockBackups(password string) error {
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	if r.backups.lock == nil {
		return errors.New("this engine keeps no backup password")
	}
	return r.backups.lock.Set(password)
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
	doc, leftOut := r.backupDoc(cfg, dir)
	if leftOut != nil {
		r.log("the automatic backup goes without the targets: %v", leftOut)
	}
	f, wrote, err := autobackup.Save(dir, doc, now, cfg.AutoBackup.KeepCount())
	b.last = &run
	if err != nil && !wrote {
		run.Error = err.Error()
		b.retryAt = now.Add(backupRetry)
		r.log("the automatic backup failed and is tried again in an hour: %v", err)
		return err
	}
	if leftOut != nil {
		run.TargetsLeftOut = leftOut.Error()
	}
	b.retryAt = time.Time{}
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

// backupDoc is the configuration, with the targets locked in it when a
// backup password is set and the credentials go along, and the configuration
// alone with the error when the password does not open. A locked setup that has not changed since the
// newest backup comes back as that backup, which Save then finds unchanged.
func (r *Runner) backupDoc(cfg *job.Config, dir string) ([]byte, error) {
	if !cfg.AutoBackup.KeepsCredentials() {
		return cfg.Raw(), nil
	}
	password, err := r.backupPassword()
	if err != nil || password == "" {
		return cfg.Raw(), err
	}
	if files, err := autobackup.List(dir); err == nil && len(files) > 0 {
		newest, err := autobackup.Read(dir, files[0].Name)
		if err == nil && remotes.SameBackup(newest, cfg.Raw(), password) {
			return newest, nil
		}
	}
	return remotes.AddToBackup(cfg.Raw(), password)
}

// BackupPassword opens the stored backup password, which is empty when none
// is set.
func (r *Runner) BackupPassword() (string, error) {
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	return r.backupPassword()
}

func (r *Runner) backupPassword() (string, error) {
	if r.backups.lock == nil {
		return "", nil
	}
	return r.backups.lock.Password()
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
