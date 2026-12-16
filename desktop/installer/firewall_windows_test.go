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

func TestTheRuleLetsTheAppTakeItsGroupsCallsAndGoesAway(t *testing.T) {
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
	exe := filepath.Join(dir, executable)
	if err := os.WriteFile(exe, body, 0o600); err != nil { //nolint:gosec // G703: a file in the test's own temp folder
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = closeFirewall() })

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
