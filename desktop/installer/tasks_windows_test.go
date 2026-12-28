package main

import (
	"fmt"
	"os"
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// tasks runs a script about the scheduled tasks whose names start with prefix
// and returns the names of those there are afterwards.
func tasks(t *testing.T, prefix, script string) []string {
	t.Helper()
	script += fmt.Sprintf(`
	Get-ScheduledTask -TaskName '%s*' -ErrorAction SilentlyContinue | ForEach-Object TaskName
	exit 0`, prefix)
	out, err := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-Command", script).CombinedOutput() //nolint:gosec // G204: the test's own script
	if err != nil {
		t.Fatalf("Get-ScheduledTask: %v\n%s", err, out)
	}
	names := strings.FieldsFunc(string(out), func(r rune) bool { return r == '\r' || r == '\n' })
	slices.Sort(names)
	return names
}

func TestNoHelperTaskOutlivesItsProgram(t *testing.T) {
	if os.Getenv("ARROWLOOP_TASK_TESTS") == "" {
		t.Skip("set ARROWLOOP_TASK_TESTS on an elevated Windows that may change its scheduled tasks")
	}
	prefix := fmt.Sprintf("ArrowLoop test %d", os.Getpid())
	was := helperTasks
	helperTasks = prefix + " Shadow Copies "
	t.Cleanup(func() {
		helperTasks = was
		tasks(t, prefix, fmt.Sprintf(`Get-ScheduledTask -TaskName '%s*' -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false`, prefix))
	})
	const here, before = `D:\Apps & Co\ArrowLoop\ArrowLoop.exe`, `D:\Old\ArrowLoop.exe`
	add := ""
	for task, exe := range map[string]string{
		helperTasks + "S-1-5-21-1": here,
		helperTasks + "S-1-5-21-2": before,
		prefix + " Update":         before,
	} {
		add += fmt.Sprintf("Register-ScheduledTask -TaskName '%s' -Action (New-ScheduledTaskAction -Execute '%s') | Out-Null\n", task, exe)
	}
	if got := tasks(t, prefix, add); len(got) != 3 {
		t.Fatalf("set up the tasks %q, want three", got)
	}

	if err := endHelperTasks(strings.ToUpper(here)); err != nil {
		t.Fatal(err)
	}
	if got, want := tasks(t, prefix, ""), []string{helperTasks + "S-1-5-21-1", prefix + " Update"}; !slices.Equal(got, want) {
		t.Errorf("an install to another folder left %q, want %q", got, want)
	}
	for range 2 {
		if err := endHelperTasks(""); err != nil {
			t.Fatal(err)
		}
	}
	if got, want := tasks(t, prefix, ""), []string{prefix + " Update"}; !slices.Equal(got, want) {
		t.Errorf("an uninstall left %q, want %q", got, want)
	}
}
