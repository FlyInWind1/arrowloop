// Package web serves the interface and the API behind it. The API exposes what
// the engine decides rather than deciding anything of its own.
package web

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	kitfortress "github.com/junkerderprovinz/parleyport/kit/fortress"
	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/hostpath"
	"github.com/junkerderprovinz/parleyport/kit/lan"
	"github.com/junkerderprovinz/parleyport/kit/relay"
	"github.com/junkerderprovinz/parleyport/kit/signin"
	"github.com/junkerderprovinz/parleyport/kit/status"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/direct"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/hold"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/lockbox"
	"github.com/junkerderprovinz/arrowloop/internal/notify"
	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
	"github.com/junkerderprovinz/arrowloop/internal/shares"
	"github.com/junkerderprovinz/arrowloop/internal/systemlog"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
	"github.com/junkerderprovinz/arrowloop/internal/wifi"
)

// Server answers the browser. It holds no configuration of its own: the runner
// owns the one copy.
type Server struct {
	History *history.DB
	Runner  *daemon.Runner

	// Mounts reads the mount table that maps host folders into this
	// container; nil reads this process's own.
	Mounts func() (hostpath.Table, error)

	// UI is the built interface. A nil filesystem serves the API only.
	UI fs.FS

	// Placeholder is the page served when UI carries no index.html, as in a
	// binary built without the frontend.
	Placeholder []byte

	// Window is set only by the desktop shell. A nil store leaves the window
	// routes unregistered, which tells the interface there is no window.
	Window *deskset.Store

	// HoldsOnPower says the desktop app can tell a battery and a metered
	// connection, so its window offers to wait for a better one.
	HoldsOnPower bool

	// Shadow is the Windows desktop app's "always allow" setting for shadow
	// copies; nil leaves it out.
	Shadow ShadowSwitch

	// OpenWindow brings the main window forward. Only the desktop shell sets
	// it, for the small window at the tray icon.
	OpenWindow func()

	// Updates is the desktop app's own update, which the Version card shows
	// and starts. Only the desktop shell sets it.
	Updates Updates

	// Installer is the version of the installer this build ships with, for
	// the Components card. Empty where the build has none.
	Installer string

	// SystemAccent reads the desktop's accent colour as "#RRGGBB", or "" where
	// the system names none. Only the desktop shell sets it, and the window's
	// page asks again whenever the window comes to the front.
	SystemAccent func() string

	// Hold carries a reason, reported by the device the engine runs on, to stop
	// automatic runs. Only the phone sets it, knowing whether it is charging
	// and whether the connection is metered. A nil store leaves the routes
	// unregistered.
	Hold *hold.Store

	// Wifi names the wifi this machine is on. Only the desktop app sets it, on
	// a machine with a wifi adapter. Nil leaves the routes unregistered.
	Wifi wifi.Reader

	// SignIn is the kit's sign-in on signin.json: password, two-factor,
	// passkeys, sessions, API tokens and sign-in services. Without it nobody
	// signs in and everything is open, which is how the desktop window runs:
	// nobody else can reach it.
	SignIn *signin.Auth

	// Key is the install's key, from Box. A server without one draws a key for
	// its own lifetime.
	Key []byte
	// Box is what opens Key. Nil leaves its routes out.
	Box *lockbox.Box

	// Log reports what a status code cannot, such as a setting that saved but
	// could not be applied to the running process. Nil means silence.
	Log func(format string, args ...any)

	// SystemLog is where the errors of the fortress and the group are noted;
	// nil notes nothing.
	SystemLog *systemlog.Log

	// CodeLog is where a password reset code is written, apart from Log so it
	// can stand as a block of its own between the timestamped lines. Nil means
	// stdout, which for a container is its log.
	CodeLog io.Writer

	// Releases is the GitHub API the update check asks for the newest
	// release. Empty means api.github.com.
	Releases string

	// ReleaseLook is how often WatchReleases looks whether its daily check is
	// due, so the switch takes effect soon after it is turned on. Zero means
	// an hour.
	ReleaseLook time.Duration

	// newRelease is the newer release the last check found, and checkedAt
	// when that check ran.
	newReleaseMu sync.Mutex
	newRelease   string
	checkedAt    time.Time

	// Pairing keeps the phrase's secret, this instance's member key, the relay
	// it dials and who is in its group. Without it the pairing routes are
	// unregistered.
	Pairing *pairing.Store

	// LAN is where the instances of the group on this network find each
	// other, started by the caller; nil leaves them to the relay. DirectURL is
	// where the others on the network reach this instance, "" where nothing
	// does until a browser shows the address, and WideURL where those beyond
	// it do, such as over Yggdrasil.
	LAN       *lan.Service
	DirectURL string
	WideURL   string
	// OpenRoute, for an app whose interface answers only itself, opens a port
	// of its own on the network for the group's direct calls. It runs the
	// first time the instance is in a group, so one that never pairs listens
	// on nothing, and the route stays open until StopPairing.
	OpenRoute func(http.Handler) (*direct.Route, error)
	// Ports are where the instances of the group listen, for an address the
	// group remembers; empty means direct.Ports.
	Ports []int

	// VPN brings the tunnel up for the jobs that go through it; nil where the
	// engine has none, as on a phone.
	VPN *vpnconn.Manager

	// Deployment is what this instance tells the others of its group it is:
	// "container", "server", "desktop" or "phone".
	Deployment string

	// groupMu keeps two openings of the group apart, liveMu guards live, the
	// group in use, and liveGen, which counts the groups opened. memberMu
	// keeps two mints of a member key apart, and groupOnce builds group, what
	// another member may call here.
	groupMu sync.Mutex
	// stopped is set between StopPairing and StartPairing, guarded by
	// groupMu, so a phrase handed over just before stopping opens nothing.
	stopped bool
	liveMu  sync.Mutex
	live    *group.Group
	liveGen uint64
	// route is what OpenRoute opened, guarded by liveMu.
	route *direct.Route
	// fort is the fortress this instance is in and fortLAN where it announces
	// itself there, both nil outside one, and changing is set while this
	// instance changes the fortress phrase itself. movers is the pairing on
	// the app's own phrase while its instances move into the fortress. All
	// four are guarded by liveMu. moveStop ends the move of the instances
	// that were away, and forget opens the fortress again once the phrase
	// before the last change is due to go; groupMu guards both.
	fort      *kitfortress.Fortress
	fortLAN   *lan.Service
	changing  bool
	movers    *group.Group
	moveStop  context.CancelFunc
	moving    sync.WaitGroup
	forget    *time.Timer
	memberMu  sync.Mutex
	groupOnce sync.Once
	group     http.Handler

	// toldRelay is the relay each member heard from this instance, guarded by
	// toldMu, and telling holds the rounds in which it is passed on.
	toldMu    sync.Mutex
	toldRelay map[string]relayWord
	telling   rounds

	changeKeys changeKeys

	// watchers are told when the group changes; see WatchGroup.
	watchMu  sync.Mutex
	watchers map[chan struct{}]struct{}

	// servedOnce builds served, the relay this instance runs for its group
	// while the owner has it switched on.
	servedOnce sync.Once
	served     *relay.Server

	// sharedOnce builds shared, which serves the shared folders to the
	// other instances.
	sharedOnce sync.Once
	shared     *shares.Server

	// browserOnce builds browser, the interface as a browser reaches it,
	// which the members of the fortress open. tails keeps the end of each
	// member's log the status window showed.
	browserOnce sync.Once
	browser     http.Handler
	tailsMu     sync.Mutex
	tails       map[string]*logTail

	// remote keeps what the windows this instance opens on the others need,
	// and feeds the event streams of the windows they open here. remoteOnce
	// builds remoteMux, the interface as such a window reaches it.
	remote     remoteOpener
	feeds      remoteFeeds
	remoteOnce sync.Once
	remoteMux  http.Handler

	// hosts is what the notice about unknown host names goes by.
	hosts hostNotes

	// systemOnce guards system, which hostSystem works out on first ask.
	systemOnce sync.Once
	system     string

	// saving keeps two writes to the configuration apart. Each one reads the
	// file, edits it and writes it back, so two at once would lose one edit.
	saving sync.Mutex
}

