package autobackup

import (
	"bytes"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/security"
)

var lockKey = bytes.Repeat([]byte{7}, 32)

var doc = []byte(`{"jobs":[]}`)

func set(t *testing.T, l *Lock, account, password string) (older string) {
	t.Helper()
	older, err := l.Set(account, password)
	if err != nil {
		t.Fatal(err)
	}
	return older
}

// opens reports which of passwords open a backup l locks next.
func opens(t *testing.T, l *Lock, passwords ...string) []string {
	t.Helper()
	file, err := l.Lock(doc)
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, password := range passwords {
		got, err := security.OpenBackup(file, password)
		if err == nil && bytes.Equal(got, doc) {
			out = append(out, password)
		} else if !errors.Is(err, security.ErrBackupPassword) {
			t.Errorf("%q opens it as %q, %v", password, got, err)
		}
	}
	return out
}

func TestBackupsAreLockedToThePasswordsInForce(t *testing.T) {
	dir := t.TempDir()
	l := OpenLock(dir, lockKey)
	if l.On() {
		t.Error("a new install locks its backups")
	}
	if got, err := l.Lock(doc); err != nil || !bytes.Equal(got, doc) {
		t.Errorf("without a password a backup is %q, %v", got, err)
	}
	set(t, l, "owner", "first")
	set(t, l, "owner", "second")
	set(t, l, "anna", "mine")
	l = OpenLock(dir, lockKey)
	if got := opens(t, l, "first", "second", "mine"); !l.On() || len(got) != 2 || got[0] != "second" || got[1] != "mine" {
		t.Errorf("a backup opens with %q", got)
	}
	for _, account := range []string{"owner", "anna", "anna"} {
		if err := l.Remove(account); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, LockFile)); l.On() || !os.IsNotExist(err) {
		t.Errorf("without any password: on %v, file %v", l.On(), err)
	}
}

func TestALockedBackupIsRecognisedWhileNothingChanged(t *testing.T) {
	l := OpenLock(t.TempDir(), lockKey)
	set(t, l, "owner", "first")
	file, err := l.Lock(doc)
	if err != nil {
		t.Fatal(err)
	}
	if !l.Same(file, doc) {
		t.Error("the same setup reads as another")
	}
	if l.Same(file, []byte(`{"jobs":[],"bwlimit":"1M"}`)) || l.Same(doc, doc) {
		t.Error("another setup or a backup in clear reads as the same")
	}
	set(t, l, "owner", "first")
	if !l.Same(file, doc) {
		t.Error("signing in with the same password makes another backup")
	}
	set(t, l, "owner", "second")
	if l.Same(file, doc) {
		t.Error("a backup of the last password reads as one of this")
	}
}

func TestTheBackupPasswordOfAnOlderVersionStaysUntilThereIsAnother(t *testing.T) {
	dir := t.TempDir()
	sealed, err := security.Seal(lockKey, "open sesame")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := json.Marshal(map[string]string{"password": sealed})
	if err := os.WriteFile(filepath.Join(dir, LockFile), body, 0o600); err != nil {
		t.Fatal(err)
	}
	if other := OpenLock(dir, bytes.Repeat([]byte{8}, 32)); !other.On() {
		t.Error("a password that does not open reads as none")
	} else if _, err := other.Lock(doc); err == nil {
		t.Error("a password that does not open leaves the backup in clear")
	}

	l := OpenLock(dir, lockKey)
	if got := opens(t, l, "open sesame"); !l.On() || len(got) != 1 {
		t.Errorf("on %v, a backup opens with %q", l.On(), got)
	}
	if older := set(t, l, "owner", "mine"); older != "open sesame" {
		t.Errorf("the older password comes back as %q", older)
	}
	if got := opens(t, l, "open sesame", "mine"); len(got) != 1 || got[0] != "mine" {
		t.Errorf("a backup opens with %q", got)
	}
	if older := set(t, l, "owner", "another"); older != "" {
		t.Errorf("the older password comes back again as %q", older)
	}
}

func TestTheRecoveryCodesOpenTheBackupsUntilTheyAreUsed(t *testing.T) {
	codes := []string{"abcde-fghjk-mnpqr-stuvw", "bcdef-ghjkm-npqrs-tuvwx"}
	dir := t.TempDir()
	l := OpenLock(dir, lockKey)
	set(t, l, "owner", "first")
	if err := l.SetCodes(codes); err != nil {
		t.Fatal(err)
	}
	set(t, l, "owner", "second")
	l = OpenLock(dir, lockKey)
	if got := opens(t, l, codes...); len(got) != 2 {
		t.Errorf("a backup opens with %q", got)
	}
	file, err := l.Lock(doc)
	if err != nil {
		t.Fatal(err)
	}
	if err := l.DropCode(codes[0]); err != nil {
		t.Fatal(err)
	}
	if got := opens(t, l, codes...); len(got) != 1 || got[0] != codes[1] {
		t.Errorf("after using one a backup opens with %q", got)
	}
	if l.Same(file, doc) {
		t.Error("a backup the used code opens reads as one of now")
	}
	if err := l.SetCodes(nil); err != nil {
		t.Fatal(err)
	}
	if got := opens(t, l, codes...); len(got) != 0 {
		t.Errorf("without codes a backup opens with %q", got)
	}
}
