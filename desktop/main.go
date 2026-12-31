// Command arrowloop-desktop is the same engine in a window. The scheduler, the
// run log and the API live in this process, so no server has to run elsewhere.
package main

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/hex"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	// Every backend, as in cmd/arrowloop. remotes.Providers() offers only what
	// is registered, so a shorter list here would silently hide providers.
	_ "github.com/rclone/rclone/backend/all"

	// Holds uxtheme.dll across the initialisation of Wails; see the package.
	_ "github.com/junkerderprovinz/arrowloop/desktop/uxtheme"

	"github.com/junkerderprovinz/arrowloop/desktop/accent"
	"github.com/junkerderprovinz/arrowloop/internal/autostart"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/direct"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/flatpak"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/lockbox"
	"github.com/junkerderprovinz/arrowloop/internal/logring"
	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/peerfs"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/systemlog"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
	"github.com/junkerderprovinz/arrowloop/internal/web"
	"github.com/junkerderprovinz/arrowloop/internal/wifi"
	webui "github.com/junkerderprovinz/arrowloop/web"
	"github.com/junkerderprovinz/parleyport/kit/sealedkey"
)

// The tray icon is the file the executable and the installer use, so all three
// show one mark.
//
//go:embed build/appicon.png
var appIcon []byte

func main() {
	if isCommand(os.Args[1:]) {
		useParentConsole()
		os.Exit(command(os.Args[1:], os.Stdout, os.Stderr))
	}
	if err := run(); err != nil {
		log.Fatal(err)
	}
}

