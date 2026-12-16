package autobackup

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestABackupPasswordWaitsForAReaderOfTheFileToLetGo(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("only Windows refuses to replace a file another handle has open")
	}
	dir := t.TempDir()
	l := OpenLock(dir, lockKey)
	if err := l.Set("open sesame"); err != nil {
		t.Fatal(err)
	}
	// What a virus scanner does to a file it has just seen written.
	held, err := os.Open(filepath.Join(dir, LockFile))
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		time.Sleep(300 * time.Millisecond)
		held.Close()
	}()
	if err := l.Set("swordfish"); err != nil {
		t.Fatalf("changing the password gave up while the file was held for a moment: %v", err)
	}
	if got, err := l.Password(); got != "swordfish" {
		t.Errorf("the password reads %q (%v), want swordfish", got, err)
	}
}