// logf is Log with the nil check in one place.
func (s *Server) logf(format string, args ...any) {
	if s.Log != nil {
		s.Log(format, args...)
	}
}

// Handler builds the routes behind the sign-in, with the fortress's pages
// beside them.
func (s *Server) Handler() http.Handler {
	mux := s.routes()
	// Protect passes everything straight through while nobody can sign in.
	// The pages the fortress opens check their ticket, outside it.
	var protected http.Handler = s.Protect(mux)
	var opened http.Handler = http.HandlerFunc(s.serveOpened)
	if s.SignIn != nil {
		protected, opened = s.SignIn.Guard(protected), s.SignIn.Guard(opened)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if _, ok := kitfortress.Opened(r); ok {
			if closedToOpened(r.Method, r.URL.Path) {
				refuseClosed(w, r)
				return
			}
			// The fortress hands an opened page's requests over without the
			// browser's headers, from a jar of their own, after checking the
			// page's ticket. The sign-in would take one for another site's.
			r = r.Clone(r.Context())
			r.Header.Set("Sec-Fetch-Site", "same-origin")
		}
		if openedPath(r.URL.Path) {
			opened.ServeHTTP(w, r)
			return
		}
		if windowPath(r.URL.Path) {
			s.serveRemote(w, r)
			return
		}
		if fromWindow(r) && changes(r.Method) {
			refuseWindow(w)
			return
		}
		protected.ServeHTTP(w, r)
	})
}

