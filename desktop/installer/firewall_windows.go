package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
)

// ruleName is what the rules go by in the firewall's list. A test build
// installs next to the real one and keeps rules of its own.
var ruleName = name + " local network"

// The ports the desktop app listens on for its group: direct.Port for calls
// from paired devices, and the UDP ports of direct.Multicast and the
// fortress's announcements. The installer leaves those packages out, which
// would bring the whole engine along for three numbers.
const (
	callPort     = 8423
	groupPort    = 8752
	fortressPort = 8753
)

// openFirewall lets exe, which has to exist, take in calls and announcements
// from the local network, on private networks only. Rules left by an earlier
// install go first, so an update leaves exactly one pair.
func openFirewall(exe string) error {
	if err := closeFirewall(); err != nil {
		return err
	}
	rule := fmt.Sprintf(`add rule name="%s" dir=in action=allow program="%s" remoteip=localsubnet profile=private enable=yes`, ruleName, exe)
	if err := netsh(fmt.Sprintf("%s protocol=TCP localport=%d", rule, callPort)); err != nil {
		return err
	}
	return netsh(fmt.Sprintf("%s protocol=UDP localport=%d,%d", rule, groupPort, fortressPort))
}

// closeFirewall removes the rules, and is fine with none there.
func closeFirewall() error {
	if netsh(fmt.Sprintf(`show rule name="%s"`, ruleName)) != nil {
		return nil
	}
	return netsh(fmt.Sprintf(`delete rule name="%s"`, ruleName))
}

// netsh runs one command of netsh advfirewall firewall. The command line is
// passed as written, since netsh reads name="..." itself and would not take
// the quoting Go gives an argument with spaces.
func netsh(args string) error {
	exe := filepath.Join(os.Getenv("SystemRoot"), "System32", "netsh.exe")
	cmd := exec.Command(exe) //nolint:gosec // G204: netsh from System32
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CmdLine:       `netsh advfirewall firewall ` + args,
		HideWindow:    true,
		CreationFlags: 0x08000000, // CREATE_NO_WINDOW
	}
	out, err := cmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("firewall: netsh %s: %w: %s", strings.Fields(args)[0], err, strings.TrimSpace(string(out)))
	}
	return nil
}
