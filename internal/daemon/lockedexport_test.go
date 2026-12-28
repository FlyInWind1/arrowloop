package daemon_test

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

var vault = daemon.Sender{App: "BombVault", Device: "Tower"}

func handBack(r *daemon.Runner, backup []byte) error {
	return r.Import(context.Background(), bytes.NewReader(backup), int64(len(backup)), vault)
}

// lockedInstall is an engine with the key made of b that ran photos once and
// has a password, and the backup another app fetched from it.
func lockedInstall(t *testing.T, b byte, password string) (*daemon.Runner, []byte) {
	t.Helper()
	r, _, _ := commanded(t, b)
	j, _ := r.Config().Find("photos")
	photo := filepath.Join(j.Left, "a.jpg")
	if err := os.WriteFile(photo, []byte("a"), 0o644); err != nil {
		t.Fatal(err)
	}
	// A run leaves a file alone that was written a moment ago.
	hourAgo := time.Now().Add(-time.Hour)
	if err := os.Chtimes(photo, hourAgo, hourAgo); err != nil {
		t.Fatal(err)
	}
	if _, err := r.Run(context.Background(), "photos"); err != nil {
		t.Fatal(err)
	}
	if err := r.LockBackups("owner", password); err != nil {
		t.Fatal(err)
	}
	return r, exported(t, r)
}

// emptied is another install with the key made of b and no job.
func emptied(t *testing.T, b byte) *daemon.Runner {
	t.Helper()
	r, _, _ := commanded(t, b)
	next, err := r.Config().Replace([]byte(`{"jobs":[]}`))
	if err != nil {
		t.Fatal(err)
	}
	r.Reload(next)
	return r
}

func TestAnExportIsUnreadableOnceThereIsAPassword(t *testing.T) {
	_, backup := lockedInstall(t, 1, "open sesame")
	for _, secret := range []string{"photos", "arrowloop.json", "SQLite format 3", "a.jpg"} {
		if bytes.Contains(backup, []byte(secret)) {
			t.Errorf("the export of an install with a password holds %q in the clear", secret)
		}
	}
	if _, err := security.OpenExport(bytes.NewReader(backup), nil, "open sesame"); err != nil {
		t.Errorf("the password does not open the export: %v", err)
	}
}

func TestAnExportFailsRatherThanGoOutInTheClearOverADamagedLock(t *testing.T) {
	r, _ := lockedInstall(t, 1, "open sesame")
	if err := os.WriteFile(filepath.Join(r.Config().Dir(), "backup-lock.json"), []byte("{"), 0o600); err != nil {
		t.Fatal(err)
	}
	if backup, _, err := r.Export(context.Background(), "the vault"); err == nil {
		backup.Close()
		t.Error("the export went out although nobody knows how to lock it")
	}
	if got := exportStages(t, r.Config().Dir()); len(got) != 0 {
		t.Errorf("the failed export left %v behind", got)
	}
}

func TestTheInstallThatMadeALockedExportTakesItBackWithoutAsking(t *testing.T) {
	r, backup := lockedInstall(t, 1, "open sesame")
	// The key opens the export whatever became of the password.
	if err := r.LockBackups("owner", "open barley"); err != nil {
		t.Fatal(err)
	}
	next, err := r.Config().Replace([]byte(`{"jobs":[]}`))
	if err != nil {
		t.Fatal(err)
	}
	r.Reload(next)
	if err := handBack(r, backup); err != nil {
		t.Fatal(err)
	}
	photos, ok := r.Config().Find("photos")
	if !ok || photos.After != "echo done" || photos.Disabled {
		t.Errorf("photos came back as %+v, want it with its command and not paused", photos)
	}
	if !knows(t, photos.State, "a.jpg") {
		t.Error("the state database did not come back")
	}
	if _, err := r.Waiting(); !errors.Is(err, daemon.ErrNoneWaiting) {
		t.Errorf("a backup waits after it went back: %v", err)
	}
}

