package main

import (
	"os"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/deskset"
)

// product names the installation for all users: its entry under Apps and its
// folder under ProgramData, and the user's own folder for the configuration.
// installID names the folder the Linux installer puts the program in, its
// desktop file and the single-instance lock. Both are main.name and main.id in desktop/installer.
// ownData keeps the window's storage and rclone's configuration in the
// configuration folder too, instead of the places a real installation uses.
var (
	product   = "ArrowLoop"
	installID = "com.junkerderprovinz.arrowloop"
	ownData   = false
)

// installerLanguage is the language the installer's welcome page chose, which
// the interface starts in until somebody picks one inside it, or "".
func installerLanguage() string {
	path, err := installerChoices()
	if err != nil {
		return ""
	}
	return deskset.ReadLanguage(path)
}

// machineSettingsFile holds the installed copy's AutoUpdate switch and the
// installer's language in the folder under ProgramData, which the installer
// opens to every user.
const machineSettingsFile = "settings.json"

// requestLasts is how long the task honours Update now's request. One the task
// never saw is past by its next daily run.
const requestLasts = 10 * time.Minute

// requested reports whether the switch file holds an Update now that no run of
// the task has answered yet, recent enough to come from a click just now.
// Every run writes to its log, so a request older than the log's last write
// has had its answer.
func requested(switchFile, logFile string, now time.Time) bool {
	at := deskset.UpdateRequested(switchFile)
	if at.IsZero() || now.Sub(at) > requestLasts || at.Sub(now) > time.Minute {
		return false
	}
	if info, err := os.Stat(logFile); err == nil && !at.After(info.ModTime()) {
		return false
	}
	return true
}