func run() (err error) {
	if len(os.Args) > 1 && os.Args[1] == "--shadow-helper" {
		pipe, client, err := readHelperArgs(os.Args[1:])
		if err != nil {
			return err
		}
		return runShadowHelper(pipe, client)
	}
	custom := flag.String("config", "", "the configuration file to use instead of the one in the user's configuration directory")
	scheduled := flag.Bool("update", false, "update the copy installed for all users and exit, as the installer's scheduled task does")
	now := flag.Bool("now", false, "with --update, update even while Update automatically is off, as Update now does")
	after := flag.Int("after", 0, "wait for the process with this id to end first, as a restart does")
	startInTray := flag.Bool(autostart.Flag, false, "start in the notification area, as the program does when it starts with the session")
	client := flag.String("client", "", "with --shadow-always, the SID of the user the helper serves")
	always := flag.String("shadow-always", "", `"on" or "off": set up or remove the task that starts the shadow copy helper without asking`)
	flag.Parse()

	if *scheduled {
		return updateInstalled(*now)
	}
	if *always != "" {
		return setShadowAlways(*always, *client)
	}
	if *after > 0 {
		waitGone(*after, 30*time.Second)
	}

	configPath, err := configLocation(*custom)
	if err != nil {
		return err
	}
	// The bug report carries the recent log, which the app shows nowhere
	// else.
	log.SetOutput(logring.Default.Tee(log.Writer()))
	// A folder the user picked may be shared with somebody on purpose.
	if *custom == "" {
		if err := privateFolder(filepath.Dir(configPath)); err != nil {
			log.Printf("other accounts may be able to read %s: %v", filepath.Dir(configPath), err)
		}
	}
	failed := openFailures(filepath.Dir(configPath))
	defer func() {
		if err != nil {
			failed.end(err)
		}
	}()
	log.SetOutput(io.MultiWriter(failed, log.Writer()))

	chooseRenderer()

	// Filled in below, once this is known to be the only copy. The windows
	// load nothing before app.Run.
	var api http.Handler
	var sh *shell

	icon := appIcon
	if runtime.GOOS == "linux" {
		icon = windowIcon(appIcon)
	}
	opts := application.Options{
		Name:         "ArrowLoop",
		Description:  "Two-way file synchronisation that shows you the plan before it moves anything.",
		Icon:         icon,
		ErrorHandler: failed.wails,
		// A second launch brings the first window back. Two copies would share
		// one WebView2 profile and run the same schedules over the same state
		// database.
		SingleInstance: &application.SingleInstanceOptions{
			UniqueID: instanceID(*custom, configPath),
			OnSecondInstanceLaunch: func(second application.SecondInstanceData) {
				// The session starting the program finds it already running.
				if askedForTray(second.Args) {
					return
				}
				sh.showMain()
			},
		},
		// The tray window outlives the main one, so the main window's close
		// button decides alone whether the program ends.
		Windows: application.WindowsOptions{DisableQuitOnLastWindowClosed: true},
		Linux:   linuxOptions(),
		// The API is the whole asset server, the interface included, so
		// nothing listens on the network.
		Assets: application.AssetOptions{
			Handler:    http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { api.ServeHTTP(w, r) }),
			Middleware: web.GuardWindow,
		},
	}
	tell := newTeller()
	opts.Services = []application.Service{application.NewService(tell)}
	// Another configuration is another profile, whose interface settings must
	// not mix with the installed copy's.
	if *custom != "" || ownData {
		opts.Windows.WebviewUserDataPath = filepath.Join(filepath.Dir(configPath), "webview")
	}
	app := application.New(opts)

	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	// Before the engine starts, which takes a moment, so a second launch in
	// that moment finds the shell that opens the window.
	window := deskset.Open(configPath)
	installed := isInstalled()
	if installed {
		if dir, err := machineData(); err == nil {
			window.KeepAutoUpdateIn(filepath.Join(dir, machineSettingsFile))
		}
	}
	// Without the icon a hidden window would have no way back.
	inTray := window.Get().Tray && (*startInTray || window.InTray())
	sh = newShell(ctx, app, window, trayIcons(), inTray, installerLanguage())

	if err := useRcloneConfig(configPath); err != nil {
		return err
	}
	remotes.Install()
	box, err := lockbox.Open(configPath, keyStoreFor(configPath), log.Printf)
	if err != nil {
		return err
	}
	ui, err := webui.Files()
	if err != nil {
		return err
	}
	gate := web.NewStartGate(ui, webui.Placeholder)
	if box.Locked() {
		api = gate
		return sh.askFirst(gate.Ask(web.StartSecret{For: "key", Open: box.Unlock, Wrong: sealedkey.ErrWrong}))
	}
	key := box.Key()
	if targets := remotes.PasswordBeside(configPath, key); targets.Waiting() {
		api = gate
		return sh.askFirst(gate.Ask(web.StartSecret{For: "targets", Open: targets.Open, Wrong: remotes.ErrWrongPassword}))
	}
	if err := remotes.Readable(); err != nil {
		return err
	}

	if err := writeStarterConfig(configPath); err != nil {
		return err
	}
	if err := ownfiles.Keep(configPath); err != nil {
		return err
	}
	cfg, err := job.Load(configPath)
	if err != nil {
		return err
	}
	cfg = cfg.StateByID(log.Printf)
	if err := engine.StartAccounting(ctx, cfg.BwLimit); err != nil {
		return err
	}
	hist, err := history.Open(ctx, cfg.History)
	if err != nil {
		return err
	}
	defer hist.Close()
	if first, err := hist.FirstRuns(ctx); err == nil {
		cfg = cfg.Backdate(first, log.Printf)
	}
	// Closed ahead of the history, so the lines still waiting are written.
	system := systemlog.New(hist)
	defer system.Close()
	system.CatchRclone()

	desktopLog := func(format string, args ...any) {
		log.Printf(format, args...)
	}
	runner := daemon.New(cfg, hist, desktopLog)
	runner.SetSystemLog(system)
	if next := shadowTaker(desktopLog); next != nil {
		runner.TakeShadowsThrough(next)
	}
	sh.runner = runner

	paired, err := pairing.Open(filepath.Dir(configPath), key)
	if err != nil {
		return err
	}
	tunnel, err := vpnconn.New(vpnconn.Options{Dir: filepath.Dir(configPath), Key: key, Logf: desktopLog})
	if err != nil {
		return err
	}
	defer tunnel.Close()
	runner.SetVPN(tunnel)
	box.Serve(runner)
	defer box.Wait()

	// A newer release is downloaded in the background and starts next time;
	// see updates.go. The installed copy leaves that to the installer's
	// scheduled task and only passes on the news.
	var up *updater
	if installed {
		up = newUpdater(window, log.Default(), sh.announce)
		go up.follow(ctx)
		if exe, err := os.Executable(); err == nil {
			go up.clearOld(ctx, exe)
		}
	} else {
		up = newUpdater(window, openUpdateLog(filepath.Join(filepath.Dir(configPath), "update.log")), sh.announce)
		go up.run(ctx)
	}
	up.installed = installed
	up.restart = sh.restart
	// A Flatpak gets its new versions from the software centre.
	var updates web.Updates
	if flatpak.ID() == "" {
		updates = up
	}

	server := &web.Server{
		History: hist, Runner: runner, UI: ui,
		Placeholder:  webui.Placeholder,
		Window:       window,
		Shadow:       shadowSwitch(installed),
		HoldsOnPower: powerCondition(window) != nil,
		// After the answer, since opening the main window closes the small
		// one that asked.
		OpenWindow:   func() { go sh.showMain() },
		SystemAccent: accent.Read,
		Key:          key,
		Box:          box,
		Log:          desktopLog,
		SystemLog:    system,
		Pairing:      paired,
		VPN:          tunnel,
		Deployment:   "desktop",
		Installer:    pommelPorter,
		Updates:      updates,
		// The window reaches the interface inside the process, so the others
		// of the group get a port of their own once it is in one.
		OpenRoute: direct.Open,
		// The Version card's check asks where the updates come from.
		Releases: updateAPI,
	}
	var onWifi daemon.Condition
	if on := systemWifi(); on != nil {
		server.Wifi = on
		onWifi = wifi.Condition(on)
	}
	api = server.Handler()
	server.StartPairing()
	defer server.StopPairing()
	peerfs.Use(server.Peer)

	// An autostart entry records a path, which goes stale when the program
	// moves. A failure only warns: opening the window matters more.
	if keepsAutostart(*custom) {
		if err := autostart.Refresh(); err != nil {
			log.Printf("could not re-point the autostart entry: %v", err)
		}
	}

	// The tray's pause first, then battery, metered connections and the wifi
	// where the platform can tell.
	runner.SetCondition(pausable(window, powerCondition(window), onWifi))

	// The schedules run for as long as the program does; running after it
	// quits is what the daemon and the service files are for.
	go func() {
		if err := runner.Serve(ctx); err != nil {
			log.Printf("the scheduler stopped: %v", err)
		}
	}()
	sh.live.Watch(ctx, runner)
	tell.watch(ctx, runner, window, sh.showMain)
	newBridge().run(ctx, runner, server, app)

	app.OnShutdown(func() {
		stop()
		up.stop()
		sh.ended()
	})
	prepareWindows(desktopID())
	err = app.Run()
	stopping, cancel := context.WithTimeout(context.Background(), shutdownGrace)
	defer cancel()
	runner.StopAll(stopping)
	if err == nil && sh.restarting.Load() {
		return startAgain()
	}
	return err
}

