package security

import (
	"bytes"
	"encoding/base64"
	"errors"
	"runtime"
	"runtime/debug"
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
	locked, err := LockBackup(doc, locks, "as it was")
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
