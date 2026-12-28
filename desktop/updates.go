package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/junkerderprovinz/arrowloop/desktop/update"
	"github.com/junkerderprovinz/arrowloop/internal/appimage"
	"github.com/junkerderprovinz/arrowloop/internal/boot"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/flatpak"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// The first check waits for the window and the schedules to settle; one a day
// follows. An installed copy looks every followEvery for a version the
// scheduled task has put in place.
var (
	updateAPI   = "https://api.github.com"
	updateKeys  = update.ReleaseKeys
	firstCheck  = time.Minute
	followEvery = 10 * time.Minute
	// inPlaceEvery is how often Update now looks for the version an
	// administrator's run puts in place.
	inPlaceEvery = 2 * time.Second
)

const checkEvery = 24 * time.Hour

// retryEvery follows a daily check that failed, as when the machine was still
// offline at start.
var retryEvery = time.Hour

// updateReadyEvent carries the version that waits for the next start, so the
// window can say so.
const updateReadyEvent = "arrowloop:update-ready"

// updater keeps the desktop app current. It is the only caller of
// update.Updater in its process, so there is never more than one update in
// flight.
type updater struct {
	u        *update.Updater
	settings *deskset.Store
	log      *log.Logger
	// announce tells the windows which version waits for the next start.
	announce func(version string)
	// swapping is held while the program is being replaced, and by stop for
	// good, so the process never exits halfway through a swap.
	swapping sync.Mutex
	// installed is the copy the installer put in place for all users, which
	// only the installer's scheduled task or an elevated run can replace.
	installed bool
	// task runs the installer's update task and waits for it to end.
	task func(ctx context.Context) error
	// elevate runs the installed copy's update as an administrator, which
	// Windows asks about first.
	elevate func() error
	// inPlace is the installed copy's version as its uninstall entry records it.
	inPlace func() string
	// restart ends the program and starts it again; set by the shell.
	restart func()

	mu     sync.Mutex
	status web.UpdateStatus
}

func newUpdater(settings *deskset.Store, logger *log.Logger, announce func(version string)) *updater {
	u := &update.Updater{
		Repo:    update.Repo,
		Version: boot.Version,
		Assets:  update.Assets,
		Keys:    updateKeys,
		API:     updateAPI,
		// Long enough for the program on a slow line, short enough that a
		// connection that stalls does not hold up every later check.
		Client: &http.Client{Timeout: 30 * time.Minute},
		Logf:   logger.Printf,
	}
	if image := appimage.Path(); image != "" {
		u.ForAppImage(image)
	}
	up := &updater{
		settings: settings, log: logger, announce: announce, u: u,
		task:    func(ctx context.Context) error { return runTask(ctx, installerTask(), time.Second) },
		elevate: updateElevated,
		inPlace: func() string { return update.InstalledVersion(product) },
		status:  web.UpdateStatus{Percent: -1},
	}
	u.Progress = up.progress
	return up
}

// openUpdateLog appends to the log at path, since a windowed program on
// Windows has no console to say why an update did not happen.
func openUpdateLog(path string) *log.Logger {
	return log.New(alsoStderr(openLogFile(path)), "", log.LstdFlags)
}

// openLogFile opens the log at path for appending, and empties one grown past
// 256 KiB.
func openLogFile(path string) (*os.File, error) {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, err
	}
	flags := os.O_CREATE | os.O_WRONLY | os.O_APPEND
	if info, err := os.Stat(path); err == nil && info.Size() > 256<<10 {
		flags |= os.O_TRUNC
	}
	return os.OpenFile(path, flags, 0o644)
}

// alsoStderr writes to stderr and to f, unless opening f failed. The file
// comes first: MultiWriter stops at the first error, and a windowed program's
// stderr may be no handle at all.
func alsoStderr(f *os.File, err error) io.Writer {
	if err != nil {
		return os.Stderr
	}
	return io.MultiWriter(f, os.Stderr)
}

// run removes what the last update left and then checks for updates until ctx
// ends. A build that does not know which release it is never checks, and a
// Flatpak leaves updates to the software centre, which owns its files.
func (up *updater) run(ctx context.Context) {
	if flatpak.ID() != "" {
		up.log.Printf("update: the software centre keeps this Flatpak current")
		return
	}
	for _, p := range up.u.Cleanup() {
		up.log.Printf("update: %s still runs, so it stays until the next start", p)
	}
	if !update.IsRelease(boot.Version) {
		up.log.Printf("update: %s is not a release build, so it does not update itself", boot.Version)
		return
	}
	timer := time.NewTimer(firstCheck)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		next := checkEvery
		if up.settings.Get().AutoUpdate {
			if _, err := up.once(ctx); err != nil {
				up.log.Printf("update: %v", err)
				next = retryEvery
			}
		}
		timer.Reset(next)
	}
}

// follow is run for the installed copy, which cannot replace itself. It waits
// for the scheduled task to record a newer version in the uninstall entry and
// says once that it starts next time.
func (up *updater) follow(ctx context.Context) {
	tick := time.NewTicker(followEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		if v := up.inPlace(); update.Newer(v, boot.Version) {
			up.ready(v)
			return
		}
	}
}

