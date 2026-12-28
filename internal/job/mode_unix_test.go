//go:build unix

package job_test

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/container"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// Channel tokens are in the file, and on a computer other people have accounts
// too. In a container the owner edits it through a share of the settings
// folder, as another user.
func TestASavedConfigurationIsForItsOwnerAlone(t *testing.T) {
	was := container.Root
	t.Cleanup(func() { container.Root = was })
	for marker, want := range map[string]os.FileMode{"": 0o600, ".dockerenv": 0o644} {
		container.Root = t.TempDir()
		if marker != "" {
			if err := os.WriteFile(filepath.Join(container.Root, marker), nil, 0o600); err != nil {
				t.Fatal(err)
			}
		}
		path := filepath.Join(t.TempDir(), "arrowloop.json")
		if err := os.WriteFile(path, []byte(`{"jobs":[]}`), 0o644); err != nil {
			t.Fatal(err)
		}
		cfg, err := job.Load(path)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := cfg.SaveSettings(map[string]any{"parallelJobs": 2.0}); err != nil {
			t.Fatal(err)
		}
		if info, err := os.Stat(path); err != nil || info.Mode().Perm() != want {
			t.Errorf("with the marker %q the file has mode %v (%v), want %v", marker, info.Mode(), err, want)
		}
	}
}
