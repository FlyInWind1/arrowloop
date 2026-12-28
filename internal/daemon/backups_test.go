package daemon

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"
	_ "time/tzdata"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// configured is a runner over a configuration file holding body, without a
// run log.
func configured(t *testing.T, body string) (*Runner, *heard) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg, err := job.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	h := &heard{}
	return New(cfg, nil, h.log), h
}

// edit changes the configuration the way a save in the interface does.
func edit(t *testing.T, r *Runner, settings map[string]any) {
	t.Helper()
	next, err := r.Config().SaveSettings(settings)
	if err != nil {
		t.Fatal(err)
	}
	r.Reload(next)
}

func backups(t *testing.T, r *Runner) []autobackup.File {
	t.Helper()
	files, err := autobackup.List(r.Config().BackupDir())
	if err != nil {
		t.Fatal(err)
	}
	return files
}

func TestTheFirstLookMakesABackupOfTheFile(t *testing.T) {
	r, _ := configured(t, `{"jobs":[],"bwlimit":"2M"}`)
	now := time.Now()
	r.backUpIfDue(now)

	files := backups(t, r)
	if len(files) != 1 {
		t.Fatalf("%d backups after the first look", len(files))
	}
	got, err := autobackup.Read(r.Config().BackupDir(), files[0].Name)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(got, r.Config().Raw()) {
		t.Errorf("the backup holds %s, not the file", got)
	}
	state := r.Backups()
	if state.Last == nil || state.Last.File != files[0].Name || state.Last.Error != "" {
		t.Errorf("the last run reads %+v", state.Last)
	}
}

// in is a moment in Vienna, whose clocks change for summer.
func in(t *testing.T, month time.Month, day, hour, minute int) time.Time {
	t.Helper()
	loc, err := time.LoadLocation("Europe/Vienna")
	if err != nil {
		t.Fatal(err)
	}
	return time.Date(2026, month, day, hour, minute, 0, 0, loc)
}

var edits atomic.Int64

// changedAt edits the file and then looks whether a backup is due at now,
// and reports whether that look wrote one.
func changedAt(t *testing.T, r *Runner, now time.Time) bool {
	t.Helper()
	newest := func() string {
		if files := backups(t, r); len(files) > 0 {
			return files[0].Name
		}
		return ""
	}
	before := newest()
	edit(t, r, map[string]any{"bwlimit": fmt.Sprintf("%dk", edits.Add(1))})
	r.backUpIfDue(now)
	return newest() != before
}

func TestTheNextBackupWaitsForItsTimeOfDay(t *testing.T) {
	r, _ := configured(t, `{"jobs":[]}`)
	r.backUpIfDue(in(t, 11, 7, 10, 0))
	if n := len(backups(t, r)); n != 1 {
		t.Fatalf("%d backups after the first look; the first one is due at once", n)
	}
	if changedAt(t, r, in(t, 11, 7, 23, 0)) {
		t.Error("a second backup the same day")
	}
	if changedAt(t, r, in(t, 11, 8, 2, 59)) {
		t.Error("a backup the next day before 03:00")
	}
	if !changedAt(t, r, in(t, 11, 8, 3, 0)) {
		t.Error("no backup the next day at 03:00")
	}
}

func TestBackupsFollowTheirSettings(t *testing.T) {
	r, _ := configured(t, `{"jobs":[],"autoBackup":{"everyDays":3,"at":"22:30","keep":2,"folder":"elsewhere"}}`)
	r.backUpIfDue(in(t, 11, 1, 22, 30))
	var made []int
	for day := 2; day <= 10; day++ {
		if changedAt(t, r, in(t, 11, day, 22, 29)) {
			t.Errorf("a backup on the %dth before 22:30", day)
		}
		if changedAt(t, r, in(t, 11, day, 22, 30)) {
			made = append(made, day)
		}
	}
	if !slices.Equal(made, []int{4, 7, 10}) {
		t.Errorf("backups on the %v, want the 4th, 7th and 10th", made)
	}
	if n := len(backups(t, r)); n != 2 {
		t.Errorf("%d backups kept, want 2", n)
	}
	if want := filepath.Join(r.Config().Dir(), "elsewhere"); r.Backups().Folder != want {
		t.Errorf("the folder reads %s, want %s", r.Backups().Folder, want)
	}
}

