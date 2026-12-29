package lockbox

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
	"github.com/junkerderprovinz/parleyport/kit/sealedkey"
)

const setup = `{"jobs":[],"bwlimit":"1M"}`

type app struct {
	*Box
	path   string
	runner *daemon.Runner
}

// start opens the configuration in dir and serves it, as the app does.
func start(t *testing.T, dir string) app {
	t.Helper()
	path := filepath.Join(dir, "arrowloop.json")
	if _, err := os.Stat(path); os.IsNotExist(err) {
		if err := os.WriteFile(path, []byte(setup), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	b, err := Open(path, keyStore(1), t.Logf)
	if err != nil {
		t.Fatal(err)
	}
	return serve(t, b, path)
}

func serve(t *testing.T, b *Box, path string) app {
	t.Helper()
	t.Cleanup(func() { sealed.Use(nil, false) })
	cfg, err := job.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	hist, err := history.Open(context.Background(), cfg.History)
	if err != nil {
		t.Fatal(err)
	}
	a := app{b, path, daemon.New(cfg, hist, t.Logf)}
	t.Cleanup(func() {
		b.Wait()
		_ = hist.Close()
	})
	b.Serve(a.runner)
	b.Wait()
	return a
}

func (a app) set(t *testing.T, account, password string) {
	t.Helper()
	if err := a.SetPassword(account, password); err != nil {
		t.Fatal(err)
	}
	a.Wait()
}

func (a app) inClear(t *testing.T) bool {
	t.Helper()
	body, err := os.ReadFile(a.path)
	if err != nil {
		t.Fatal(err)
	}
	return bytes.Contains(body, []byte("bwlimit"))
}

func TestAPasswordSealsWhatLiesBesideTheConfiguration(t *testing.T) {
	a := start(t, t.TempDir())
	if !a.inClear(t) || a.State().Recoverable {
		t.Fatalf("a new install has sealed its configuration: %+v", a.State())
	}
	a.set(t, "owner", "open sesame")
	if a.inClear(t) {
		t.Error("with a password the configuration is still readable")
	}
	if err := a.RemovePassword("anna"); err != nil {
		t.Fatal(err)
	}
	a.Wait()
	if a.inClear(t) {
		t.Error("an account without a password took the seal of the other away")
	}
	if err := a.RemovePassword("owner"); err != nil {
		t.Fatal(err)
	}
	a.Wait()
	if !a.inClear(t) {
		t.Error("without any password the configuration stays sealed")
	}
}

func TestTheBackupsFollowThePasswords(t *testing.T) {
	a := start(t, t.TempDir())
	a.set(t, "owner", "open sesame")
	if err := a.runner.BackUp(time.Now()); err != nil {
		t.Fatal(err)
	}
	files, err := autobackup.List(a.runner.Config().BackupDir())
	if err != nil || len(files) != 1 {
		t.Fatalf("%d backups, %v", len(files), err)
	}
	doc, err := autobackup.Read(a.runner.Config().BackupDir(), files[0].Name)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := security.OpenBackup(doc, "open sesame"); err != nil || !bytes.Contains(got, []byte("bwlimit")) {
		t.Errorf("the password opens the backup as %s, %v", got, err)
	}
	if err := a.RemovePassword("owner"); err != nil {
		t.Fatal(err)
	}
	if a.runner.Backups().Locked {
		t.Error("without a password the next backup is locked")
	}
}

// backup is the newest automatic backup of a, made at the time given.
func (a app) backup(t *testing.T, at time.Time) []byte {
	t.Helper()
	if err := a.runner.BackUp(at); err != nil {
		t.Fatal(err)
	}
	dir := a.runner.Config().BackupDir()
	files, err := autobackup.List(dir)
	if err != nil || len(files) == 0 {
		t.Fatalf("%d backups, %v", len(files), err)
	}
	doc, err := autobackup.Read(dir, files[0].Name)
	if err != nil {
		t.Fatal(err)
	}
	return doc
}

func TestAPasswordFromBeforeAMoveOpensNothingAfterANewOne(t *testing.T) {
	for _, c := range []struct{ from, to string }{{AppAccount, "owner"}, {"owner", AppAccount}} {
		a := start(t, t.TempDir())
		a.set(t, c.from, "open sesame")
		a.set(t, c.to, "open barley")
		doc := a.backup(t, time.Now())
		if _, err := security.OpenBackup(doc, "open sesame"); err == nil {
			t.Errorf("from %s to %s the former password opens a new backup", c.from, c.to)
		}
		if _, err := security.OpenBackup(doc, "open barley"); err != nil {
			t.Errorf("from %s to %s the password does not open the backup: %v", c.from, c.to, err)
		}

		dir := t.TempDir()
		body, err := os.ReadFile(filepath.Join(filepath.Dir(a.path), security.KeyFileName))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, security.KeyFileName), body, 0o600); err != nil {
			t.Fatal(err)
		}
		b, err := Open(filepath.Join(dir, "arrowloop.json"), keyStore(2), t.Logf)
		if err != nil {
			t.Fatal(err)
		}
		if err := b.Unlock("open sesame"); !errors.Is(err, sealedkey.ErrWrong) {
			t.Errorf("from %s to %s the former password on a copied folder = %v", c.from, c.to, err)
		}
		if err := b.Unlock("open barley"); err != nil {
			t.Errorf("from %s to %s the password on a copied folder: %v", c.from, c.to, err)
		}
	}
}

