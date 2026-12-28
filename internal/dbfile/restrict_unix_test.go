//go:build !windows

package dbfile

import (
	"io/fs"
	"os"
	"path/filepath"
	"syscall"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/container"
)

// at puts the test on a computer or in a container, under the umask the image
// sets.
func at(t *testing.T, inContainer bool) {
	t.Helper()
	was, mask := container.Root, syscall.Umask(0)
	t.Cleanup(func() {
		container.Root = was
		syscall.Umask(mask)
	})
	container.Root = t.TempDir()
	if inContainer {
		if err := os.WriteFile(filepath.Join(container.Root, ".dockerenv"), nil, 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

func modeOf(t *testing.T, path string) fs.FileMode {
	t.Helper()
	info, err := os.Stat(path)
	if err != nil {
		t.Fatal(err)
	}
	return info.Mode().Perm()
}

func TestNobodyElseWritesADatabase(t *testing.T) {
	for name, c := range map[string]struct {
		inContainer  bool
		folder, file fs.FileMode
	}{
		"on a computer":  {false, 0o700, 0o600},
		"in a container": {true, 0o755, 0o644},
	} {
		t.Run(name, func(t *testing.T) {
			at(t, c.inContainer)
			path := filepath.Join(t.TempDir(), "state", "photos.db")
			if err := EnsureDir(path); err != nil {
				t.Fatal(err)
			}
			for _, file := range []string{path, path + "-wal"} {
				if err := os.WriteFile(file, nil, 0o666); err != nil {
					t.Fatal(err)
				}
			}
			Restrict(path)
			if got := modeOf(t, filepath.Dir(path)); got != c.folder {
				t.Errorf("the folder has mode %o, want %o", got, c.folder)
			}
			for _, file := range []string{path, path + "-wal"} {
				if got := modeOf(t, file); got != c.file {
					t.Errorf("%s has mode %o, want %o", filepath.Base(file), got, c.file)
				}
			}
		})
	}
}
