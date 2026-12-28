//go:build updatetest

package main

import (
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/autostart"
)

// A build with the updatetest tag takes its releases from a local stand-in for
// GitHub, signed with a key of its own, and can check sooner. Release builds
// leave the tag out, so nothing in the environment can change where an update
// comes from or who signed it.
//
// It also installs under a name of its own, the one `scripts/desktop.mjs
// --updatetest` gives its installer, and keeps its configuration, rclone's
// configuration, window storage, single-instance lock and autostart entry
// apart, so trying it leaves a real installation alone. The scheduled task starts it with no environment
// of ours, and finds the stand-in's address and public key in the folder under
// ProgramData instead.
func init() {
	product = "ArrowLoop Test"
	installID += ".test"
	ownData = true
	autostart.Name = product
	if api := testSetting("ARROWLOOP_UPDATE_API", "updatetest-api"); api != "" {
		updateAPI = api
	}
	if key := testSetting("ARROWLOOP_UPDATE_KEY", "updatetest-key"); key != "" {
		updateKeys = []string{key}
	}
	if d, err := time.ParseDuration(os.Getenv("ARROWLOOP_UPDATE_DELAY")); err == nil {
		firstCheck = d
		followEvery = d
	}
}

// testSetting reads a setting from the environment, or from file in the folder
// under ProgramData.
func testSetting(variable, file string) string {
	if v := os.Getenv(variable); v != "" {
		return v
	}
	dir, err := machineData()
	if err != nil {
		return ""
	}
	body, _ := os.ReadFile(filepath.Join(dir, file))
	return strings.TrimSpace(string(body))
}