func TestTheAppAsksForThePasswordItsFolderBroughtAlong(t *testing.T) {
	a := start(t, t.TempDir())
	a.set(t, "owner", "open sesame")
	if err := a.ChangeAppPassword("", "open barley"); !errors.Is(err, ErrWrongPassword) {
		t.Errorf("changing it without the password = %v", err)
	}
	if err := a.ChangeAppPassword("open sesame", ""); err != nil {
		t.Fatal(err)
	}
	a.Wait()
	if a.State().Recoverable || !a.inClear(t) {
		t.Error("the removed password still opens the key")
	}
	if a.runner.Backups().Locked {
		t.Error("the removed password still locks the backups")
	}
}

// moved is a copy of the folder of an app with a password on a machine that
// does not open its key.
func moved(t *testing.T) (path string, codes []string) {
	t.Helper()
	from := start(t, t.TempDir())
	from.set(t, "owner", "open sesame")
	codes, err := from.NewCodes()
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	path = filepath.Join(dir, "arrowloop.json")
	for _, name := range []string{"arrowloop.json", security.KeyFileName, autobackup.LockFile} {
		body, err := os.ReadFile(filepath.Join(filepath.Dir(from.path), name))
		if err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(dir, name), body, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	sealed.Use(nil, false)
	return path, codes
}

// keyStore is the system key store of one of the machines in a test.
type keyStore byte

func (k keyStore) Get() ([]byte, error) { return bytes.Repeat([]byte{byte(k)}, 32), nil }
func (keyStore) Set([]byte) error       { return nil }
func (keyStore) Delete() error          { return nil }

func TestACopiedFolderOpensWithThePasswordOrACode(t *testing.T) {
	for _, withCode := range []bool{false, true} {
		path, codes := moved(t)
		secret := "open sesame"
		if withCode {
			secret = codes[2]
		}
		b, err := Open(path, keyStore(2), t.Logf)
		if err != nil {
			t.Fatal(err)
		}
		if !b.Locked() || b.Key() != nil {
			t.Fatal("the copy opened by itself")
		}
		if _, err := job.Load(path); !errors.Is(err, sealed.ErrLocked) {
			t.Errorf("the configuration reads as %v while the key is locked", err)
		}
		if err := b.Unlock("open barley"); !errors.Is(err, sealedkey.ErrWrong) {
			t.Errorf("a wrong password = %v", err)
		}
		if err := b.Unlock(secret); err != nil {
			t.Fatalf("with a code %v: %v", withCode, err)
		}
		if a := serve(t, b, path); a.runner.Config().BwLimit != "1M" {
			t.Errorf("the configuration came along as %+v", a.runner.Config())
		}
	}
}

func TestTheAppsOwnPasswordIsAskedForBeforeItChanges(t *testing.T) {
	a := start(t, t.TempDir())
	if err := a.ChangeAppPassword("", "first"); err != nil {
		t.Fatal(err)
	}
	for _, next := range []string{"second", ""} {
		if err := a.ChangeAppPassword("wrong", next); !errors.Is(err, ErrWrongPassword) {
			t.Errorf("changing it to %q with a wrong password = %v", next, err)
		}
	}
	if err := a.ChangeAppPassword("first", "second"); err != nil {
		t.Fatal(err)
	}
	if err := a.ChangeAppPassword("second", ""); err != nil {
		t.Fatal(err)
	}
	if a.State().Recoverable {
		t.Error("the removed password still opens the key")
	}
}

func TestAStartDropsThePasswordsOfAccountsThatAreGone(t *testing.T) {
	a := start(t, t.TempDir())
	// Two accounts side by side, as an install has them that was reset before
	// a new password ended the former one.
	for account, password := range map[string]string{"owner": "open sesame", "k3v9": "open barley"} {
		if err := a.key.SetPassword(account, password); err != nil {
			t.Fatal(err)
		}
		if err := a.runner.LockBackups(account, password); err != nil {
			t.Fatal(err)
		}
	}
	if err := a.DropFormer(func(string) bool { return false }); err != nil {
		t.Fatal(err)
	}
	if got, err := a.accounts(); err != nil || len(got) != 2 {
		t.Errorf("while no account is known, %v are left, %v", got, err)
	}
	if err := a.DropFormer(func(account string) bool { return account == "k3v9" }); err != nil {
		t.Fatal(err)
	}
	if got, err := a.accounts(); err != nil || !slices.Equal(got, []string{"k3v9"}) {
		t.Errorf("%v are left, %v", got, err)
	}
	if _, err := security.OpenBackup(a.backup(t, time.Now()), "open barley"); err != nil {
		t.Errorf("the password in force does not open the backup: %v", err)
	}
}

func TestACodeWorksOnceForEverything(t *testing.T) {
	a := start(t, t.TempDir())
	a.set(t, AppAccount, "open sesame")
	codes, err := a.NewCodes()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := security.OpenBackup(a.backup(t, time.Now()), codes[1]); err != nil {
		t.Errorf("a code opens no backup: %v", err)
	}
	if err := a.UseCode(codes[1]); err != nil || a.CodesLeft() != 4 {
		t.Fatalf("using a code = %v, %d left", err, a.CodesLeft())
	}
	if err := a.UseCode(codes[1]); !errors.Is(err, sealedkey.ErrWrong) {
		t.Errorf("using it again = %v", err)
	}
	if _, err := security.OpenBackup(a.backup(t, time.Now().Add(48*time.Hour)), codes[1]); !errors.Is(err, security.ErrBackupPassword) {
		t.Errorf("a backup made after that opens with it: %v", err)
	}
	if err := a.ChangeAppPassword(codes[2], "open barley"); err != nil {
		t.Fatalf("a code does not stand in for the forgotten password: %v", err)
	}
	if err := a.ChangeAppPassword(codes[2], "open wheat"); !errors.Is(err, ErrWrongPassword) {
		t.Errorf("the used code changes the password again: %v", err)
	}
	if err := a.DropCodes(); err != nil || a.CodesLeft() != 0 {
		t.Errorf("dropping the codes = %v, %d left", err, a.CodesLeft())
	}
	if _, err := security.OpenBackup(a.backup(t, time.Now().Add(96*time.Hour)), codes[3]); !errors.Is(err, security.ErrBackupPassword) {
		t.Errorf("a dropped code opens the next backup: %v", err)
	}
}

func TestTheCodeThatOpenedTheAppStillSetsANewPassword(t *testing.T) {
	path, codes := moved(t)
	b, err := Open(path, keyStore(2), t.Logf)
	if err != nil {
		t.Fatal(err)
	}
	if err := b.Unlock(codes[0]); err != nil {
		t.Fatal(err)
	}
	a := serve(t, b, path)
	if _, err := security.OpenBackup(a.backup(t, time.Now()), codes[0]); !errors.Is(err, security.ErrBackupPassword) {
		t.Errorf("the used code opens the next backup: %v", err)
	}
	if err := a.ChangeAppPassword(codes[0], "open barley"); err != nil {
		t.Fatalf("setting a password with it = %v", err)
	}
	if err := a.ChangeAppPassword(codes[0], "open wheat"); !errors.Is(err, ErrWrongPassword) {
		t.Errorf("setting a second one = %v", err)
	}
	a.Wait()
}