// routes is every address the interface answers, before anybody is asked to
// sign in.
func (s *Server) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/jobs", s.listJobs)
	mux.HandleFunc("GET /api/working", s.listWorking)
	mux.HandleFunc("POST /api/jobs", s.createJob)
	mux.HandleFunc("GET /api/jobs/{name}/plan", s.previewJob)
	mux.HandleFunc("POST /api/jobs/{name}/run", s.runJob)
	mux.HandleFunc("POST /api/groups/{id}/run", s.runGroup)
	mux.HandleFunc("POST /api/jobs/{name}/stop", s.stopJob)
	mux.HandleFunc("POST /api/jobs/{name}/check", s.checkJob)
	mux.HandleFunc("GET /api/jobs/{name}/verify", s.verifyJob)
	mux.HandleFunc("GET /api/jobs/{name}/file-check", s.readFileCheck)
	mux.HandleFunc("GET /api/jobs/{name}/duplicates/{side}", s.findDuplicates)
	mux.HandleFunc("GET /api/jobs/{name}/trash/{side}", s.listTrash)
	mux.HandleFunc("POST /api/jobs/{name}/trash/{side}/restore", s.restoreTrash)
	mux.HandleFunc("POST /api/jobs/{name}/trash/{side}/prune", s.pruneTrash)
	mux.HandleFunc("POST /api/jobs/{name}/trash/{side}/delete", s.deleteTrash)
	mux.HandleFunc("POST /api/jobs/{name}/trash/{side}/empty", s.emptyTrash)
	mux.HandleFunc("GET /api/trash", s.listAllTrash)
	mux.HandleFunc("GET /api/conflicts", s.listConflicts)
	mux.HandleFunc("POST /api/jobs/{name}/conflicts", s.decideConflicts)
	mux.HandleFunc("GET /api/jobs/{name}/conflicts/compare", s.compareConflict)
	mux.HandleFunc("GET /api/anomalies", s.listAnomalies)
	mux.HandleFunc("GET /api/anomalies/learning", s.listLearning)
	mux.HandleFunc("POST /api/anomalies/{id}/acknowledge", s.acknowledgeAnomaly)
	mux.HandleFunc("POST /api/anomalies/{id}/{answer}", s.answerAnomaly)
	mux.HandleFunc("GET /api/jobs/{name}/versions/{side}", s.listVersions)
	mux.HandleFunc("POST /api/jobs/{name}/versions/{side}/restore", s.restoreVersion)
	mux.HandleFunc("GET /api/history", s.listHistory)
	mux.HandleFunc("GET /api/history/latest", s.latestRuns)
	mux.HandleFunc("GET /api/history/{id}/entries", s.runEntries)
	mux.HandleFunc("GET /api/history/{id}/summary", s.runSummary)
	mux.HandleFunc("GET /api/log", s.fileLog)
	mux.HandleFunc("GET /api/jobs/{name}/touches", s.jobTouches)
	mux.HandleFunc("GET /api/history/stats", s.historyStats)
	mux.HandleFunc("POST /api/history/prune", s.pruneHistory)
	mux.HandleFunc("GET /api/system-log", s.systemLog)
	mux.HandleFunc("GET /api/events", s.events)
	mux.HandleFunc("GET /api/config", s.readConfig)
	mux.HandleFunc("PUT /api/config", s.writeConfig)
	mux.HandleFunc("PUT /api/jobs/order", s.writeJobOrder)
	mux.HandleFunc("PUT /api/groups", s.writeGroups)
	mux.HandleFunc("GET /api/settings", s.readSettings)
	mux.HandleFunc("PUT /api/settings", s.writeSettings)
	mux.HandleFunc("POST /api/bwlimit", s.liveBwLimit)
	mux.HandleFunc("GET /api/lists/{name}", s.readList)
	mux.HandleFunc("PUT /api/lists/{name}", s.writeList)
	mux.HandleFunc("POST /api/notify/test", s.testNotify)
	mux.HandleFunc("POST /api/key/backup", s.downloadBackup)
	if s.Box != nil {
		mux.HandleFunc("GET /api/key", s.readKey)
		mux.HandleFunc("PUT /api/key/password", s.writeAppPassword)
		mux.HandleFunc("POST /api/key/codes", s.newRecoveryCodes)
	}
	if s.VPN != nil {
		s.vpnRoutes(mux)
	}
	if s.asksNames() {
		s.hostRoutes(mux)
	}
	mux.HandleFunc("GET /api/config/raw", s.readRawConfig)
	mux.HandleFunc("PUT /api/config/raw", s.replaceConfig)
	mux.HandleFunc("POST /api/config/restore", s.restoreBackup)
	mux.HandleFunc("GET /api/config/waiting", s.readWaitingBackup)
	mux.HandleFunc("POST /api/config/waiting", s.restoreWaitingBackup)
	mux.HandleFunc("DELETE /api/config/waiting", s.dropWaitingBackup)
	mux.HandleFunc("GET /api/config/backups", s.listBackups)
	mux.HandleFunc("GET /api/config/backups/{name}", s.readBackup)
	mux.HandleFunc("POST /api/import/check", s.checkImport)
	mux.HandleFunc("POST /api/import", s.applyImport)
	mux.HandleFunc("DELETE /api/jobs/{name}/state", s.forgetJobState)

	mux.HandleFunc("GET /api/volumes", s.listVolumes)
	mux.HandleFunc("GET /api/volumes/candidates", s.volumeCandidates)
	mux.HandleFunc("POST /api/volumes", s.markVolume)
	mux.HandleFunc("DELETE /api/volumes/{id}", s.forgetVolume)

	mux.HandleFunc("GET /api/browse", s.browse)
	mux.HandleFunc("POST /api/browse/mkdir", s.makeDir)
	mux.HandleFunc("GET /api/shares", s.listSharesHandler)
	mux.HandleFunc("GET /api/capabilities", s.capabilities)
	mux.HandleFunc("GET /api/versions", s.versions)
	mux.HandleFunc("GET /api/release-notes", s.releaseNotes)
	mux.HandleFunc("POST /api/update-check", s.checkUpdate)
	mux.HandleFunc("GET /api/diagnostics", s.diagnostics)
	mux.HandleFunc("POST /api/diagnostics/scrub", s.scrubLogs)

	// The routes an unauthenticated caller may reach are listed in
	// needsSession; the sign-in's own decide for themselves.
	if s.SignIn != nil {
		s.signInRoutes(mux)
	}

	if s.Window != nil {
		mux.HandleFunc("GET /api/window", s.readWindow)
		mux.HandleFunc("PUT /api/window", s.writeWindow)
		mux.HandleFunc("PUT /api/window/paused", s.writePaused)
		mux.HandleFunc("PUT /api/window/words", s.writeWords)
		mux.HandleFunc("PUT /api/window/zoom", s.writeZoom)
	}
	if s.OpenWindow != nil {
		mux.HandleFunc("POST /api/window/open", s.openWindow)
	}
	if s.SystemAccent != nil {
		mux.HandleFunc("GET /api/window/accent", s.readAccent)
	}
	if s.Updates != nil {
		mux.HandleFunc("GET /api/window/update", s.readUpdate)
		mux.HandleFunc("POST /api/window/update", s.startUpdate)
		mux.HandleFunc("POST /api/window/restart", s.restart)
	}

	if s.Hold != nil {
		mux.HandleFunc("GET /api/device", s.readDevice)
		mux.HandleFunc("PUT /api/device", s.writeDevice)
	}

	if s.Wifi != nil {
		mux.HandleFunc("GET /api/wifi", s.readWifi)
		mux.HandleFunc("POST /api/wifi/access", s.askForWifi)
	}

	// A phone's wake-up runs whatever the schedule says is due.
	mux.HandleFunc("POST /api/run-due", s.runDue)
	mux.HandleFunc("GET /api/check-due", s.checkDue)
	mux.HandleFunc("POST /api/check-due", s.runCheckDue)

	if s.Pairing != nil {
		s.pairingRoutes(mux)
		s.fortressRoutes(mux)
		// Open, like the relay socket: the group checks every call against
		// the phrase's keys before it reads the body.
		mux.HandleFunc("POST /api/group/call", s.serveDirect)
		s.remoteRoutes(mux)
	}

	// The status and the log every app of a fortress answers with. A
	// dashboard reads them with an API token; see statusOpens.
	fortress := status.Handler(fortressSource{s}, s.statusOpens)
	mux.Handle("/api/fortress/v1/status", fortress)
	mux.Handle("/api/fortress/v1/log", fortress)

	mux.HandleFunc("GET /api/remotes", s.listRemotes)
	mux.HandleFunc("POST /api/remotes", s.addRemote)
	mux.HandleFunc("PUT /api/remotes/{name}", s.saveRemote)
	mux.HandleFunc("DELETE /api/remotes/{name}", s.deleteRemote)
	mux.HandleFunc("POST /api/remotes/{name}/check", s.checkRemote)
	// Settings that are not saved yet, so a form can check them first.
	mux.HandleFunc("POST /api/remotes-check", s.tryRemote)
	mux.HandleFunc("GET /api/remotes/{name}/about", s.aboutRemote)

	// Otherwise the interface's fallback would answer an unknown API path
	// with its HTML and a 200, telling a client that probes for a feature
	// that it exists.
	mux.HandleFunc("/api/", func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusNotFound, fmt.Errorf("no such address: %s", r.URL.Path))
	})

	if s.UI != nil {
		mux.Handle("/", spa{fs: s.UI, placeholder: s.Placeholder, assets: &assets{}})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if hasDots(r.URL.Path) {
			writeError(w, http.StatusBadRequest, errors.New("an address cannot have . or .. between its slashes"))
			return
		}
		mux.ServeHTTP(w, r)
	})
}

// hasDots reports whether a decoded path has a . or .. that cleaning resolves.
// The mux matches the path as it was sent and the checks before it the cleaned
// one, so for such a path they would decide about different routes.
func hasDots(p string) bool {
	for element := range strings.SplitSeq(p, "/") {
		if element == "." || element == ".." {
			return true
		}
	}
	return false
}

