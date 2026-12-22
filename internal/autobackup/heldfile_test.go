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
	set(t, l, "owner", "open sesame")
	// What a virus scanner does to a file it has just seen written.
	held, err := os.Open(filepath.Join(dir, LockFile))
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		time.Sleep(300 * time.Millisecond)
		held.Close()
	}()
	if _, err := l.Set("owner", "swordfish"); err != nil {
		t.Fatalf("changing the password gave up while the file was held for a moment: %v", err)
	}
	if got := opens(t, l, "open sesame", "swordfish"); len(got) != 1 || got[0] != "swordfish" {
		t.Errorf("a backup opens with %q, want swordfish", got)
	}
}
