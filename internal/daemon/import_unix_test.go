//go:build !windows

package daemon

import (
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

func TestARestoredDatabaseIsForItsOwnerAlone(t *testing.T) {
	mask := syscall.Umask(0)
	t.Cleanup(func() { syscall.Umask(mask) })
	src, dest := filepath.Join(t.TempDir(), "photos.db"), filepath.Join(t.TempDir(), "photos.db")
	if err := os.WriteFile(src, []byte("records"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := copyInto(src, dest); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(dest)
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Errorf("the restored database has mode %o", info.Mode().Perm())
	}
}
