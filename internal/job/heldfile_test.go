package job

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

// holdBriefly opens path and lets go of it a moment later, which is what a
// virus scanner does to a file it has just seen written.
func holdBriefly(t *testing.T, path string) {
	t.Helper()
	if runtime.GOOS != "windows" {
		t.Skip("only Windows refuses to replace a file another handle has open")
	}
	held, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		time.Sleep(300 * time.Millisecond)
		held.Close()
	}()
}

func TestARestoreWaitsForAReaderOfTheFileToLetGo(t *testing.T) {
	path := writeConfig(t, threeJobs)
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	holdBriefly(t, path)
	restored, err := cfg.Restore([]byte(`{"jobs":[{"name":"Zeta","left":"/a","right":"/b","state":"z.db"}]}`))
	if err != nil {
		t.Fatalf("the restore gave up while the file was held for a moment: %v", err)
	}
	if got := names(restored.Jobs); len(got) != 1 || got[0] != "Zeta" {
		t.Errorf("the restore left the jobs %v, want only Zeta", got)
	}
}

func TestASavedListWaitsForAReaderOfTheFileToLetGo(t *testing.T) {
	path := writeConfig(t, threeJobs)
	list := filepath.Join(filepath.Dir(path), ListsFolder, "junk.txt")
	if err := os.MkdirAll(filepath.Dir(list), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(list, []byte("Thumbs.db\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	holdBriefly(t, list)
	if err := cfg.SaveList("junk", "Thumbs.db\n.DS_Store\n"); err != nil {
		t.Fatalf("saving the list gave up while the file was held for a moment: %v", err)
	}
	if got, _ := os.ReadFile(list); string(got) != "Thumbs.db\n.DS_Store\n" {
		t.Errorf("the list reads %q after the save", got)
	}
}
