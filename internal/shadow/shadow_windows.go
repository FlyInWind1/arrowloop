package shadow

import (
	"context"
	"fmt"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"golang.org/x/sys/windows"
)

const supported = true

// takeCopy takes a shadow copy of a volume through WMI's Win32_ShadowCopy, which
// unlike vssadmin also exists on the client editions of Windows. It returns
// the copy's id and the device path its files are read through.
func takeCopy(ctx context.Context, volume string) (id, device string, err error) {
	if !windows.GetCurrentProcessToken().IsElevated() {
		return "", "", ErrNeedsAdmin
	}
	out, err := powershell(ctx, `
$r = Invoke-CimMethod -ClassName Win32_ShadowCopy -MethodName Create -Arguments @{Volume=$env:ARROWLOOP_VOLUME + '\'; Context='ClientAccessible'}
if ($r.ReturnValue -ne 0) { [Console]::Error.WriteLine("Win32_ShadowCopy.Create answered $($r.ReturnValue)"); exit 1 }
$s = Get-CimInstance Win32_ShadowCopy | Where-Object ID -eq $r.ShadowID
"$($s.ID)|$($s.DeviceObject)"`, "ARROWLOOP_VOLUME="+volume)
	if err != nil {
		return "", "", fmt.Errorf("take a shadow copy of %s: %w", volume, err)
	}
	id, device, ok := strings.Cut(out, "|")
	if !ok || device == "" || !copyID.MatchString(id) {
		return "", "", fmt.Errorf("take a shadow copy of %s: unexpected answer %q", volume, out)
	}
	return id, device, nil
}

// copyID is what the id of a shadow copy looks like. A ledger the user can
// write holds the ids, so nothing else is passed on to WMI.
var copyID = regexp.MustCompile(`^\{[0-9A-Fa-f-]{36}\}$`)

func dropCopy(ctx context.Context, id string) error {
	if !copyID.MatchString(id) {
		return fmt.Errorf("%q: %w", id, errNotAnID)
	}
	if !windows.GetCurrentProcessToken().IsElevated() {
		return ErrNeedsAdmin
	}
	_, err := powershell(ctx, `Get-CimInstance Win32_ShadowCopy | Where-Object ID -eq $env:ARROWLOOP_ID | Remove-CimInstance`, "ARROWLOOP_ID="+id)
	return err
}

// fixedDrive reports whether a volume such as "C:" is a fixed drive, which
// leaves out network drives, optical discs and drive letters nobody uses.
func fixedDrive(volume string) bool {
	root, err := windows.UTF16PtrFromString(volume + `\`)
	if err != nil {
		return false
	}
	return windows.GetDriveType(root) == windows.DRIVE_FIXED
}

// alive reports whether a process with this id is running.
func alive(pid int) bool {
	h, err := windows.OpenProcess(windows.PROCESS_QUERY_LIMITED_INFORMATION, false, uint32(pid))
	if err != nil {
		// Only a process that exists can refuse to be opened.
		return err == windows.ERROR_ACCESS_DENIED
	}
	defer windows.CloseHandle(h)
	var code uint32
	if err := windows.GetExitCodeProcess(h, &code); err != nil {
		return false
	}
	const stillActive = 259
	return code == stillActive
}

// powershell runs a script and returns what it printed, or its error output
// in the error. Values reach the script as environment variables, which it
// reads as data, because -Command parses whatever follows it as code. It gets
// no other variable of the user's: this runs with administrator rights, and
// they could name code for PowerShell to load.
func powershell(ctx context.Context, script string, env ...string) (string, error) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return "", err
	}
	home := filepath.Join(system, "WindowsPowerShell", "v1.0")
	cmd := exec.CommandContext(ctx, filepath.Join(home, "powershell.exe"), "-NoProfile", "-NonInteractive", "-Command", script)
	cmd.Env = append([]string{"SystemRoot=" + filepath.Dir(system), "PSModulePath=" + filepath.Join(home, "Modules")}, env...)
	var stderr strings.Builder
	cmd.Stderr = &stderr
	out, err := cmd.Output()
	if err != nil {
		if msg := strings.TrimSpace(stderr.String()); msg != "" {
			return "", fmt.Errorf("%w: %s", err, msg)
		}
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}
