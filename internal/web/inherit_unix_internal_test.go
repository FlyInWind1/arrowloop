//go:build !windows

package web

import (
	"os"
	"path/filepath"
	"testing"
)

func TestALinkInPlaceOfANewFolderKeepsWhatItPointsAtAsItWas(t *testing.T) {
	parent, private := t.TempDir(), t.TempDir()
	if err := os.Chmod(parent, 0o777); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(private, 0o700); err != nil {
		t.Fatal(err)
	}
	made := filepath.Join(parent, "made")
	if err := os.Symlink(private, made); err != nil {
		t.Fatal(err)
	}
	inheritFrom(parent, made)
	info, err := os.Stat(private)
	if err != nil {
		t.Fatal(err)
	}
	if got := info.Mode().Perm(); got != 0o700 {
		t.Errorf("the folder behind the link came out %v, want it left at 0700", got)
	}
}