// jobView is one row of the job list.
type jobView struct {
	// ID is what a client asks for the job by, since it stays through a
	// rename. An older engine sends none, and its jobs are asked for by name.
	ID        string `json:"id,omitempty"`
	Name      string `json:"name"`
	Left      string `json:"left"`
	Right     string `json:"right"`
	Direction string `json:"direction"`
	Schedule  string `json:"schedule"`
	// Watch, because a watching job writes the same schedule as one that only
	// keeps to the clock.
	Watch    bool `json:"watch"`
	Disabled bool `json:"disabled"`
	Running  bool `json:"running"`
	// Queued is a running job that still waits for another run to finish,
	// so it has not read either side yet.
	Queued      bool    `json:"queued"`
	LastSuccess *string `json:"lastSuccess"`
	// NextRun is when the schedule next reaches this job; see nextRun. It is a
	// due time, and a condition such as mains power may still hold the run.
	NextRun *string `json:"nextRun,omitempty"`
	// Away is since when the job has waited for a drive or a folder that is
	// not there. It runs by itself once that is back.
	Away *string `json:"away,omitempty"`
	// Held is which of the job's network settings keeps its next run waiting
	// on the network this machine is on.
	Held job.NetworkHold `json:"held,omitempty"`
	// MinAgeDays is how old a file has to be before a one-way job sends it.
	MinAgeDays int `json:"minAgeDays,omitempty"`
	// IncludesNothing is a job whose shared include lists are all empty, so
	// it takes no files until one of them gets a pattern.
	IncludesNothing bool `json:"includesNothing,omitempty"`
	// NoTrash is a job whose deletions are final, the other version of a
	// decided conflict included.
	NoTrash bool `json:"noTrash,omitempty"`
	// Recent is the job's last stored runs, newest first, for the strip a job
	// list draws beside each name.
	Recent []history.Run `json:"recent"`
	// VPN is the tunnel of the built-in VPN the job's runs go through.
	VPN job.VPNTunnel `json:"vpn,omitempty"`
	// Check is what the engine's own checks of the job's files came to.
	Check *daemon.Check `json:"check,omitempty"`
}

// recentRuns is how many runs a job list shows per job.
const recentRuns = 14

// nextRun is when the schedule will next reach this job. It is computed with
// the same Next the scheduler uses, so it needs no live scheduler. A job with
// no schedule, a paused job, any job while automatic runs are paused and an
// expression that does not parse have no next run; a watching job still has
// its scheduled time.
func nextRun(cfg *job.Config, j job.Job, last, now time.Time) (time.Time, bool) {
	if !cfg.RunsOnItsOwn(j) || strings.TrimSpace(j.Schedule) == "" {
		return time.Time{}, false
	}
	parsed, err := job.ScheduleFrom(j.Schedule, last)
	if err != nil {
		return time.Time{}, false
	}
	return parsed.Next(now), true
}

// directionName is the name the interface keys off, which is the same spelling
// the configuration file accepts.
func directionName(d plan.Direction) string {
	switch d {
	case plan.LeftToRight:
		return "leftToRight"
	case plan.RightToLeft:
		return "rightToLeft"
	default:
		return "both"
	}
}

func (s *Server) listJobs(w http.ResponseWriter, r *http.Request) {
	running, queued := s.Runner.Running(), s.Runner.Queued()
	cfg := s.Runner.Config()
	// The strips are a nicety, so a failed read leaves them empty rather than
	// failing the whole list.
	keys := make([]string, len(cfg.Jobs))
	for i, j := range cfg.Jobs {
		keys[i] = j.Key()
	}
	recent, _ := s.History.EachRecent(r.Context(), keys, recentRuns)
	checks := s.Runner.Checks(r.Context())
	noLogin := seesNoLogin(r)
	out := make([]jobView, 0, len(cfg.Jobs))
	for _, j := range cfg.Jobs {
		key := j.Key()
		v := jobView{
			ID: j.ID, Name: j.Name, Left: j.Left, Right: j.Right, Watch: j.Watch,
			// Resolved, so an unset field and "both" look the same.
			Direction: directionName(plan.ParseDirection(j.Direction)),
			Schedule:  j.Schedule, Disabled: j.Disabled, Running: running[j.Name], Queued: queued[j.Name],
			Recent: recent[key], MinAgeDays: j.MinAgeDays, VPN: j.VPN,
			IncludesNothing: j.IncludesNothing(),
			NoTrash:         j.NoTrash,
		}
		if v.Recent == nil {
			v.Recent = []history.Run{}
		}
		if noLogin {
			v.Left, v.Right = scrub.WithoutParameters(v.Left), scrub.WithoutParameters(v.Right)
		}
		if when, ok, err := s.History.LastSuccess(r.Context(), key); err == nil && ok {
			stamp := when.UTC().Format(time.RFC3339)
			v.LastSuccess = &stamp
		}
		if c := checks[key]; c.Last != nil || c.Going != nil {
			v.Check = &c
		}
		last, _ := s.Runner.LastTurn(r.Context(), key)
		if when, ok := nextRun(cfg, j, last, time.Now()); ok {
			stamp := when.UTC().Format(time.RFC3339)
			v.NextRun = &stamp
		}
		if since, ok := s.Runner.WaitingFor(key); ok {
			stamp := since.UTC().Format(time.RFC3339)
			v.Away = &stamp
		}
		if v.NextRun != nil && j.LimitsNetwork() {
			switch {
			case s.Hold != nil:
				errors.As(s.Hold.Condition()(r.Context(), j), &v.Held)
			case s.Wifi != nil:
				errors.As(wifi.Condition(s.Wifi)(r.Context(), j), &v.Held)
			}
		}
		out = append(out, v)
	}
	writeJSON(w, http.StatusOK, out)
}

// actionView is one proposed change, in the words the screen shows.
type actionView struct {
	Path string `json:"path"`
	Kind string `json:"kind"`
	From string `json:"from,omitempty"`
	To   string `json:"to,omitempty"`

	// Side is where a move renames the file, which From and To leave out
	// because they hold the old and new name.
	Side string `json:"side,omitempty"`

	// Reason carries the code and its values, which the interface translates,
	// and the English sentence it falls back to for a code it does not know.
	Reason plan.Reason `json:"reason"`

	// Left and Right are what each side holds right now: for a conflict the
	// two versions to choose from, for a copy what is about to be replaced.
	Left  *sideView `json:"left,omitempty"`
	Right *sideView `json:"right,omitempty"`

	// Resolve names the side a conflict goes to without anybody choosing,
	// which a job that lets the newer version win plans for itself.
	Resolve string `json:"resolve,omitempty"`
}

type planView struct {
	Actions    []actionView `json:"actions"`
	Dirs       []actionView `json:"dirs"`
	Skipped    []skipView   `json:"skipped"`
	PassedOver []skipView   `json:"passedOver"`
	Unchanged  int          `json:"unchanged"`
	Agreed     int          `json:"agreed"`
	// Young counts the files a one-way job keeps until they are old enough.
	Young int `json:"young"`
	// ConfirmDeletes says a deletion in the list runs only once it is ticked.
	ConfirmDeletes bool `json:"confirmDeletes"`
}

// sideView is one side's version of a file: what it is called there, how big
// it is and when it changed.
type sideView struct {
	Path string `json:"path"`
	Size int64  `json:"size"`
	Mod  string `json:"mod"`
}

type skipView struct {
	Path   string      `json:"path"`
	Reason plan.Reason `json:"reason"`
}

func (s *Server) previewJob(w http.ResponseWriter, r *http.Request) {
	p, err := s.Runner.Preview(r.Context(), r.PathValue("name"))
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]any{"error": err.Error(), "failure": failure.OfError(err)})
		return
	}
	writeJSON(w, http.StatusOK, viewOf(p))
}

