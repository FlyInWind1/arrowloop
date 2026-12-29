package security

import (
	"bytes"
	"encoding/base64"
	"errors"
	"io"
	"runtime"
	"runtime/debug"
	"strings"
	"testing"
)

func TestALockedBackupOpensWithEveryPasswordItWasLockedFor(t *testing.T) {
	var locks []BackupLock
	for _, password := range []string{"open sesame", "mine"} {
		l, err := NewBackupLock(password)
		if err != nil {
			t.Fatal(err)
		}
		if !l.Fits(password) || l.Fits("another") {
			t.Errorf("the lock of %q does not know its password", password)
		}
		locks = append(locks, l)
	}
	doc := []byte(sampleConfig)
	locked, err := LockBackup(doc, locks, CodeLock{}, "as it was")
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(locked, []byte("jobs")) {
		t.Errorf("the file shows its content: %s", locked)
	}
	if mark, ok := BackupMark(locked); !ok || mark != "as it was" {
		t.Errorf("the mark reads %q, %v", mark, ok)
	}
	for _, password := range []string{"open sesame", "mine"} {
		if got, err := OpenBackup(locked, password); err != nil || !bytes.Equal(got, doc) {
			t.Errorf("%q opens it as %q, %v", password, got, err)
		}
	}
	if _, err := OpenBackup(locked, ""); !errors.Is(err, ErrBackupLocked) {
		t.Errorf("without a password = %v", err)
	}
	if _, err := OpenBackup(locked, "another"); !errors.Is(err, ErrBackupPassword) {
		t.Errorf("with another password = %v", err)
	}
}

func TestABackupInClearNeedsNoPassword(t *testing.T) {
	if got, err := OpenBackup([]byte(sampleConfig), ""); err != nil || string(got) != sampleConfig {
		t.Errorf("it opens as %q, %v", got, err)
	}
	if _, ok := BackupMark([]byte(sampleConfig)); ok {
		t.Error("a backup in clear reads as a locked one")
	}
}

// A small container has little to spare, and every sign-in derives a key.
func TestDerivingAKeyGivesItsMemoryBack(t *testing.T) {
	held := func() uint64 {
		var m runtime.MemStats
		runtime.ReadMemStats(&m)
		return (m.HeapSys - m.HeapReleased) >> 20
	}
	debug.FreeOSMemory()
	before := held()
	lock, err := NewBackupLock("a password")
	if err != nil {
		t.Fatal(err)
	}
	if !lock.Fits("a password") {
		t.Fatal("the lock does not fit its own password")
	}
	box, err := seal([]byte("key"), "a password")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := open(base64.StdEncoding.EncodeToString(box), "a password", "damaged"); err != nil {
		t.Fatal(err)
	}
	if after := held(); after > before+32 {
		t.Errorf("%d MB held after the keys were made, %d MB before", after, before)
	}
}

func TestALockedBackupOpensWithARecoveryCode(t *testing.T) {
	password, err := NewBackupLock("open sesame")
	if err != nil {
		t.Fatal(err)
	}
	codes := []string{"abcde-fghjk-mnpqr-stuvw", "bcdef-ghjkm-npqrs-tuvwx"}
	lock, err := NewCodeLock(codes)
	if err != nil {
		t.Fatal(err)
	}
	doc := []byte(sampleConfig)
	locked, err := LockBackup(doc, []BackupLock{password}, lock, "")
	if err != nil {
		t.Fatal(err)
	}
	for _, secret := range []string{codes[0], strings.ToUpper(codes[1]), "open sesame"} {
		if got, err := OpenBackup(locked, secret); err != nil || !bytes.Equal(got, doc) {
			t.Errorf("%q opens it as %q, %v", secret, got, err)
		}
	}
	if _, err := OpenBackup(locked, "cdefg-hjkmn-pqrst-uvwxy"); !errors.Is(err, ErrBackupPassword) {
		t.Errorf("with a code of another set = %v", err)
	}

	used, err := lock.Without(codes[0])
	if err != nil {
		t.Fatal(err)
	}
	locked, err = LockBackup(doc, []BackupLock{password}, used, "")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := OpenBackup(locked, codes[0]); !errors.Is(err, ErrBackupPassword) {
		t.Errorf("with a code used before it was made = %v", err)
	}
	if _, err := OpenBackup(locked, codes[1]); err != nil {
		t.Errorf("with a code left over = %v", err)
	}
}

func TestALockedExportOpensWithARecoveryCode(t *testing.T) {
	password, err := NewBackupLock("open sesame")
	if err != nil {
		t.Fatal(err)
	}
	const code = "abcde-fghjk-mnpqr-stuvw"
	lock, err := NewCodeLock([]string{code})
	if err != nil {
		t.Fatal(err)
	}
	var file bytes.Buffer
	w, err := LockExport(&file, []BackupLock{password}, lock, bytes.Repeat([]byte{7}, 32))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write([]byte("the history")); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	r, err := OpenExport(&file, nil, code)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := io.ReadAll(r); err != nil || string(got) != "the history" {
		t.Errorf("it reads as %q, %v", got, err)
	}
}
