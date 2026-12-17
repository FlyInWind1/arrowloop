// Package autostart registers the program to start with the user's session.
//
// Every entry is per user (HKCU, the user's autostart directory, a LaunchAgent
// in the user's Library): a sync tool has to run as the person whose files it
// syncs, with their mapped drives and home directory. The state is read back
// from the system rather than stored, so the toggle stays right when somebody
// removes the entry with the operating system's own tools.
package autostart

import (
	"errors"
	"os"

	"github.com/junkerderprovinz/arrowloop/internal/appimage"
)

// ErrUnavailable is returned when neither the desktop nor the autostart
// directory takes the change, so the interface can say so in the reader's
// language instead of passing on what the system said.
var ErrUnavailable = errors.New("this desktop offers no way to change whether ArrowLoop starts with the session")

// Name is the entry's name on every platform. Writing and looking up under the
// same name keeps repeated toggles from piling up duplicates. The desktop app's
// test build sets its own before anything reads it, so its entry never replaces
// a real installation's.
var Name = "ArrowLoop"

// Flag names the option every entry starts the program with. Nobody is at the
// screen waiting for a window when the session starts, so the desktop app
// stays in the notification area.
const Flag = "tray"

const arg = "--" + Flag

// Supported reports whether this platform has an implementation, so the
// interface can leave out a switch that would do nothing.
func Supported() bool { return supported }

// Enabled reports whether the program is registered to start with the session.
// An unsupported platform answers false without an error.
func Enabled() (bool, error) { return enabled() }

// Set registers or unregisters the running executable. The path comes from
// executable because a caller-supplied path goes stale. Unregistering a
// missing entry is not an error.
func Set(on bool) error {
	if !supported {
		return errUnsupported
	}
	if !on {
		return disable()
	}
	exe, err := executable()
	if err != nil {
		return err
	}
	return enable(exe)
}

// Refresh re-points an existing entry at the running executable, so an entry
// written for a copy that has since moved does not fail silently at the next
// reboot. It leaves a switched-off entry alone and writes nothing when the
// entry already points here.
func Refresh() error {
	if !supported {
		return nil
	}
	on, err := enabled()
	if err != nil || !on {
		return err
	}
	exe, err := executable()
	if err != nil {
		return err
	}
	same, err := pointsAt(exe)
	if err != nil || same {
		return err
	}
	return enable(exe)
}

// executable is the file the session starts: the AppImage when the program runs
// from one, since the path inside its mount does not survive the run.
func executable() (string, error) {
	if image := appimage.Path(); image != "" {
		return image, nil
	}
	return os.Executable()
}
