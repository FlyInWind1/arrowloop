package deskset

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestAWindowSettingWaitsForAReaderOfTheFileToLetGo(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("only Windows refuses to replace a file another handle has open")
	}
	dir := t.TempDir()
	s := Open(filepath.Join(dir, "arrowloop.json"))
	if err := s.SetInTray(true); err != nil {
		t.Fatal(err)
	}
	// What a virus scanner does to a file it has just seen written.
	held, err := os.Open(filepath.Join(dir, "window.json"))
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		time.Sleep(300 * time.Millisecond)
		held.Close()
	}()
	if err := s.SetInTray(false); err != nil {
		t.Fatalf("the setting gave up while the file was held for a moment: %v", err)
	}
	if Open(filepath.Join(dir, "arrowloop.json")).InTray() {
		t.Error("the file still says the window sits in the tray")
	}
}
