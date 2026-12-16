package main

import (
	"errors"
	"os"
	"path/filepath"
	"slices"

	"golang.org/x/sys/windows/registry"
)

// settle matches the firewall to what the run left: rules for the installed
// program after an install or update, and none once it is uninstalled. An
// uninstall that was called off keeps them.
func settle() error {
	uninstall := slices.Contains(os.Args[1:], "--uninstall")
	k, err := registry.OpenKey(registry.LOCAL_MACHINE, uninstallRoot+name, registry.QUERY_VALUE)
	if errors.Is(err, registry.ErrNotExist) {
		if uninstall {
			return closeFirewall()
		}
		return nil
	}
	if err != nil || uninstall {
		return err
	}
	defer k.Close() //nolint:errcheck // a key handle
	dir, _, err := k.GetStringValue("InstallLocation")
	if err != nil {
		return err
	}
	return openFirewall(filepath.Join(dir, executable))
}