// shutdownGrace is how long quitting waits for a stopped run to record itself.
// A run that takes longer is recorded as interrupted at the next start.
const shutdownGrace = 15 * time.Second

// askedForTray reports whether a command line carries the flag the autostart
// entry adds, in either of the forms the flag package reads.
func askedForTray(args []string) bool {
	return slices.Contains(args, "--"+autostart.Flag) || slices.Contains(args, "-"+autostart.Flag)
}

// trayIcons builds every state of the tray icon. A failure costs the spin and
// the colours; the plain mark still works.
func trayIcons() *TraySet {
	icons, err := BuildTraySet(appIcon)
	if err != nil {
		log.Printf("the tray icon has no states: %v", err)
		return &TraySet{Idle: appIcon, Settled: appIcon, Failed: appIcon, Paused: appIcon, Working: [][]byte{appIcon}}
	}
	return icons
}

// configLocation returns the configuration path in the user's configuration
// directory, since an app installed under Program Files cannot write beside
// itself, unless one was given.
func configLocation(custom string) (string, error) {
	if custom != "" {
		return filepath.Abs(custom)
	}
	base, err := os.UserConfigDir()
	if err != nil {
		return "", fmt.Errorf("find the configuration directory: %w", err)
	}
	return filepath.Join(base, product, "arrowloop.json"), nil
}

// rcloneConfig is the rclone configuration to use in place of rclone's own
// default, which a desktop shares with the rclone it may have used for years,
// or "" to keep that default.
func rcloneConfig(configPath string) string {
	if !ownData {
		return ""
	}
	return filepath.Join(filepath.Dir(configPath), "rclone.conf")
}

// keepsAutostart reports whether this copy may point the autostart entry at
// itself. The entry has one name for every copy, and it belongs to the one on
// the default configuration.
func keepsAutostart(custom string) bool {
	return custom == ""
}

// desktopID is the name of the app's desktop file, without its ending.
func desktopID() string {
	if id := flatpak.ID(); id != "" {
		return id
	}
	return installID
}

// instanceID names the single-instance lock. A copy started on another
// configuration is a separate program and may run beside the installed one.
// A Flatpak may own bus names under its own ID alone.
func instanceID(custom, configPath string) string {
	base := desktopID()
	if custom == "" {
		return base
	}
	// The letter keeps the element a valid bus name, which may not start with a digit.
	sum := sha256.Sum256([]byte(configPath))
	return base + ".c" + hex.EncodeToString(sum[:4])
}

// linuxOptions names the program to GTK. Inside a Flatpak the name is the
// app's ID, the only one the sandbox lets it own on the bus and the one the
// desktop matches a window to the app's launcher by.
func linuxOptions() application.LinuxOptions {
	opts := application.LinuxOptions{DisableQuitOnLastWindowClosed: true, ProgramName: "ArrowLoop"}
	if id := flatpak.ID(); id != "" {
		opts.ApplicationID = id
		opts.ProgramName = id
	}
	return opts
}

// privateFolder makes dir the user's alone. Without a password the files in it
// hold the keys of notification services readable.
func privateFolder(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return os.Chmod(dir, 0o700)
}

const starterConfig = `{
  "jobs": []
}
`

func writeStarterConfig(path string) error {
	if _, err := os.Stat(path); err == nil {
		return nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, []byte(starterConfig), job.FileMode())
}
