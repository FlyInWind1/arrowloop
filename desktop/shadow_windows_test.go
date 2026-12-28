package main

import (
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/sys/windows"
)

func TestATaskEndsItselfWhereItsProgramCanBeSwapped(t *testing.T) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		t.Fatal(err)
	}
	loose := filepath.Join(t.TempDir(), "ArrowLoop.exe")
	if err := os.WriteFile(loose, nil, 0o755); err != nil {
		t.Fatal(err)
	}
	for exe, stays := range map[string]bool{filepath.Join(system, "cmd.exe"): true, loose: false} {
		removed := false
		err := endUnsafeTask(exe, func() error { removed = true; return nil })
		if removed == stays || (err == nil) != stays {
			t.Errorf("the task running %s was removed: %v, with %v", exe, removed, err)
		}
	}
}
