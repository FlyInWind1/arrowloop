package ownfiles

import (
	"os"
	"path/filepath"
	"testing"
)

// A link stands in for the second file system, since shows compares neither
// paths nor file numbers.
func TestAMarkerTellsTheFolderFromACopyOfIt(t *testing.T) {
	dir := t.TempDir()
	config, copied, link := filepath.Join(dir, "config"), filepath.Join(dir, "copy"), filepath.Join(dir, "link")
	for _, d := range []string{config, copied} {
		if err := os.Mkdir(d, 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(d, "arrowloop.json"), []byte("{}"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Symlink(config, link); err != nil {
		t.Skipf("no links here: %v", err)
	}
	file := filepath.Join(config, "arrowloop.json")
	p := &place{file: file, folder: config, settled: map[string]bool{}}
	for range 2 {
		if !p.shows(file, link) {
			t.Error("the folder was taken for another one")
		}
		if p.shows(file, copied) {
			t.Error("a copy was taken for the folder itself")
		}
	}
	for _, d := range []string{config, copied} {
		if files, err := os.ReadDir(d); err != nil || len(files) != 1 {
			t.Errorf("%s holds %v (%v)", d, files, err)
		}
	}
}
