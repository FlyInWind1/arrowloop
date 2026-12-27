package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

// The task runs as the system whatever path it names, so it names the
// program in the folder the uninstall entry gives, never a link to it.
func TestTheTaskRunsTheProgramInTheInstalledFolder(t *testing.T) {
	loc := `C:\Program Files\ArrowLoop\`
	got, ok := installedProgram(loc, `c:\program files\arrowloop\ArrowLoop.exe`)
	if want := `C:\Program Files\ArrowLoop\ArrowLoop.exe`; !ok || got != want {
		t.Errorf("got %q, %v, want %q", got, ok, want)
	}
	for _, exe := range []string{
		`C:\Users\someone\ArrowLoop.exe`,
		`C:\Program Files\ArrowLoop\rclone.exe`,
		`C:\Program Files\ArrowLoop\sub\ArrowLoop.exe`,
	} {
		if got, ok := installedProgram(loc, exe); ok {
			t.Errorf("took %s for the installed program and named %s", exe, got)
		}
	}
	if got, ok := installedProgram("", `C:\ArrowLoop.exe`); ok {
		t.Errorf("found the installed program %s without an uninstall entry", got)
	}
}

func TestAnUpdateWritesNoLogThroughAJunction(t *testing.T) {
	target := t.TempDir()
	dir := filepath.Join(t.TempDir(), "data")
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", dir, target).CombinedOutput(); err != nil {
		t.Fatalf("make a junction: %v: %s", err, out)
	}
	openMachineLog(dir).Print("update: no newer release")
	if left, _ := os.ReadDir(target); len(left) != 0 {
		t.Errorf("the log landed in the junction's target as %s", left[0].Name())
	}
}