// sideOf renders what a side currently holds, or nothing when it holds nothing.
func sideOf(e *scan.Entry) *sideView {
	if e == nil {
		return nil
	}
	return &sideView{Path: e.Path, Size: e.Size, Mod: e.Mod.UTC().Format(time.RFC3339)}
}

func viewOf(p *plan.Plan) planView {
	out := planView{
		Actions:    make([]actionView, 0, len(p.Actions)),
		Dirs:       make([]actionView, 0, len(p.Dirs)),
		Skipped:    make([]skipView, 0, len(p.Skipped)),
		PassedOver: make([]skipView, 0, len(p.PassedOver)),
		Unchanged:  p.Unchanged,
		Agreed:     len(p.Agreed),
		Young:      p.Young,

		ConfirmDeletes: p.ConfirmDeletes,
	}
	for _, a := range p.Actions {
		// The same description a run compares the ticked rows with.
		shown := a.Show()
		v := actionView{Path: a.Path, Kind: shown.Kind, From: shown.From, To: shown.To, Reason: a.Reason}
		v.Left, v.Right = sideOf(a.LeftNow), sideOf(a.RightNow)
		if a.Kind == plan.Move {
			v.Side = a.Dst.String()
		}
		switch a.Resolve {
		case plan.KeepLeft:
			v.Resolve = "left"
		case plan.KeepRight:
			v.Resolve = "right"
		}
		out.Actions = append(out.Actions, v)
	}
	for _, d := range p.Dirs {
		if d.Kind == plan.RecordDir || d.DstPath == "" {
			continue
		}
		shown := d.Show()
		out.Dirs = append(out.Dirs, actionView{Path: d.Path, Kind: shown.Kind, To: shown.To, Reason: d.Reason})
	}
	for _, sk := range p.Skipped {
		out.Skipped = append(out.Skipped, skipView{Path: sk.Path, Reason: sk.Reason})
	}
	for _, sk := range p.PassedOver {
		out.PassedOver = append(out.PassedOver, skipView{Path: sk.Path, Reason: sk.Reason})
	}
	return out
}

// runRequest optionally narrows a run to the paths somebody ticked. An absent
// "only" means everything; a present, empty one means nothing, or unticking
// every row would run the whole plan.
type runRequest struct {
	Only *[]string `json:"only"`

	// Shown is what the preview said each ticked path would do, as it listed
	// the row. A path whose fresh action or file differs is left alone; an
	// absent entry is not checked.
	Shown map[string]plan.Shown `json:"shown"`

	// Resolve carries the decisions somebody made on the conflict rows, keyed
	// by path. An absent entry leaves the conflict as the plan has it.
	Resolve map[string]string `json:"resolve"`

	// Flip names the rows turned around, so the other side wins for them.
	Flip []string `json:"flip"`
}

// stopJob asks a run that is going right now to stop. The answer says whether
// there was anything to stop, so the interface can tell "stopped it" from "it
// had already finished". A run is stopped before the configuration is asked,
// because a job removed while it ran is no longer in it.
func (s *Server) stopJob(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if s.Runner.Cancel(name) {
		writeJSON(w, http.StatusOK, map[string]any{"stopped": true})
		return
	}
	if _, ok := s.Runner.Config().Find(name); !ok {
		writeError(w, http.StatusNotFound, fmt.Errorf("no job called %q", name))
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"stopped": false})
}

func (s *Server) runJob(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	// The run starts after the answer, so what stops it at once is told here.
	j, ok := s.Runner.Config().Find(name)
	if !ok {
		writeError(w, http.StatusNotFound, fmt.Errorf("no job called %q", name))
		return
	}
	if j.Left == "" || j.Right == "" {
		writeError(w, http.StatusConflict, fmt.Errorf("%w: %s", daemon.ErrHalfWritten, j.Name))
		return
	}

	var req runRequest
	if err := decodeIfAny(r, &req); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}

	// encoding/json decodes [] into a non-nil empty slice, so an empty
	// selection stays distinct from a missing field.
	var only []string
	if req.Only != nil {
		only = *req.Only
	}

	var resolve map[string]plan.Resolution
	if len(req.Resolve) > 0 {
		resolve = make(map[string]plan.Resolution, len(req.Resolve))
		for path, choice := range req.Resolve {
			resolve[path] = plan.ParseResolution(choice)
		}
	}

	// The run gets a context of its own, so navigating away does not cancel
	// a transfer in flight.
	go func() {
		// A failure is already in the run log and goes to the notifier.
		_, _ = s.Runner.RunChosen(context.Background(), name, only, req.Shown, resolve, req.Flip)
	}()
	writeJSON(w, http.StatusAccepted, map[string]string{"job": name, "status": "started"})
}

// decodeIfAny reads a body that may be missing. A webview sends one without
// its length, so only reading tells the two apart.
func decodeIfAny(r *http.Request, into any) error {
	if err := json.NewDecoder(r.Body).Decode(into); err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	return nil
}

func (s *Server) runGroup(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, ok := s.Runner.Config().FindGroup(id); !ok {
		writeError(w, http.StatusNotFound, fmt.Errorf("no group with the id %q", id))
		return
	}
	// The runs outlive the request, as a single job's run does.
	go func() {
		// Each failure is already in its run's log and goes to the notifier.
		_ = s.Runner.RunGroup(context.Background(), id)
	}()
	writeJSON(w, http.StatusAccepted, map[string]string{"group": id, "status": "started"})
}

// parseDay reads a plain date in the machine's own time zone. With end set it
// means the last instant of the day, so "until the 9th" includes the 9th.
func parseDay(raw string, end bool) time.Time {
	if raw == "" {
		return time.Time{}
	}
	day, err := time.ParseInLocation("2006-01-02", raw, time.Local)
	if err != nil {
		return time.Time{}
	}
	if end {
		return day.AddDate(0, 0, 1).Add(-time.Nanosecond)
	}
	return day
}

func (s *Server) listHistory(w http.ResponseWriter, r *http.Request) {
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	// An unknown value shows everything: a filter that goes wrong must show
	// too much, never an empty history.
	var show history.Show
	switch history.Show(r.URL.Query().Get("show")) {
	case history.ShowChanged:
		show = history.ShowChanged
	case history.ShowFailed:
		show = history.ShowFailed
	default:
		show = history.ShowAll
	}
	// Either end is optional, and a date that does not parse is ignored for
	// the same reason. Runs still going come only to a screen that asks.
	list := s.History.Between
	if r.URL.Query().Get("going") == "1" {
		list = s.History.Following
	}
	runs, err := list(r.Context(), s.historyKey(r.Context(), r.URL.Query().Get("job")), show,
		parseDay(r.URL.Query().Get("since"), false),
		parseDay(r.URL.Query().Get("until"), true),
		limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if runs == nil {
		runs = []history.Run{}
	}
	writeJSON(w, http.StatusOK, runs)
}

// historyKey is what the run log keeps the job a client asked for under. A
// client asks by id or by name, and for a job that is gone, by the name it
// had last.
func (s *Server) historyKey(ctx context.Context, ref string) string {
	if ref == "" {
		return ""
	}
	if j, ok := s.Runner.Config().Find(ref); ok {
		return j.Key()
	}
	if key, ok := s.History.Named(ctx, ref); ok {
		return key
	}
	return ref
}

// latestRuns answers every job's newest run and how many runs it started since
// `since`, an RFC 3339 time the screen sends as the start of its own day, since
// the engine may sit in another time zone.
func (s *Server) latestRuns(w http.ResponseWriter, r *http.Request) {
	var since time.Time
	if raw := r.URL.Query().Get("since"); raw != "" {
		t, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			writeError(w, http.StatusBadRequest, fmt.Errorf("not a time: %s", raw))
			return
		}
		since = t
	}
	latest, err := s.History.Latest(r.Context(), since)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if latest == nil {
		latest = []history.Latest{}
	}
	writeJSON(w, http.StatusOK, latest)
}

