package main

import (
	"context"
	"errors"
	"log"
	"os"
	"path/filepath"
	"strings"
	"time"

	"golang.org/x/sys/windows"

	"github.com/junkerderprovinz/arrowloop/desktop/update"
	"github.com/junkerderprovinz/arrowloop/internal/boot"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/shadow"
)

// isInstalled reports whether this program is the copy the installer put in
// place for all users. A portable copy anywhere else updates itself.
func isInstalled() bool {
	loc := update.InstallLocation(product)
	if loc == "" {
		return false
	}
	exe, err := os.Executable()
	if err != nil {
		return false
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return strings.EqualFold(filepath.Dir(exe), filepath.Clean(loc))
}

// installedExe returns the installed program where the uninstall entry puts
// it, when this process runs that program. A task that runs it as the system
// names this path rather than the one this process started from, which a
// link the user owns could later point elsewhere.
func installedExe() (string, bool) {
	exe, err := os.Executable()
	if err != nil {
		return "", false
	}
	if resolved, err := filepath.EvalSymlinks(exe); err == nil {
		exe = resolved
	}
	return installedProgram(update.InstallLocation(product), exe)
}

func installedProgram(loc, exe string) (string, bool) {
	if loc == "" {
		return "", false
	}
	program := filepath.Join(filepath.Clean(loc), product+".exe")
	if !strings.EqualFold(exe, program) {
		return "", false
	}
	return program, true
}

// machineData returns the installation's folder under ProgramData.
func machineData() (string, error) {
	base, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		return "", err
	}
	return filepath.Join(base, product), nil
}

// installerChoices is the file the installer leaves its language in.
func installerChoices() (string, error) {
	dir, err := machineData()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, machineSettingsFile), nil
}

// updateLog is the update task's log in the folder machineData names.
const updateLog = "update.log"

// openMachineLog opens the log in dir. An update by an administrator runs even
// where the installer could not make dir safe, and a junction somebody else put
// there would choose the file it writes to.
func openMachineLog(dir string) *log.Logger {
	if err := shadow.AdminsOwn(dir); err != nil {
		logger := log.New(os.Stderr, "", log.LstdFlags)
		logger.Printf("update: keeping no log: %v", err)
		return logger
	}
	return openUpdateLog(filepath.Join(dir, updateLog))
}

// updateInstalled is what the scheduled task runs as the system account, which
// may write to Program Files: one update of the installed copy, without a
// window, logged beside the switch it obeys. "Update now" updates whatever the
// switch says: it leaves a request before it starts the task, or runs this
// with now as an administrator where the task is closed to it.
func updateInstalled(now bool) error {
	dir, err := machineData()
	if err != nil {
		return err
	}
	logFile, switchFile := filepath.Join(dir, updateLog), filepath.Join(dir, machineSettingsFile)
	// Before the log is opened, which may empty it, or written to.
	asked := requested(switchFile, logFile, time.Now())
	logger := openMachineLog(dir)
	if asked {
		logger.Printf("update: Update now asked for this run")
	}
	if !isInstalled() {
		logger.Printf("update: this is not the copy installed for all users, so --update leaves it alone")
		return errors.New("not the installed copy")
	}

	// Run as SYSTEM or by an administrator, this may change the task.
	if changed, err := installerTask().openToSignedIn(); err != nil {
		logger.Printf("update: %v", err)
	} else if changed {
		logger.Printf("update: the people signed in at this computer may now start the update task, so Update now asks no administrator")
	}

	up := newUpdater(nil, logger, func(string) {})
	up.u.UninstallKey = product
	for _, p := range up.u.Cleanup() {
		logger.Printf("update: %s still runs, so it stays until the next update", p)
	}
	if !update.IsRelease(boot.Version) {
		logger.Printf("update: %s is not a release build, so it does not update itself", boot.Version)
		return nil
	}
	if !now && !asked && !deskset.ReadAutoUpdate(switchFile) {
		logger.Printf("update: Update automatically is off, so this run does nothing")
		return nil
	}
	ctx, cancel := context.WithTimeout(context.Background(), time.Hour)
	defer cancel()
	if _, err := up.once(ctx); err != nil {
		logger.Printf("update: %v", err)
	}
	return nil
}

// updateElevated runs the installed copy's update as an administrator, which
// is what "Update now" needs from a program under Program Files. Windows asks
// first.
func updateElevated() error {
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	verb, _ := windows.UTF16PtrFromString("runas")
	file, _ := windows.UTF16PtrFromString(exe)
	args, _ := windows.UTF16PtrFromString("--update --now")
	return windows.ShellExecute(0, verb, file, args, nil, windows.SW_HIDE)
}