// An engine that was off or asleep at the time makes the backup when it is
// back, once, and the one after it at the time again.
func TestAMissedBackupIsCaughtUpOnce(t *testing.T) {
	r, _ := configured(t, `{"jobs":[]}`)
	r.backUpIfDue(in(t, 11, 7, 3, 0))

	if !changedAt(t, r, in(t, 11, 12, 9, 40)) {
		t.Fatal("no backup when the engine was back after five days")
	}
	for _, later := range []time.Time{in(t, 11, 12, 9, 41), in(t, 11, 12, 13, 0), in(t, 11, 13, 2, 59)} {
		if changedAt(t, r, later) {
			t.Errorf("caught up again at %v", later)
		}
	}
	if !changedAt(t, r, in(t, 11, 13, 3, 0)) {
		t.Error("no backup at 03:00 the day after the catch-up")
	}
}

// The night the clocks go forward is an hour short, and the backup keeps to
// the clock rather than to 24 hours.
func TestTheBackupKeepsItsTimeWhenTheClocksChange(t *testing.T) {
	r, _ := configured(t, `{"jobs":[]}`)
	r.backUpIfDue(in(t, 3, 28, 3, 0))
	if !changedAt(t, r, in(t, 3, 29, 3, 0)) {
		t.Error("no backup at 03:00 on the day the clocks go forward")
	}
	if !changedAt(t, r, in(t, 10, 24, 3, 0)) {
		t.Fatal("no backup in October")
	}
	if !changedAt(t, r, in(t, 10, 25, 3, 0)) {
		t.Error("no backup at 03:00 on the day the clocks go back")
	}
	if changedAt(t, r, in(t, 10, 25, 4, 0)) {
		t.Error("a second backup on the day the clocks go back")
	}
}

// A look that finds the file as the newest backup has it writes nothing and
// counts as that day's backup.
func TestAnUnchangedFileWaitsForTheNextTime(t *testing.T) {
	r, _ := configured(t, `{"jobs":[]}`)
	r.backUpIfDue(in(t, 11, 7, 3, 0))
	r.backUpIfDue(in(t, 11, 8, 3, 0))
	if n := len(backups(t, r)); n != 1 {
		t.Fatalf("%d backups of a file that did not change", n)
	}
	if last := r.Backups().Last; last == nil || !last.Unchanged {
		t.Errorf("the last run reads %+v, want unchanged", last)
	}
	if changedAt(t, r, in(t, 11, 8, 18, 0)) {
		t.Error("a backup the same day as the look that found nothing new")
	}
	if !changedAt(t, r, in(t, 11, 9, 3, 0)) {
		t.Error("no backup the morning after")
	}
}

func TestNoBackupIsMadeWhileTheyAreOff(t *testing.T) {
	r, _ := configured(t, `{"jobs":[],"autoBackup":{"off":true}}`)
	r.backUpIfDue(time.Now())
	if err := r.BackUp(time.Now()); err != nil {
		t.Fatal(err)
	}
	if n := len(backups(t, r)); n != 0 {
		t.Errorf("%d backups while they are off", n)
	}
	if r.Backups().On {
		t.Error("the state says they are on")
	}
}

