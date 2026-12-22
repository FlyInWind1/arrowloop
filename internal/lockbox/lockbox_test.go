package lockbox

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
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
	a.set(t, "anna", "mine")
	if a.inClear(t) {
		t.Error("with a password the configuration is still readable")
	}
	if err := a.RemovePassword("owner"); err != nil {
		t.Fatal(err)
	}
	a.Wait()
	if a.inClear(t) {
		t.Error("the password of one account took the seal of the other away")
	}
	if err := a.RemovePassword("anna"); err != nil {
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
	for _, name := range []string{"arrowloop.json", security.KeyFileName} {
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
