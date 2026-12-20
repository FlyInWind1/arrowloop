package hostos

import "os"

// local reads the os-release. A Flatpak sees the host's under /run/host and
// its runtime's under /etc.
//
// It must not start a program such as getprop: Go calls pidfd_open before its
// first child, and Android 11 and older kill an app's process for that.
func local() string {
	for _, path := range []string{"/run/host/os-release", "/etc/os-release"} {
		if raw, err := os.ReadFile(path); err == nil {
			if name := fromOSRelease(string(raw)); name != "" {
				return name
			}
		}
	}
	return ""
}
