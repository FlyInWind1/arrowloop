package job

import (
	"os"
	"runtime"
	"testing"
	"time"
)

func TestARestoreWaitsForAReaderOfTheFileToLetGo(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("only Windows refuses to replace a file another handle has open")
	}
	path := writeConfig(t, threeJobs)
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	// What a virus scanner does to a file it has just seen written.
	held, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		time.Sleep(300 * time.Millisecond)
		held.Close()
	}()
	restored, err := cfg.Restore([]byte(`{"jobs":[{"name":"Zeta","left":"/a","right":"/b","state":"z.db"}]}`))
	if err != nil {
		t.Fatalf("the restore gave up while the file was held for a moment: %v", err)
	}
	if got := names(restored.Jobs); len(got) != 1 || got[0] != "Zeta" {
		t.Errorf("the restore left the jobs %v, want only Zeta", got)
	}
}