// jobTouches lists what one job did to individual files, newest first, across
// all of its runs.
func (s *Server) jobTouches(w http.ResponseWriter, r *http.Request) {
	limit := 50
	if raw := r.URL.Query().Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	touches, err := s.History.TouchesLike(r.Context(), s.historyKey(r.Context(), r.PathValue("name")), r.URL.Query().Get("q"), limit)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if touches == nil {
		touches = []history.Touch{}
	}
	writeJSON(w, http.StatusOK, touches)
}

// fileLog is the per-file log across every job, narrowed in the database by
// job, a fragment of a path and what happened.
func (s *Server) fileLog(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	limit := 100
	if raw := q.Get("limit"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil {
			limit = n
		}
	}
	// Empty pieces such as in kind=copy,,move are dropped; no entry has an
	// empty kind.
	var kinds []string
	for _, kind := range strings.Split(q.Get("kind"), ",") {
		if kind != "" {
			kinds = append(kinds, kind)
		}
	}
	touches, err := s.History.Log(r.Context(), history.Filter{
		Job:      s.historyKey(r.Context(), q.Get("job")),
		Contains: q.Get("q"),
		Kinds:    kinds,
		Limit:    limit,
	})
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if touches == nil {
		touches = []history.Touch{}
	}
	writeJSON(w, http.StatusOK, touches)
}

// runSummary is what one run did, split by the side each file landed on and
// counted by kind. It is counted where the run is kept, since runEntries may
// answer with only the newest lines.
func (s *Server) runSummary(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("not a run id: %s", r.PathValue("id")))
		return
	}
	tally, err := s.History.Summarise(r.Context(), id)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, tally)
}

// runEntries lists what one run did, path by path. It is fetched when a run is
// opened rather than sent with every run in the list. A limit keeps it to the
// newest files and the lines about the run, for a phone following a big run.
// Without one it is the whole run.
func (s *Server) runEntries(w http.ResponseWriter, r *http.Request) {
	id, err := strconv.ParseInt(r.PathValue("id"), 10, 64)
	if err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("not a run id: %s", r.PathValue("id")))
		return
	}
	var entries []history.Entry
	if limit, _ := strconv.Atoi(r.URL.Query().Get("limit")); limit > 0 {
		entries, err = s.History.Newest(r.Context(), id, limit)
	} else {
		entries, err = s.History.Entries(r.Context(), id)
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if entries == nil {
		entries = []history.Entry{}
	}
	writeJSON(w, http.StatusOK, entries)
}

// events streams what the runner is doing and when the group changes, so a
// screen can show a job going from waiting to running, or another instance
// arriving, without asking again every few seconds.
func (s *Server) events(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, errors.New("this server cannot stream"))
		return
	}
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache")
	w.Header().Set("Connection", "keep-alive")
	w.WriteHeader(http.StatusOK)
	flusher.Flush()

	ch, stop := s.Runner.Subscribe()
	defer stop()
	group, unwatch := s.WatchGroup()
	defer unwatch()

	// A comment line every twenty seconds keeps a proxy from closing the idle
	// stream.
	ping := time.NewTicker(20 * time.Second)
	defer ping.Stop()
	counts := s.stillCounts(r)
	check := time.NewTicker(signInCheck)
	defer check.Stop()

	for {
		select {
		case <-r.Context().Done():
			return
		case <-check.C:
			if _, unknown := s.unknownName(r); unknown || !counts() {
				return
			}
		case <-ping.C:
			fmt.Fprint(w, ": ping\n\n")
			flusher.Flush()
		case <-group:
			payload, _ := json.Marshal(daemon.Event{Phase: GroupChanged})
			fmt.Fprintf(w, "data: %s\n\n", payload)
			flusher.Flush()
		case ev, open := <-ch:
			if !open {
				return
			}
			payload, err := json.Marshal(ev)
			if err != nil {
				continue
			}
			fmt.Fprintf(w, "data: %s\n\n", payload)
			flusher.Flush()
		}
	}
}

func writeJSON(w http.ResponseWriter, code int, body any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(body)
}

func writeError(w http.ResponseWriter, code int, err error) {
	writeJSON(w, code, map[string]string{"error": err.Error()})
}

// spa serves the built interface. A path that is not a file gets index.html,
// since the interface routes in the browser, and a missing index.html gets the
// placeholder page, as in a binary built with a plain go build.
type spa struct {
	fs          fs.FS
	placeholder []byte

	// assets fingerprints each embedded file once; see assets.go.
	assets *assets
}

func (s spa) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	if path == "/" {
		path = "/index.html"
	}
	name := path[1:]

	// Inside a page from elsewhere a click meant for that page could land here.
	// A dashboard on the same machine, at a port of its own, may show it.
	host := (&url.URL{Host: r.Host}).Hostname()
	w.Header().Set("Content-Security-Policy", fmt.Sprintf("frame-ancestors 'self' http://%[1]s:* https://%[1]s:*", host))
	f, ok := s.open(name)
	if !ok {
		// A browser holding a stale index.html asks for a bundle that no
		// longer exists, and must get a 404 rather than HTML where it
		// expected a script.
		if isFingerprinted(name) {
			http.NotFound(w, r)
			return
		}
		index, ok := s.open("index.html")
		if !ok {
			s.explain(w)
			return
		}
		defer index.Close()
		serveIndex(w, r, index)
		return
	}
	defer f.Close()
	if name == "index.html" {
		serveIndex(w, r, f)
		return
	}
	info, found := s.assets.info(s.fs, name)
	setCacheHeaders(w, name, info, found)
	http.ServeContent(w, r, name, time.Time{}, f)
}

// open opens one file to serve. A folder opens without error on an embedded
// tree but cannot seek, so it counts as missing.
func (s spa) open(name string) (seekableFile, bool) {
	f, err := s.fs.Open(name)
	if err != nil {
		return nil, false
	}
	sf, ok := f.(seekableFile)
	if info, err := f.Stat(); !ok || err != nil || info.IsDir() {
		f.Close()
		return nil, false
	}
	return sf, true
}

