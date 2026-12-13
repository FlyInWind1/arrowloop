package main

import "testing"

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