func TestALockedExportWaitsOnAnotherInstallForItsPassword(t *testing.T) {
	_, backup := lockedInstall(t, 1, "open sesame")
	r := emptied(t, 2)
	if err := handBack(r, backup); !errors.Is(err, security.ErrBackupLocked) {
		t.Fatalf("the import answers %v, want ErrBackupLocked", err)
	}
	w, err := r.Waiting()
	if err != nil || w.Sender != vault || w.At.IsZero() {
		t.Fatalf("what waits is %+v, %v", w, err)
	}

	for password, want := range map[string]error{"": security.ErrBackupLocked, "open barley": security.ErrBackupPassword} {
		if err := r.ImportWaiting(context.Background(), password); !errors.Is(err, want) {
			t.Errorf("with the password %q: %v, want %v", password, err, want)
		}
	}
	if n := len(r.Config().Jobs); n != 0 {
		t.Fatalf("a wrong password brought %d jobs", n)
	}
	if _, err := os.Stat(filepath.Join(r.Config().Dir(), "before-import.tar")); !os.IsNotExist(err) {
		t.Errorf("a wrong password already set the old setup aside: %v", err)
	}

	if err := r.ImportWaiting(context.Background(), "open sesame"); err != nil {
		t.Fatal(err)
	}
	photos, ok := r.Config().Find("photos")
	if !ok || !knows(t, photos.State, "a.jpg") {
		t.Errorf("after the password the jobs are %v", jobNames(r.Config()))
	}
	// The backup is another install's, so its proof does not hold here.
	if photos.After != "" || !photos.Disabled {
		t.Errorf("photos came back with the command %q, paused %v", photos.After, photos.Disabled)
	}
	if err := r.ImportWaiting(context.Background(), "open sesame"); !errors.Is(err, daemon.ErrNoneWaiting) {
		t.Errorf("the backup still waits after it went back: %v", err)
	}
	if got := exportStages(t, r.Config().Dir()); len(got) != 0 {
		t.Errorf("the import left %v behind", got)
	}
}

func TestAWaitingBackupIsReplacedByTheNextAndGoesWithOneThatOpens(t *testing.T) {
	_, first := lockedInstall(t, 1, "open sesame")
	_, second := lockedInstall(t, 3, "open barley")
	r := emptied(t, 2)
	for _, backup := range [][]byte{first, second} {
		if err := handBack(r, backup); !errors.Is(err, security.ErrBackupLocked) {
			t.Fatal(err)
		}
	}
	if err := r.ImportWaiting(context.Background(), "open sesame"); !errors.Is(err, security.ErrBackupPassword) {
		t.Errorf("the first backup still waits: %v", err)
	}
	if err := handBack(r, exported(t, r)); err != nil {
		t.Fatal(err)
	}
	if _, err := r.Waiting(); !errors.Is(err, daemon.ErrNoneWaiting) {
		t.Errorf("an older backup waits after another went back: %v", err)
	}
}

func TestAWaitingBackupCanBeThrownAway(t *testing.T) {
	_, backup := lockedInstall(t, 1, "open sesame")
	r := emptied(t, 2)
	if err := handBack(r, backup); !errors.Is(err, security.ErrBackupLocked) {
		t.Fatal(err)
	}
	for range 2 {
		if err := r.DropWaiting(); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := r.Waiting(); !errors.Is(err, daemon.ErrNoneWaiting) {
		t.Errorf("it still waits: %v", err)
	}
}

func TestAWaitingBackupLiesSealedInASealedFolderAndFollowsItsForm(t *testing.T) {
	key := bytes.Repeat([]byte{2}, 32)
	t.Cleanup(func() { sealed.Use(nil, false) })
	sealed.Use(key, false)
	_, backup := lockedInstall(t, 1, "open sesame")
	r := emptied(t, 2)
	if err := handBack(r, backup); !errors.Is(err, security.ErrBackupLocked) {
		t.Fatal(err)
	}
	for _, on := range []bool{true, false} {
		sealed.Use(key, on)
		if err := r.Reseal(context.Background()); err != nil {
			t.Fatal(err)
		}
		raw, err := os.ReadFile(filepath.Join(r.Config().Dir(), "waiting-import"))
		if err != nil || bytes.Contains(raw, []byte("Tower")) == on {
			t.Errorf("sealed %v: the file names its sender in the clear: %v, %v", on, !on, err)
		}
		if w, err := r.Waiting(); err != nil || w.Sender != vault {
			t.Errorf("sealed %v: what waits reads as %+v, %v", on, w, err)
		}
	}
}

func TestADamagedLockedExportChangesNothingAndDoesNotWait(t *testing.T) {
	r, backup := lockedInstall(t, 1, "open sesame")
	backup[len(backup)-1] ^= 1
	before := bytes.Clone(r.Config().Raw())
	if err := handBack(r, backup); !errors.Is(err, daemon.ErrBadBackup) {
		t.Fatalf("a damaged backup answers %v, want ErrBadBackup", err)
	}
	if !bytes.Equal(r.Config().Raw(), before) {
		t.Error("a damaged backup changed the configuration")
	}
	if _, err := r.Waiting(); !errors.Is(err, daemon.ErrNoneWaiting) {
		t.Errorf("a damaged backup waits: %v", err)
	}
}

func TestAnExportFromBeforeThePasswordStillGoesBack(t *testing.T) {
	r, _, _ := commanded(t, 1)
	backup := exported(t, r)
	if !strings.HasPrefix(string(backup), "arrowloop.json") {
		t.Fatalf("without a password the export starts with %q", backup[:20])
	}
	if err := r.LockBackups("owner", "open sesame"); err != nil {
		t.Fatal(err)
	}
	if err := handBack(r, backup); err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(r.Config().Jobs, func(j job.Job) bool { return j.Name == "photos" && j.After == "echo done" }) {
		t.Errorf("the jobs are %+v", r.Config().Jobs)
	}
}
