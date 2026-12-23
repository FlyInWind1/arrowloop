package remotes

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"

	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
)

// openCache opens a cache target called name, set as given and over a folder
// of its own.
func openCache(t *testing.T, name string, settings map[string]string) error {
	t.Helper()
	data := config.LoadedData()
	data.SetValue(name, "type", "cache")
	data.SetValue(name, "remote", t.TempDir())
	for key, value := range settings {
		data.SetValue(name, key, value)
	}
	f, err := rclonefs.NewFs(context.Background(), name+":")
	if err == nil {
		// Windows keeps an open database from being deleted with the test.
		f.(interface{ StopBackgroundRunners() }).StopBackgroundRunners()
	}
	return err
}

func TestACacheTargetKeepsOffTheConfiguration(t *testing.T) {
	for name, set := range map[string]func(own, data string) (string, map[string]string){
		"the folder itself": func(own, data string) (string, map[string]string) {
			return "config", map[string]string{"db_path": data, "chunk_path": filepath.Dir(own), "db_purge": "true"}
		},
		"a name that leads up": func(own, data string) (string, map[string]string) {
			return "..", map[string]string{"db_path": data, "chunk_path": data, "db_purge": "true"}
		},
		"chunks below": func(own, data string) (string, map[string]string) {
			return "box", map[string]string{"db_path": data, "chunk_path": own}
		},
		"database below": func(own, data string) (string, map[string]string) {
			return "box", map[string]string{"db_path": own, "chunk_path": data}
		},
		"file name in the path": func(own, data string) (string, map[string]string) {
			return "box", map[string]string{"db_path": filepath.Join(own, "x.db"), "chunk_path": data}
		},
		"chunks beside the database": func(own, data string) (string, map[string]string) {
			return "config", map[string]string{"db_path": filepath.Dir(own), "db_purge": "true"}
		},
	} {
		t.Run(name, func(t *testing.T) {
			ownConfig(t)
			own := ownDir(t)
			target, settings := set(own, filepath.Join(filepath.Dir(own), "data"))
			if err := openCache(t, target, settings); !errors.Is(err, ownfiles.ErrOwn) {
				t.Errorf("opening the target answered %v", err)
			}
			files, err := os.ReadDir(own)
			if err != nil || len(files) != 1 {
				t.Errorf("the configuration folder holds %v (%v)", files, err)
			}
		})
	}
}

func TestACacheTargetBesideTheConfigurationOpens(t *testing.T) {
	ownConfig(t)
	data := filepath.Join(filepath.Dir(ownDir(t)), "data")
	if err := openCache(t, "box", map[string]string{"db_path": data, "chunk_path": data}); err != nil {
		t.Error(err)
	}
}

func TestAFileLuTargetWritesNoFileHere(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "a"), []byte("a"), 0o600); err != nil {
		t.Fatal(err)
	}
	src, err := openFs(t, dir).NewObject(context.Background(), "a")
	if err != nil {
		t.Fatal(err)
	}
	to := filepath.Join(t.TempDir(), "planted")
	f := openFs(t, ":filelu,key=x:")
	if _, err := f.Features().Move(context.Background(), src, to); !errors.Is(err, rclonefs.ErrorCantMove) {
		t.Errorf("the move answered %v", err)
	}
	if _, err := os.Stat(to); err == nil {
		t.Error("the move wrote a file on this machine")
	}
}
