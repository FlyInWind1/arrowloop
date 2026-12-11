//go:build !windows

package cli

import (
	"fmt"
	"os"
	"strconv"
	"syscall"
)

// applyUmask sets the file-creation mask for everything this process writes.
//
// A container writing into an Unraid share runs as root with umask 022, so
// every copied file and folder would be read-only for the share's owner.
// rclone does the copying, so the mask is the one setting that covers every
// file it creates. Empty leaves the mask alone, as a desktop install wants.
func applyUmask(name, spec string) error {
	if spec == "" {
		return nil
	}
	mask, err := strconv.ParseUint(spec, 8, 32)
	if err != nil || mask > 0o777 {
		return fmt.Errorf("%s=%q is not an octal mask such as 000 or 022", name, spec)
	}
	syscall.Umask(int(mask))
	return nil
}

// umaskSetting is the mask this process was asked for and the variable that
// asked, or two empty strings. UMASK is what container platforms such as
// TrueNAS hand every app, and the image sets it to 000 as its default.
func umaskSetting() (name, spec string) {
	for _, name := range []string{"ARROWLOOP_UMASK", "UMASK"} {
		if v := os.Getenv(name); v != "" {
			return name, v
		}
	}
	return "", ""
}