func (s spa) explain(w http.ResponseWriter) {
	if len(s.placeholder) == 0 {
		http.Error(w, "this binary was built without the interface", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	// Not 404: the engine and the API work, and only a build step is missing.
	w.WriteHeader(http.StatusOK)
	w.Write(s.placeholder)
}

type seekableFile interface {
	fs.File
	io.Seeker
}

// readConfig hands the editor the jobs exactly as they stand in the file, not
// as the parsed struct sees them. A field this version does not understand
// survives being edited, and a relative path stays relative.
func (s *Server) readConfig(w http.ResponseWriter, r *http.Request) {
	jobs, err := s.Runner.Config().JobsAsMaps()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if jobs == nil {
		jobs = []map[string]any{}
	}
	if guestOf(r) == window {
		forOtherWindow(jobs)
	}
	groups := s.Runner.Config().Groups
	if groups == nil {
		groups = []job.Group{}
	}
	writeJSON(w, http.StatusOK, map[string]any{"jobs": jobs, "groups": groups})
}

// forOtherWindow leaves out of jobs what a window of another instance does
// not see.
func forOtherWindow(jobs []map[string]any) {
	for i := range jobs {
		jobs[i] = forOthers(jobs[i])
	}
}

// readRawConfig hands back the configuration file byte for byte, relative
// paths and all, unless it holds notification channels. Their secrets are
// placeholders, which a restore fills in again.
func (s *Server) readRawConfig(w http.ResponseWriter, r *http.Request) {
	cfg := s.Runner.Config()
	raw := cfg.Raw()
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if len(keysLike(doc, "notify")) > 0 {
		var err error
		if raw, err = json.MarshalIndent(withChannels(doc, cfg.Notify), "", "  "); err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	// A stale backup is worse than none.
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(raw)
}

// replaceConfig puts a whole saved configuration back. A backup locked with
// a password goes through restoreBackup, which takes the password too.
func (s *Server) replaceConfig(w http.ResponseWriter, r *http.Request) {
	// Four megabytes is far more than any real configuration.
	doc, err := io.ReadAll(io.LimitReader(r.Body, 4<<20))
	if err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	s.restore(w, doc, "")
}

// backUpFirst keeps the setup an import is about to change. A failed backup
// is logged by the runner and does not stop the import: a broken backup
// folder must not stand between somebody and a restore.
func (s *Server) backUpFirst() {
	_ = s.Runner.BackUp(time.Now())
}

// listBackups says where the automatic backups go, which are there and how
// the last one went.
func (s *Server) listBackups(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, s.Runner.Backups())
}

// readBackup hands back one automatic backup byte for byte, as readRawConfig
// does the file, for the import to put back.
func (s *Server) readBackup(w http.ResponseWriter, r *http.Request) {
	doc, err := autobackup.Read(s.Runner.Config().BackupDir(), r.PathValue("name"))
	if err != nil {
		writeError(w, http.StatusNotFound, fmt.Errorf("there is no automatic backup called %s", r.PathValue("name")))
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(doc)
}

// checkBackupFolder refuses a backup folder the engine cannot write to, so the
// mistake shows where it is made rather than as a failed backup a day later.
func checkBackupFolder(update map[string]any, current *job.Config) error {
	settings, _ := update["autoBackup"].(map[string]any)
	folder, _ := settings["folder"].(string)
	if folder == "" || folder == current.AutoBackup.Folder {
		return nil
	}
	if !filepath.IsAbs(folder) {
		folder = filepath.Join(current.Dir(), folder)
	}
	return autobackup.Writable(folder)
}

// readSettings hands back the file's top-level keys apart from the jobs, as a
// map so keys this build does not know survive a round trip, and the values a
// new job starts from.
func (s *Server) readSettings(w http.ResponseWriter, r *http.Request) {
	cfg, err := s.Runner.FreshConfig()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	settings, err := cfg.SettingsAsMap()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, settingsView(settings, cfg))
}

// newJobKey carries the values a new job starts from in the settings answer,
// listFilesKey the shared lists read from the lists folder, which only their
// files change, and listsFolderKey where that folder is. A page may send the
// whole answer back, so dropAnswerOnly takes them out again.
const (
	newJobKey      = "newJob"
	listFilesKey   = "listFiles"
	listsFolderKey = "listsFolder"
)

// dropAnswerOnly removes what the settings answer adds for a page and the
// configuration does not keep.
func dropAnswerOnly(settings map[string]any) {
	for _, name := range []string{newJobKey, listFilesKey, listsFolderKey} {
		for _, k := range keysLike(settings, name) {
			delete(settings, k)
		}
	}
}

// settingsView is the settings as a page reads them. A defaults block stays
// out even while a file that could not be written still has one.
func settingsView(settings map[string]any, cfg *job.Config) map[string]any {
	for _, k := range keysLike(settings, "defaults") {
		delete(settings, k)
	}
	settings = withChannels(settings, cfg.Notify)
	settings[newJobKey] = job.StartingValues()
	lists := cfg.FileLists()
	if lists == nil {
		lists = map[string][]string{}
	}
	settings[listFilesKey] = lists
	settings[listsFolderKey] = cfg.ListsDir()
	return settings
}

// withChannels puts the notification channels in place of the notify block,
// each secret replaced by notify.Placeholder, as a target's password is. The
// keys of the older shape stay in the file but never reach a page.
func withChannels(settings map[string]any, n job.Notify) map[string]any {
	for _, k := range keysLike(settings, "notify") {
		delete(settings, k)
	}
	settings["notify"] = map[string]any{"channels": notify.Redacted(n.Channels)}
	return settings
}

// sentChannels reads the channel list a page sent under notify.
func sentChannels(block any) ([]notify.Channel, error) {
	raw, err := json.Marshal(block)
	if err != nil {
		return nil, err
	}
	var sent struct {
		Channels []notify.Channel `json:"channels"`
	}
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&sent); err != nil {
		return nil, fmt.Errorf("read the notification channels: %w", err)
	}
	return sent.Channels, nil
}

// keepSecrets puts the stored secrets back where a settings update carries
// the placeholder for them, and keeps the rest of the stored notify block. The
// older keys in it stay until Load finds that the channels have changed.
func keepSecrets(update map[string]any, stored *job.Config) error {
	for _, k := range keysLike(update, "notify") {
		if update[k] == nil {
			continue
		}
		sent, err := sentChannels(update[k])
		if err != nil {
			return err
		}
		merged, err := notify.Merge(sent, stored.Notify.Channels)
		if err != nil {
			return err
		}
		block := map[string]any{}
		if settings, err := stored.SettingsAsMap(); err == nil {
			for _, old := range objects(settings, "notify") {
				block = old
			}
		}
		block["channels"] = merged
		update[k] = block
	}
	return nil
}

// testNotify sends a test message through one channel as the page shows it,
// saved or not, with the stored secrets where the page holds placeholders.
// A refusal is an answer, not an error status, as a target's check is. The
// address is the caller's choice, so a server's refusal is told by its code
// and status alone: what it wrote back could be any page on the network.
func (s *Server) testNotify(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Channel notify.Channel `json:"channel"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	merged, err := notify.Merge([]notify.Channel{body.Channel}, s.Runner.Config().Notify.Channels)
	if err != nil {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": "moved", "reason": err.Error()})
		return
	}
	res := daemon.SendTest(r.Context(), merged[0])
	if res.OK() {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true})
		return
	}
	reason := res.Code
	if res.Status != 0 {
		reason = fmt.Sprintf("the server answered %d %s", res.Status, http.StatusText(res.Status))
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": false, "code": res.Code, "status": res.Status, "reason": reason})
}

// keysLike lists the keys of m that spell name in any case, since Load reads
// a key whichever way it is written.
func keysLike(m map[string]any, name string) []string {
	var out []string
	for k := range m {
		if strings.EqualFold(k, name) {
			out = append(out, k)
		}
	}
	return out
}

// objects returns the objects m holds under name in any case.
func objects(m map[string]any, name string) []map[string]any {
	var out []map[string]any
	for _, k := range keysLike(m, name) {
		if o, ok := m[k].(map[string]any); ok {
			out = append(out, o)
		}
	}
	return out
}

// The codes a settings update is refused with, which the interface says in the
// reader's language.
const (
	secretMoved  = "secret-moved"
	historyTaken = "history-taken"
)

// writeSettings merges the keys it is given and reloads. A key the caller does
// not mention is kept; a setting is deleted by sending it empty.
func (s *Server) writeSettings(w http.ResponseWriter, r *http.Request) {
	var body map[string]any
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}

	dropAnswerOnly(body)

	s.saving.Lock()
	defer s.saving.Unlock()
	if fromGuest(r) {
		cfg, err := s.Runner.FreshConfig()
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		stored, err := cfg.SettingsAsMap()
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		if changesDoors(body, stored) {
			refuseClosed(w, r)
			return
		}
	}
	current := s.Runner.Config()
	if err := keepSecrets(body, current); errors.Is(err, notify.ErrMoved) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error(), "code": secretMoved})
		return
	} else if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	if err := checkBackupFolder(body, current); err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	if file := takenHistory(body, current); file != "" {
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error":  "the history cannot go into " + file + ", which is another file. Give it a name of its own that ends in .db",
			"code":   historyTaken,
			"values": map[string]string{"path": file},
		})
		return
	}
	next, err := current.SaveSettings(body)
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	s.Runner.Reload(next)
	settings, err := next.SettingsAsMap()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, settingsView(settings, next))
}

// readList hands back one list from the lists folder as its file reads, so a
// page edits the comments and blank lines along with the patterns.
func (s *Server) readList(w http.ResponseWriter, r *http.Request) {
	cfg, err := s.Runner.FreshConfig()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	name := r.PathValue("name")
	text, err := cfg.ListText(name)
	if err != nil {
		refuseList(w, err)
		return
	}
	file, _ := cfg.ListFile(name)
	writeJSON(w, http.StatusOK, map[string]string{"name": name, "text": text, "file": file})
}

// listLine is the code of a refused list, with the line it stopped at among
// its values, so a page can point at that line.
const listLine = "list-line"

// writeList writes a list file and reads the configuration again, so the jobs
// that use the list run by it from their next run on. The answer carries the
// patterns the text became.
func (s *Server) writeList(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Text string `json:"text"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 1<<20)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("send the list as {\"text\": \"...\"}: %w", err))
		return
	}

	s.saving.Lock()
	defer s.saving.Unlock()
	cfg := s.Runner.Config()
	name := r.PathValue("name")
	if err := cfg.SaveList(name, body.Text); err != nil {
		refuseList(w, err)
		return
	}
	next, err := job.Load(cfg.Path())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	s.Runner.Reload(next)
	file, _ := next.ListFile(name)
	writeJSON(w, http.StatusOK, map[string]any{"name": name, "text": body.Text, "file": file, "patterns": next.FileLists()[name]})
}