// clearOld has the scheduled task remove the program the last update replaced
// next to exe. The installed copy may not delete in its own folder, and the
// task does it once that program has ended, as it has after a restart. A task
// still closed to this account leaves it for the task's daily run, without
// asking for an administrator.
func (up *updater) clearOld(ctx context.Context, exe string) {
	if _, err := os.Stat(exe + ".old"); err != nil {
		return
	}
	if err := up.task(ctx); err != nil {
		up.log.Printf("update: leaving %s.old to the daily update: %v", exe, err)
	}
}

// once updates to the newest release, if there is a newer one, and returns the
// version it put in place.
func (up *updater) once(ctx context.Context) (string, error) {
	rel, err := up.u.Check(ctx)
	if err != nil {
		return "", err
	}
	if rel == nil {
		up.log.Printf("update: no newer release")
		return "", nil
	}
	download, err := up.u.Fetch(ctx, rel)
	if err != nil {
		return "", fmt.Errorf("not updating to %s: %w", rel.Version, err)
	}
	defer os.Remove(download)

	up.swapping.Lock()
	err = up.u.Swap(download, rel)
	up.swapping.Unlock()
	if err != nil {
		return "", fmt.Errorf("not updating to %s: %w", rel.Version, err)
	}
	up.log.Printf("update: %s is in place and starts next time", rel.Version)
	up.ready(rel.Version)
	return rel.Version, nil
}

// ready records the version in place for the next start and tells the windows.
func (up *updater) ready(version string) {
	up.mu.Lock()
	up.status.Ready = version
	up.mu.Unlock()
	up.announce(version)
}

func (up *updater) progress(done, total int64) {
	percent := -1
	if total > 0 {
		percent = int(done * 100 / total)
	}
	up.mu.Lock()
	up.status.Percent = percent
	up.mu.Unlock()
}

func (up *updater) Status() web.UpdateStatus {
	up.mu.Lock()
	defer up.mu.Unlock()
	return up.status
}

// Start is "Update now": it puts the newest release in place and restarts the
// program into it. A version already in place only needs the restart.
func (up *updater) Start() {
	up.mu.Lock()
	if up.status.Busy {
		up.mu.Unlock()
		return
	}
	up.status = web.UpdateStatus{Ready: up.status.Ready, Busy: true, Percent: -1}
	up.mu.Unlock()

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
		defer cancel()
		version, err := up.now(ctx)
		up.mu.Lock()
		up.status.Busy = false
		switch {
		case err != nil:
			up.status.Failed = err.Error()
			if errors.Is(err, update.ErrSignature) {
				up.status.FailedCode = web.UpdateUnsigned
			}
		case version == "":
			up.status.Current = true
		default:
			up.status.Ready = version
		}
		up.mu.Unlock()
		if err != nil {
			up.log.Printf("update: %v", err)
			return
		}
		if version != "" {
			up.log.Printf("update: restarting into %s", version)
			up.restart()
		}
	}()
}

// now puts the newest release in place and returns its version, or "" when
// there is none newer.
func (up *updater) now(ctx context.Context) (string, error) {
	if v := up.Status().Ready; v != "" {
		return v, nil
	}
	if up.installed {
		return up.installedNow(ctx)
	}
	return up.once(ctx)
}

// installedNow updates the copy under Program Files, which this process may
// not write to. The installer's scheduled task may, and runs without a
// question once it lets the signed-in users start it. It leaves its request
// where the task reads the switch, so the task updates even while the switch
// is off. Where the request or the task is refused, an administrator's run
// does it instead.
func (up *updater) installedNow(ctx context.Context) (string, error) {
	if v := up.inPlace(); update.Newer(v, boot.Version) {
		return v, nil
	}
	rel, err := up.u.Check(ctx)
	if err != nil || rel == nil {
		return "", err
	}
	// The task refuses an unsigned release too, but only its log would say why.
	if err := up.u.Verify(ctx, rel); err != nil {
		return "", fmt.Errorf("not updating to %s: %w", rel.Version, err)
	}
	err = up.settings.RequestUpdate(time.Now())
	if err == nil {
		err = up.task(ctx)
		if err == nil {
			if v := up.inPlace(); update.Newer(v, boot.Version) {
				return v, nil
			}
			dir, _ := machineData()
			return "", fmt.Errorf("the update task did not put %s in place (see update.log in %s)", rel.Version, dir)
		}
		if !errors.Is(err, errTaskRefused) {
			return "", err
		}
	}
	up.log.Printf("update: %v, so Windows asks for an administrator", err)
	return up.elevated(ctx)
}

// elevated runs the update as an administrator and waits for the uninstall
// entry to record a newer version.
func (up *updater) elevated(ctx context.Context) (string, error) {
	if err := up.elevate(); err != nil {
		return "", err
	}
	tick := time.NewTicker(inPlaceEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-tick.C:
		}
		if v := up.inPlace(); update.Newer(v, boot.Version) {
			return v, nil
		}
	}
}

func (up *updater) Restart() { up.restart() }

// stop takes the swap lock and keeps it, so a swap under way finishes and none
// starts while the program exits.
func (up *updater) stop() {
	up.swapping.Lock()
}
