package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// rules describes the rules named name the way Get-NetFirewallRule sees them,
// one line each. Finding none fails the script, which the exit at its end
// turns into an empty list.
func rules(t *testing.T, name string) []string {
	t.Helper()
	script := fmt.Sprintf(`Get-NetFirewallRule -DisplayName '%s' -ErrorAction SilentlyContinue | ForEach-Object {
		$p = $_ | Get-NetFirewallPortFilter; $a = $_ | Get-NetFirewallAddressFilter; $f = $_ | Get-NetFirewallApplicationFilter
		'{0}|{1}|{2}|{3}|{4}|{5}|{6}|{7}' -f $_.Direction, $_.Action, $_.Profile, $_.Enabled, $p.Protocol, ($p.LocalPort -join ','), ($a.RemoteAddress -join ','), $f.Program }
	exit 0`, name)
	out, err := exec.Command("powershell", "-NoProfile", "-NonInteractive", "-Command", script).CombinedOutput() //nolint:gosec // G204: the test's own script
	if err != nil {
		t.Fatalf("Get-NetFirewallRule: %v\n%s", err, out)
	}
	var lines []string
	for l := range strings.Lines(string(out)) {
		if l = strings.TrimSpace(l); l != "" {
			lines = append(lines, strings.ToLower(l))
		}
	}
	slices.Sort(lines)
	return lines
}

// program copies the test binary to name in a folder of its own, since netsh
// wants a program that exists, and gives the rules of the test a name of
// their own.
func program(t *testing.T, name string) string {
	t.Helper()
	if os.Getenv("ARROWLOOP_FIREWALL_TESTS") == "" {
		t.Skip("set ARROWLOOP_FIREWALL_TESTS on an elevated Windows that may change its firewall")
	}
	ruleName = fmt.Sprintf("ArrowLoop test %d", os.Getpid())
	// netsh wants a real program under its long path, and the runners' TEMP
	// is an 8.3 one.
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(self) //nolint:gosec // G304: the test binary itself
	if err != nil {
		t.Fatal(err)
	}
	exe := filepath.Join(dir, name)
	if err := os.WriteFile(exe, body, 0o600); err != nil { //nolint:gosec // G703: a file in the test's own temp folder
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = closeFirewall() })
	return exe
}

func TestTheRuleLetsTheAppTakeItsGroupsCallsAndGoesAway(t *testing.T) {
	exe := program(t, executable)

	for range 2 {
		if err := openFirewall(exe); err != nil {
			t.Fatal(err)
		}
	}
	got := rules(t, ruleName)
	want := []string{
		strings.ToLower(fmt.Sprintf("Inbound|Allow|Private|True|TCP|8423|LocalSubnet|%s", exe)),
		strings.ToLower(fmt.Sprintf("Inbound|Allow|Private|True|UDP|8752,8753|LocalSubnet|%s", exe)),
	}
	if !slices.Equal(got, want) {
		t.Fatalf("after two installs the rules are %q, want %q", got, want)
	}

	if err := closeFirewall(); err != nil {
		t.Fatal(err)
	}
	if got := rules(t, ruleName); len(got) != 0 {
		t.Fatalf("after the uninstall the rules are %q", got)
	}
	if err := closeFirewall(); err != nil {
		t.Fatalf("closing with no rule left: %v", err)
	}
}

// Windows adds block rules like these for the program when someone cancels
// its prompt, and a block rule wins over any rule that allows.
func TestAnInstallLiftsTheBlockOnTheAppAndNothingElse(t *testing.T) {
	exe := program(t, executable)
	other := program(t, "other.exe")
	blocked := fmt.Sprintf("ArrowLoop test %d blocked", os.Getpid())
	kept := fmt.Sprintf("ArrowLoop test %d kept", os.Getpid())
	t.Cleanup(func() {
		_ = netsh(fmt.Sprintf(`delete rule name="%s"`, blocked))
		_ = netsh(fmt.Sprintf(`delete rule name="%s"`, kept))
	})
	for _, add := range []string{
		fmt.Sprintf(`add rule name="%s" dir=in action=block program="%s" protocol=TCP`, blocked, exe),
		fmt.Sprintf(`add rule name="%s" dir=in action=block program="%s" protocol=UDP`, blocked, exe),
		fmt.Sprintf(`add rule name="%s" dir=out action=block program="%s"`, kept, exe),
		fmt.Sprintf(`add rule name="%s" dir=in action=allow program="%s" profile=public`, kept, exe),
		fmt.Sprintf(`add rule name="%s" dir=in action=block program="%s"`, kept, other),
	} {
		if err := netsh(add); err != nil {
			t.Fatal(err)
		}
	}

	if err := openFirewall(exe); err != nil {
		t.Fatal(err)
	}
	if got := rules(t, blocked); len(got) != 0 {
		t.Fatalf("after the install the app is still blocked by %q", got)
	}
	if got := rules(t, kept); len(got) != 3 {
		t.Fatalf("after the install the other rules are %q, want all three", got)
	}
}

func TestTheSystemsProgramsAreFoundWithoutTheEnvironment(t *testing.T) {
	t.Setenv("SystemRoot", t.TempDir())
	if err := netsh("show rule name=all"); err != nil {
		t.Error(err)
	}
	if err := unblock(filepath.Join(t.TempDir(), executable)); err != nil {
		t.Error(err)
	}
}

// PowerShell ends a string at a typographic quote as well, and folder names
// may hold one.
func TestAFolderNameIsNeverReadAsPowerShell(t *testing.T) {
	if err := unblock(`D:\Tools’; throw 'read as code'; ‘\` + executable); err != nil {
		t.Error(err)
	}
}