// An import replaces everything, so the setup it replaces is kept first, even
// when the day's backup was already made.
func TestBackUpDoesNotWaitForTheSchedule(t *testing.T) {
	r, _ := configured(t, `{"jobs":[]}`)
	now := time.Now()
	r.backUpIfDue(now)
	edit(t, r, map[string]any{"bwlimit": "1M"})

	if err := r.BackUp(now.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	files := backups(t, r)
	if len(files) != 2 {
		t.Fatalf("%d backups, want the one before the import as well", len(files))
	}
	got, _ := autobackup.Read(r.Config().BackupDir(), files[0].Name)
	if !bytes.Equal(got, r.Config().Raw()) {
		t.Errorf("the newest backup is not the setup the import replaces: %s", got)
	}
}

// A phone's engine has no clock ticking between wake-ups.
func TestAWakeUpMakesTheBackup(t *testing.T) {
	r, _ := configured(t, `{"jobs":[]}`)
	r.RunDue(context.Background())
	if n := len(backups(t, r)); n != 1 {
		t.Errorf("%d backups after a wake-up", n)
	}
}

func TestAFailedBackupIsToldAndTriedAgainLater(t *testing.T) {
	r, h := configured(t, `{"jobs":[]}`)
	blocker := filepath.Join(r.Config().Dir(), "not-a-folder")
	if err := os.WriteFile(blocker, []byte("x"), 0o600); err != nil {
		t.Fatal(err)
	}
	edit(t, r, map[string]any{"autoBackup": map[string]any{"folder": filepath.Join(blocker, "backups")}})

	now := time.Now()
	r.backUpIfDue(now)
	last := r.Backups().Last
	if last == nil || last.Error == "" {
		t.Fatalf("the failure is not in the state: %+v", last)
	}
	if !h.said("automatic backup") {
		t.Errorf("the failure was not logged: %v", h.lines)
	}

	// Mended, but the retry waits its hour rather than hammering the disk.
	edit(t, r, map[string]any{"autoBackup": map[string]any{"folder": "backups"}})
	r.backUpIfDue(now.Add(time.Minute))
	if n := len(backups(t, r)); n != 0 {
		t.Errorf("tried again after a minute: %d backups", n)
	}
	r.backUpIfDue(now.Add(61 * time.Minute))
	if n := len(backups(t, r)); n != 1 {
		t.Errorf("%d backups an hour later, want 1", n)
	}
}

func TestAnAutomaticBackupWithoutAPasswordLeavesTheTargetsOut(t *testing.T) {
	withNAS(t)
	r, _ := configured(t, `{"jobs":[]}`)
	r.SetBackupLock(autobackup.OpenLock(r.Config().Dir(), backupKey))
	r.backUpIfDue(time.Now())

	got := newest(t, r)
	if bytes.Contains(got, []byte("nas.lan")) || bytes.Contains(got, []byte(`"targets"`)) {
		t.Errorf("a backup without a password carries the targets:\n%s", got)
	}
	if last := r.Backups().Last; last == nil || last.Error != "" {
		t.Errorf("the run reads %+v", last)
	}
}

// withNAS saves a target for the length of the test.
func withNAS(t *testing.T) {
	t.Helper()
	if err := remotes.PutSections(map[string]map[string]string{"nas": {"type": "sftp", "host": "nas.lan", "pass": "OBSCURED"}}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = remotes.Delete("nas") })
}

var backupKey = bytes.Repeat([]byte{7}, 32)

// locked gives r an account whose password its backups are locked with.
func locked(t *testing.T, r *Runner, password string) {
	t.Helper()
	r.SetBackupLock(autobackup.OpenLock(r.Config().Dir(), backupKey))
	if err := r.LockBackups("owner", password); err != nil {
		t.Fatal(err)
	}
}

// opened is the configuration and the targets in a locked backup.
func opened(t *testing.T, doc []byte, password string) ([]byte, map[string]map[string]string) {
	t.Helper()
	if _, err := security.OpenBackup(doc, ""); !errors.Is(err, security.ErrBackupLocked) {
		t.Fatalf("without a password the backup opens with %v", err)
	}
	doc, err := security.OpenBackup(doc, password)
	if err != nil {
		t.Fatalf("%q does not open the backup: %v", password, err)
	}
	config, targets, err := remotes.TakeFromBackup(doc, "")
	if err != nil {
		t.Fatal(err)
	}
	return config, targets
}