func refuseList(w http.ResponseWriter, err error) {
	var line *job.LineError
	switch {
	case errors.Is(err, job.ErrNoList):
		writeError(w, http.StatusNotFound, err)
	case errors.As(err, &line):
		writeJSON(w, http.StatusBadRequest, map[string]any{
			"error": err.Error(), "code": listLine, "values": map[string]string{"line": strconv.Itoa(line.Line)},
		})
	default:
		writeError(w, http.StatusInternalServerError, err)
	}
}

// writeJobOrder puts the jobs in the order a list shows after somebody moved
// one, and keeps it. Only the names travel, so a move cannot carry stale
// settings of a job edited in another window.
func (s *Server) writeJobOrder(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Jobs []string `json:"jobs"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}

	s.saving.Lock()
	defer s.saving.Unlock()
	next, err := s.Runner.Config().SaveOrder(body.Jobs)
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	s.Runner.Reload(next)
	writeJSON(w, http.StatusOK, map[string]any{"jobs": len(next.Jobs)})
}

// writeGroups writes the groups and where the list puts each job. Like a move,
// it carries no job settings.
func (s *Server) writeGroups(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Groups []job.Group  `json:"groups"`
		Jobs   []job.Placed `json:"jobs"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}

	s.saving.Lock()
	defer s.saving.Unlock()
	next, err := s.Runner.Config().SaveGroups(body.Groups, body.Jobs)
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	s.Runner.Reload(next)
	writeJSON(w, http.StatusOK, map[string]any{"groups": next.Groups})
}

// writeConfig replaces the job list and reloads the schedules. The whole list
// arrives at once, because two jobs sharing a name is only visible as a whole.
func (s *Server) writeConfig(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Jobs []map[string]any `json:"jobs"`
	}
	if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}

	s.saving.Lock()
	defer s.saving.Unlock()
	cfg := s.Runner.Config()
	// The save gives each job the commands it has in the file, so whether it
	// runs any is looked up there.
	saved, err := cfg.OnDisk()
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	stored, err := saved.JobsAsMaps()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if err := s.fitGuestJobs(r, saved, body.Jobs, stored); err != nil {
		s.writeRefusal(w, err)
		return
	}
	next, err := cfg.SaveJobs(body.Jobs)
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	s.Runner.Reload(next)

	jobs, err := next.JobsAsMaps()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if guestOf(r) == window {
		forOtherWindow(jobs)
	}
	writeJSON(w, http.StatusOK, map[string]any{"jobs": jobs})
}

// liveBwLimit lets another program shape the traffic: the limit changes at
// once, without the save and reload a change in the settings goes through.
func (s *Server) liveBwLimit(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Rate *string `json:"rate"`
	}
	if !readBody(w, r, &in) {
		return
	}
	out, err := engine.LiveBwLimit(r.Context(), in.Rate)
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	writeJSON(w, http.StatusOK, out)
}
