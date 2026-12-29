package cli

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/gofrs/flock"

	"github.com/junkerderprovinz/arrowloop/internal/boot"
	"github.com/junkerderprovinz/arrowloop/internal/container"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/direct"
	"github.com/junkerderprovinz/arrowloop/internal/hold"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/lockbox"
	"github.com/junkerderprovinz/arrowloop/internal/mediastore"
	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/peerfs"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/security"
	"github.com/junkerderprovinz/arrowloop/internal/systemlog"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
	"github.com/junkerderprovinz/arrowloop/internal/web"
	webui "github.com/junkerderprovinz/arrowloop/web"
	"github.com/junkerderprovinz/parleyport/kit/sealedkey"
	"github.com/junkerderprovinz/parleyport/kit/signin"
)

// envAddrFile names the file in which the phone app reads where its engine
// listens, since the system picks the port there.
const envAddrFile = "ARROWLOOP_ADDR_FILE"

// cmdWeb serves the interface and, unless told otherwise, runs the schedules
// in the same process, so the interface sees the scheduled runs and no two
// processes share a state database.
func (o Options) cmdWeb(ctx context.Context, args []string) error {
	fset := flag.NewFlagSet("web", flag.ExitOnError)
	configPath := fset.String("config", o.Config, "the configuration file")
	addr := fset.String("addr", defaultAddr(), "address to listen on")
	noSchedule := fset.Bool("no-schedule", false, "serve the interface only, do not run the schedules")
	noStartRuns := fset.Bool("no-start-runs", false, "leave out the runs at start, for a caller that runs the due jobs itself")
	verbose := fset.Bool("v", false, "let rclone report what it is doing underneath")
	if err := fset.Parse(args); err != nil {
		return err
	}
	quieten(ctx, *verbose)

	addrFile := os.Getenv(envAddrFile)
	if addrFile != "" {
		// Two engines on ports of their own would both write the same files.
		alone := flock.New(addrFile + ".lock")
		held, err := alone.TryLock()
		if err != nil {
			return fmt.Errorf("lock %s: %w", alone.Path(), err)
		}
		if !held {
			return errors.New("another engine of this app is still running, so this one does not start")
		}
		defer func() { _ = alone.Unlock() }()
	}

	// A new container has an empty /config; failing on the missing file would
	// put it into a restart loop.
	if err := writeStarterConfig(*configPath); err != nil {
		return err
	}

	// The phone's own targets are set up before the jobs are read, so a job
	// that would write to the Root target is refused from the start.
	if err := o.Remotes(*configPath); err != nil {
		return fmt.Errorf("decide where the storage targets live: %w", err)
	}
	// Read before anything listens, so a damaged file stops the start instead
	// of serving an install whose password has gone missing.
	box, err := o.openBox(*configPath)
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stop()

	ui, err := webui.Files()
	if err != nil {
		return fmt.Errorf("read the built interface: %w", err)
	}
	gate := web.NewStartGate(ui, webui.Placeholder)
	httpServer := newHTTPServer((&web.Server{}).Guard(gate))
	defer httpServer.Close()
	errs := make(chan error, 1)
	serve := func(listener net.Listener) {
		if err := httpServer.Serve(listener); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errs <- err
		}
	}
	listen := func() (net.Listener, error) {
		listener, err := net.Listen("tcp", *addr)
		if err != nil {
			return nil, fmt.Errorf("listen on %s: %w", *addr, err)
		}
		if addrFile != "" {
			if err := writeAddr(addrFile, listener.Addr().String()); err != nil {
				_ = listener.Close()
				return nil, err
			}
		}
		return listener, nil
	}
	// Nothing below can start on files it cannot read, so the interface comes
	// up first and asks for what opens them.
	var listener net.Listener
	ask := func(secret web.StartSecret, why string) error {
		given := gate.Ask(secret)
		if listener == nil {
			if listener, err = listen(); err != nil {
				return err
			}
			go serve(listener)
		}
		logf(why, listener.Addr())
		select {
		case <-given:
			return nil
		case err := <-errs:
			return err
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	err = openFiles(box, *configPath, ask)
	if ctx.Err() != nil {
		return nil
	}
	if err != nil {
		return err
	}
	key := box.Key()
	asked := listener != nil
	if err := remotes.Readable(); err != nil {
		return err
	}
	linkTargets(filepath.Dir(*configPath))
	linkAppDocs(filepath.Dir(*configPath))
	if socket := os.Getenv(envMediaSocket); socket != "" {
		mediastore.UseSocket(socket)
	}
	cfg, err := o.load(ctx, box, *configPath)
	if err != nil {
		return err
	}
	cfg = cfg.StateByID(logf)
	proxies, bad := web.TrustedProxies()
	for _, entry := range bad {
		logf("%s: %q is neither an address nor a range, so it is ignored", web.TrustedProxiesEnv, entry)
	}
	signIn, err := security.OpenSignIn(security.SignIn{
		ConfigPath:   *configPath,
		Key:          key,
		PasswordHash: strings.TrimSpace(os.Getenv(web.PasswordHashEnv)),
		Public:       os.Getenv(security.PublicEnv),
		Proxies:      proxies,
		Logf:         logf,
		CodeLog:      os.Stdout,
		Password:     box.SetPassword,
		Removed:      box.RemovePassword,
		Codes:        box,
	})
	if err != nil {
		return err
	}
	defer signIn.Close()
	cfg, hist, err := openHistory(ctx, cfg, logf)
	if err != nil {
		return err
	}
	defer hist.Close()
	// Closed ahead of the history, so the lines still waiting are written.
	system := systemlog.New(hist)
	defer system.Close()
	system.CatchRclone()

	runner := daemon.New(cfg, hist, logf)
	runner.SetSystemLog(system)

	// Receives the phone's reports about battery and metered connections. The
	// container never gets one, which costs nothing.
	held := hold.New()
	deployed := deployment()
	// A container on an internal network has no route to the internet and
	// still reaches its servers, so only the phone asks for one.
	if deployed == "phone" {
		held.CheckRoutes(hold.Routed)
		held.WatchForSleep(ctx)
	}
	runner.SetCondition(held.Condition())
	o.holdRuns(runner, *configPath)
	switch {
	case *noStartRuns:
		runner.SkipStartRuns()
	case deployed == "phone":
		runner.HoldStartRuns(held.Reported())
	}
	if deployed == "phone" {
		runner.RetryOutOfReachAtWakeUps()
	}
	if file := os.Getenv(accessVar); file != "" {
		runner.SetAccess(fileAccess(file))
	}

	paired, err := pairing.Open(filepath.Dir(*configPath), key)
	if err != nil {
		return err
	}

	// The tunnel lives in this process, so the phone gets it as well: it needs
	// no tun device, and the system's own VPN would carry every other app too.
	tunnel, err := vpnconn.New(vpnconn.Options{Dir: filepath.Dir(*configPath), Key: key, Logf: logf})
	if err != nil {
		return err
	}
	defer tunnel.Close()
	runner.SetVPN(tunnel)
	runner.SetWifi(held.Wifi)
	box.Serve(runner)
	defer box.Wait()
	// The phone has no sign-in, and its password belongs to none of the
	// accounts.
	if deployed != "phone" {
		if err := box.DropFormer(func(account string) bool {
			_, err := signIn.Account(ctx, account)
			return !errors.Is(err, signin.ErrNotFound)
		}); err != nil {
			logf("a password from before the sign-in was reset still opens the backups, the next start tries again: %v", err)
		}
	}

	server := &web.Server{
		History:     hist,
		Runner:      runner,
		UI:          ui,
		Placeholder: webui.Placeholder,
		Hold:        held,
		SignIn:      signIn,
		Key:         key,
		Box:         box,
		Log:         logf,
		SystemLog:   system,
		Pairing:     paired,
		VPN:         tunnel,
		Deployment:  deployed,
	}

	if !asked {
		if listener, err = listen(); err != nil {
			return err
		}
	}
	// A server on the network takes the group's calls at its interface. The
	// phone's interface answers only the app, so the others of its group get
	// a port of their own once it is in one.
	if url := direct.URL(listener.Addr()); url != "" {
		network := direct.Announce()
		defer network.Close()
		server.LAN, server.DirectURL, server.WideURL = network, url, direct.WideURL(listener.Addr())
	} else if deployed == "phone" {
		server.OpenRoute = direct.Open
	}
	boot.Banner()

	gate.Through(server.Handler())
	if !asked {
		go serve(listener)
	}

	// A job set to run at start goes off as soon as the scheduler does, and a
	// Paired device on one side needs the group by then.
	server.StartPairing()
	defer server.StopPairing()
	peerfs.Use(server.Peer)

	if !*noSchedule {
		go func() {
			if err := runner.Serve(ctx); err != nil {
				logf("the scheduler stopped: %v", err)
			}
		}()
	}
	go server.WatchReleases(ctx)

	boot.Ready(fmt.Sprintf("http://%s", listener.Addr()))

	var served error
	select {
	case served = <-errs:
	case <-ctx.Done():
	}

	// The runs first: their records are what a container's short notice
	// before the kill is worth spending on.
	stopping, cancelStop := context.WithTimeout(context.Background(), shutdownGrace)
	defer cancelStop()
	runner.StopAll(stopping)
	if served != nil {
		return served
	}
	shutdown, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	return httpServer.Shutdown(shutdown)
}

// writeAddr leaves addr in file, which the app reads while it is written.
func writeAddr(file, addr string) error {
	fresh := file + ".new"
	err := os.WriteFile(fresh, []byte(addr), 0o600)
	if err == nil {
		err = os.Rename(fresh, file)
	}
	if err != nil {
		return fmt.Errorf("write down where the engine listens: %w", err)
	}
	return nil
}

// openFiles asks for what the engine needs before it can read its files: the
// password of an install that was moved, and of a locked rclone configuration.
func openFiles(box *lockbox.Box, configPath string, ask func(secret web.StartSecret, why string) error) error {
	if box.Locked() {
		if err := ask(web.StartSecret{For: "key", Open: box.Unlock, Wrong: sealedkey.ErrWrong},
			"this configuration comes from another machine. Type its password or a recovery code once at http://%s"); err != nil {
			return err
		}
	}
	targets := remotes.PasswordBeside(configPath, box.Key())
	if !targets.Waiting() {
		return nil
	}
	return ask(web.StartSecret{For: "targets", Open: targets.Open, Wrong: remotes.ErrWrongPassword},
		"the rclone configuration is locked with a password. Type it once at http://%s, or set RCLONE_CONFIG_PASS")
}

func newHTTPServer(handler http.Handler) *http.Server {
	// Shutdown waits for every handler to return but cancels none of them,
	// so the events stream would hold it until its timeout.
	requests, cancel := context.WithCancel(context.Background())
	server := &http.Server{
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		// No write timeout: the events endpoint is a stream that stays open for
		// as long as somebody is watching, and a write deadline would cut it.
		BaseContext: func(net.Listener) context.Context { return requests },
	}
	server.RegisterOnShutdown(cancel)
	return server
}

// shutdownGrace is how long a shutdown waits for a stopped run to record
// itself. Docker allows ten seconds before it kills; a run that takes longer
// is recorded as interrupted at the next start.
const shutdownGrace = 8 * time.Second

// starterConfig is what a first run writes when there is no configuration yet:
// no jobs, so a new installation does nothing until one is set up.
const starterConfig = `{
  "jobs": []
}
`

func writeStarterConfig(path string) error {
	if _, err := os.Stat(path); err == nil {
		return nil
	} else if !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("look for %s: %w", path, err)
	}
	if dir := filepath.Dir(path); dir != "" && dir != "." {
		if err := newFolder(dir); err != nil {
			return fmt.Errorf("create %s: %w", dir, err)
		}
	}
	if err := os.WriteFile(path, []byte(starterConfig), job.FileMode()); err != nil {
		return fmt.Errorf("write a starter configuration to %s: %w", path, err)
	}
	logf("no configuration found, wrote a starter one to %s", path)
	return nil
}

// deployment is what this instance tells the others of its group it is. The
// phone app starts this same command, built for linux, and is the only one
// that hands it an app token.
func deployment() string {
	if runtime.GOOS == "android" || os.Getenv(web.AppTokenEnv) != "" {
		return "phone"
	}
	if container.Inside() {
		return "container"
	}
	return "server"
}