func newest(t *testing.T, r *Runner) []byte {
	t.Helper()
	files := backups(t, r)
	if len(files) == 0 {
		t.Fatal("no backup")
	}
	got, err := autobackup.Read(r.Config().BackupDir(), files[0].Name)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestALockedBackupOpensOnlyWithItsPassword(t *testing.T) {
	withNAS(t)
	r, _ := configured(t, `{"jobs":[],"bwlimit":"1M"}`)
	locked(t, r, "open sesame")
	r.backUpIfDue(time.Now())

	got := newest(t, r)
	if bytes.Contains(got, []byte("nas.lan")) || bytes.Contains(got, []byte("bwlimit")) {
		t.Errorf("a locked backup shows what it holds:\n%s", got)
	}
	config, targets := opened(t, got, "open sesame")
	if targets["nas"]["host"] != "nas.lan" || !bytes.Contains(config, []byte("bwlimit")) {
		t.Errorf("with the password the backup holds %s and %v", config, targets)
	}
	if !r.Backups().Locked {
		t.Error("the state says the backups have no password")
	}
}

func TestABackupWithoutCredentialsLeavesTheTargetsOutDespiteThePassword(t *testing.T) {
	withNAS(t)
	r, _ := configured(t, `{"jobs":[],"autoBackup":{"credentials":false}}`)
	locked(t, r, "open sesame")
	r.backUpIfDue(time.Now())

	if _, targets := opened(t, newest(t, r), "open sesame"); targets != nil {
		t.Errorf("a backup without credentials carries the targets: %v", targets)
	}
}

func TestAnUnchangedSetupMakesNoSecondLockedBackup(t *testing.T) {
	withNAS(t)
	r, _ := configured(t, `{"jobs":[]}`)
	locked(t, r, "open sesame")
	r.backUpIfDue(in(t, 11, 7, 3, 0))
	r.backUpIfDue(in(t, 11, 8, 3, 0))
	if n := len(backups(t, r)); n != 1 {
		t.Fatalf("%d locked backups of a setup that did not change", n)
	}
	if last := r.Backups().Last; last == nil || !last.Unchanged {
		t.Errorf("the last run reads %+v, want unchanged", last)
	}
}

func TestAChangedPasswordLocksTheNextBackupWithIt(t *testing.T) {
	withNAS(t)
	r, _ := configured(t, `{"jobs":[]}`)
	locked(t, r, "open sesame")
	r.backUpIfDue(in(t, 11, 7, 3, 0))
	if err := r.LockBackups("owner", "another"); err != nil {
		t.Fatal(err)
	}
	opened(t, newest(t, r), "open sesame")
	r.backUpIfDue(in(t, 11, 8, 3, 0))
	opened(t, newest(t, r), "another")

	if err := r.UnlockBackups("owner"); err != nil {
		t.Fatal(err)
	}
	r.backUpIfDue(in(t, 11, 9, 3, 0))
	if got := newest(t, r); !bytes.Equal(got, r.Config().Raw()) || r.Backups().Locked {
		t.Errorf("without a password the newest backup is %s, locked %v", got, r.Backups().Locked)
	}
}

func TestAPasswordLocksTheBackupsAlreadyThere(t *testing.T) {
	withNAS(t)
	r, _ := configured(t, `{"jobs":[]}`)
	older, err := remotes.AddToBackup(r.Config().Raw(), "older")
	if err != nil {
		t.Fatal(err)
	}
	other, err := remotes.AddToBackup(r.Config().Raw(), "unknown")
	if err != nil {
		t.Fatal(err)
	}
	dir := r.Config().BackupDir()
	for day, doc := range [][]byte{r.Config().Raw(), older, other} {
		if _, _, err := autobackup.Save(dir, doc, in(t, 11, 7+day, 3, 0), 10); err != nil {
			t.Fatal(err)
		}
	}
	sealed, err := security.Seal(backupKey, "older")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(r.Config().Dir(), autobackup.LockFile), []byte(`{"password":"`+sealed+`"}`), 0o600); err != nil {
		t.Fatal(err)
	}

	var log []string
	r.log = func(format string, args ...any) { log = append(log, fmt.Sprintf(format, args...)) }
	locked(t, r, "open sesame")
	files := backups(t, r)
	if len(files) != 3 {
		t.Fatalf("%d backups are left of three", len(files))
	}
	read := func(i int) []byte {
		doc, err := autobackup.Read(dir, files[i].Name)
		if err != nil {
			t.Fatal(err)
		}
		return doc
	}
	opened(t, read(2), "open sesame")
	if _, targets := opened(t, read(1), "open sesame"); targets["nas"]["host"] != "nas.lan" {
		t.Errorf("the backup with the older password lost its targets: %v", targets)
	}
	if !bytes.Equal(read(0), other) {
		t.Error("a backup whose password nobody knows was changed")
	}
	if !slices.ContainsFunc(log, func(l string) bool {
		return strings.HasPrefix(l, "older backups in "+dir+" with readable settings: 1.")
	}) {
		t.Errorf("the log says nothing about the backup that stays readable: %q", log)
	}
}

