//go:build windows

package cli

import "fmt"

// applyUmask refuses a mask on Windows, where a new file inherits its folder's
// ACLs, rather than ignore it silently.
func applyUmask(name, spec string) error {
	if spec == "" {
		return nil
	}
	return fmt.Errorf("%s is a Unix setting and does nothing on Windows; a new file inherits its folder's permissions here", name)
}

func umaskSetting() (name, spec string) { return "", "" }