// What the backups are locked with is unreadable under another key, and must
// not let a backup out in clear.
func TestABackupThatCannotBeLockedIsNotWritten(t *testing.T) {
	r, h := configured(t, `{"jobs":[]}`)
	if err := os.WriteFile(filepath.Join(r.Config().Dir(), autobackup.LockFile), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	r.SetBackupLock(autobackup.OpenLock(r.Config().Dir(), backupKey))
	r.backUpIfDue(time.Now())

	if n := len(backups(t, r)); n != 0 {
		t.Errorf("%d backups were written", n)
	}
	if last := r.Backups().Last; last == nil || !strings.Contains(last.Error, "damaged") || !h.said("damaged") {
		t.Errorf("the run reads %+v, the log %v", last, h.lines)
	}
	if doc, err := r.BackupFile(); err == nil {
		t.Errorf("the export hands out %s", doc)
	}
}

// moveBackups makes dir the folder of the automatic backups.
func moveBackups(t *testing.T, r *Runner, dir string) {
	t.Helper()
	next, err := r.Config().Replace(fmt.Appendf(nil, `{"jobs":[],"autoBackup":{"folder":%q}}`, dir))
	if err != nil {
		t.Fatal(err)
	}
	r.Reload(next)
}

func firstIn(t *testing.T, dir string) []byte {
	t.Helper()
	files, err := autobackup.List(dir)
	if err != nil || len(files) == 0 {
		t.Fatalf("%s holds %v, %v", dir, files, err)
	}
	doc, err := autobackup.Read(dir, files[0].Name)
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func TestAPasswordLocksTheBackupsInAFolderUsedBefore(t *testing.T) {
	r, _ := configured(t, `{"jobs":[]}`)
	r.SetBackupLock(autobackup.OpenLock(r.Config().Dir(), backupKey))
	before := r.Config().BackupDir()
	r.backUpIfDue(in(t, 11, 7, 3, 0))
	moveBackups(t, r, filepath.Join(t.TempDir(), "elsewhere"))
	r.backUpIfDue(in(t, 11, 8, 3, 0))

	locked(t, r, "open sesame")
	opened(t, firstIn(t, before), "open sesame")
	opened(t, newest(t, r), "open sesame")
}

func TestABackupFolderThatWasAwayIsLockedOnceItIsBack(t *testing.T) {
	r, _ := configured(t, `{"jobs":[]}`)
	r.SetBackupLock(autobackup.OpenLock(r.Config().Dir(), backupKey))
	drive := filepath.Join(t.TempDir(), "drive")
	moveBackups(t, r, drive)
	r.backUpIfDue(in(t, 11, 7, 3, 0))
	moveBackups(t, r, filepath.Join(t.TempDir(), "elsewhere"))
	if err := os.Rename(drive, drive+"-unplugged"); err != nil {
		t.Fatal(err)
	}
	locked(t, r, "open sesame")
	if err := os.Rename(drive+"-unplugged", drive); err != nil {
		t.Fatal(err)
	}
	r.backUpIfDue(in(t, 11, 8, 3, 0))
	opened(t, firstIn(t, drive), "open sesame")
}
