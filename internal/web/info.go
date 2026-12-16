package web

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"runtime"
	"runtime/debug"
	"strconv"
	"strings"
	"time"

	"github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/boot"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/hostos"
	"github.com/junkerderprovinz/arrowloop/internal/notify"
	"github.com/junkerderprovinz/arrowloop/internal/releasenotes"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
)

// releaseAPI is where the update check asks when the server names nothing else.
const releaseAPI = "https://api.github.com"

const releaseRepo = "junkerderprovinz/arrowloop"

// The reasons an update check could not run, as codes the page translates.
const (
	checkDevBuild    = "dev-build"
	checkOffline     = "offline"
	checkRateLimited = "rate-limited"
	checkBadResponse = "bad-response"
)

type versions struct {
	ArrowLoop  string `json:"arrowloop"`
	Rclone     string `json:"rclone"`
	Age        string `json:"age"`
	ParleyPort string `json:"parleyport"`
	Yggdrasil  string `json:"yggdrasil"`
	Go         string `json:"go"`
	// Deployment is what kind of instance answers, as in Server.Deployment.
	Deployment string `json:"deployment,omitempty"`
	// System is the system it runs on, such as "Unraid" or "Windows 11".
	System string `json:"system,omitempty"`
	// NewRelease is the newer release the last check found, if any.
	NewRelease string `json:"newRelease,omitempty"`
	// CheckedAt is when the last check asked GitHub, for "Last checked".
	CheckedAt *time.Time `json:"checkedAt,omitempty"`
	// Installer is the installer the desktop build ships with.
	Installer string `json:"installer,omitempty"`
}

func currentVersions() versions {
	return versions{
		ArrowLoop: boot.Version,
		// VersionTag rather than Version, which carries a "-DEV" suffix
		// whenever rclone is built as a library.
		Rclone:     fs.VersionTag,
		Age:        moduleVersion("filippo.io/age"),
		ParleyPort: moduleVersion("github.com/junkerderprovinz/parleyport"),
		Yggdrasil:  releaseBase(moduleVersion("github.com/junkerderprovinz/yggdrasil-go")),
		Go:         runtime.Version(),
	}
}

// pseudoVersion is Go's name for a commit after release vX.Y.Z, written as
// vX.Y.(Z+1)-0.<time>-<hash>.
var pseudoVersion = regexp.MustCompile(`^v(\d+)\.(\d+)\.(\d+)-0\.\d{14}-[0-9a-f]{12}$`)

// releaseBase is the release a pseudo-version builds on, and any other
// version as it is.
func releaseBase(v string) string {
	m := pseudoVersion.FindStringSubmatch(v)
	if m == nil {
		return v
	}
	patch, _ := strconv.Atoi(m[3])
	return fmt.Sprintf("v%s.%s.%d", m[1], m[2], patch-1)
}

// moduleVersion is the version of a library as go.mod pinned it for this build.
func moduleVersion(path string) string {
	info, ok := debug.ReadBuildInfo()
	if !ok {
		return ""
	}
	for _, m := range info.Deps {
		if m.Path != path {
			continue
		}
		if m.Replace != nil {
			return m.Replace.Version
		}
		return m.Version
	}
	return ""
}

func (s *Server) versions(w http.ResponseWriter, _ *http.Request) {
	v := currentVersions()
	v.Deployment = s.Deployment
	v.System = s.hostSystem()
	v.Installer = s.Installer
	s.newReleaseMu.Lock()
	v.NewRelease = s.newRelease
	if !s.checkedAt.IsZero() {
		at := s.checkedAt
		v.CheckedAt = &at
	}
	s.newReleaseMu.Unlock()
	writeJSON(w, http.StatusOK, v)
}

// hostSystem works out the system once, since asking Android or the registry
// takes a moment and the answer does not change while the engine runs.
func (s *Server) hostSystem() string {
	s.systemOnce.Do(func() { s.system = hostos.Name(s.Deployment) })
	return s.system
}

func (s *Server) releaseNotes(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{"notes": releasenotes.UpTo(boot.Version)})
}

// updateCheck is the answer to one press of "Check for updates".
type updateCheck struct {
	Current         string `json:"current"`
	Latest          string `json:"latest"`
	UpdateAvailable bool   `json:"updateAvailable"`
	ReleaseURL      string `json:"releaseUrl"`
}

// checkUpdate answers a press of the button. Apart from it the engine asks the
// outside about itself only in WatchReleases, while its switch is on.
func (s *Server) checkUpdate(w http.ResponseWriter, r *http.Request) {
	got, code, err := latestRelease(r.Context(), s.releases(), boot.Version)
	if err != nil {
		s.logf("update check: %v", err)
		writeJSON(w, http.StatusBadGateway, map[string]string{"code": code, "error": err.Error()})
		return
	}
	s.found(got)
	writeJSON(w, http.StatusOK, got)
}

func (s *Server) releases() string {
	if s.Releases == "" {
		return releaseAPI
	}
	return s.Releases
}

// releaseCheckEvery is how often WatchReleases asks while its switch is on.
const releaseCheckEvery = 24 * time.Hour

// WatchReleases asks GitHub once a day, while the update switch is on, whether
// a newer release is out, and keeps the answer for the Version card. It
// returns when ctx ends.
func (s *Server) WatchReleases(ctx context.Context) {
	look := s.ReleaseLook
	if look == 0 {
		look = time.Hour
	}
	ticker := time.NewTicker(look)
	defer ticker.Stop()
	var last time.Time
	for {
		if s.Runner.Config().UpdateCheck && time.Since(last) >= releaseCheckEvery {
			last = time.Now()
			s.lookForRelease(ctx)
		}
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
		}
	}
}

func (s *Server) lookForRelease(ctx context.Context) {
	got, _, err := latestRelease(ctx, s.releases(), boot.Version)
	if err != nil {
		s.logf("daily update check: %v", err)
		return
	}
	if got.UpdateAvailable {
		s.logf("ArrowLoop %s is out: %s", got.Latest, got.ReleaseURL)
	}
	s.found(got)
}

// found keeps what a check found, so the Version card still knows after a reload.
func (s *Server) found(got updateCheck) {
	newer := ""
	if got.UpdateAvailable {
		newer = got.Latest
	}
	s.newReleaseMu.Lock()
	s.newRelease = newer
	s.checkedAt = time.Now()
	s.newReleaseMu.Unlock()
}

var releaseClient = &http.Client{Timeout: 10 * time.Second}

func latestRelease(ctx context.Context, api, running string) (updateCheck, string, error) {
	current, ok := releaseVersion(running)
	if !ok {
		return updateCheck{}, checkDevBuild, fmt.Errorf("this build carries no release version (%q)", running)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, api+"/repos/"+releaseRepo+"/releases/latest", nil)
	if err != nil {
		return updateCheck{}, checkOffline, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("User-Agent", "ArrowLoop/"+strings.TrimPrefix(running, "v"))
	resp, err := releaseClient.Do(req)
	if err != nil {
		return updateCheck{}, checkOffline, fmt.Errorf("GitHub could not be reached: %w", err)
	}
	defer resp.Body.Close()

	if rateLimited(resp) {
		return updateCheck{}, checkRateLimited, fmt.Errorf("GitHub is limiting this address (HTTP %d)", resp.StatusCode)
	}
	if resp.StatusCode != http.StatusOK {
		return updateCheck{}, checkBadResponse, fmt.Errorf("GitHub answered HTTP %d", resp.StatusCode)
	}
	var release struct {
		TagName string `json:"tag_name"`
		HTMLURL string `json:"html_url"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&release); err != nil {
		return updateCheck{}, checkBadResponse, fmt.Errorf("GitHub's answer is not a release: %w", err)
	}
	// The tag ends up in a link on the page, so only a plain version is taken.
	latest, ok := releaseVersion(release.TagName)
	if !ok {
		return updateCheck{}, checkBadResponse, fmt.Errorf("the newest release carries no version (%q)", release.TagName)
	}
	return updateCheck{
		Current:         running,
		Latest:          release.TagName,
		UpdateAvailable: compareVersions(latest, current) > 0,
		ReleaseURL:      "https://github.com/" + releaseRepo + "/releases/tag/" + release.TagName,
	}, "", nil
}

// rateLimited tells GitHub's rate limit from any other refusal; GitHub answers
// 403 for both.
func rateLimited(resp *http.Response) bool {
	switch resp.StatusCode {
	case http.StatusTooManyRequests:
		return true
	case http.StatusForbidden:
		return resp.Header.Get("X-RateLimit-Remaining") == "0" || resp.Header.Get("Retry-After") != ""
	}
	return false
}

// releaseVersion reads "v1.2.3" or "1.2.3". A pre-release, a commit hash and
// "dev" are not releases and compare with nothing.
func releaseVersion(s string) ([3]int, bool) {
	var v [3]int
	parts := strings.Split(strings.TrimPrefix(s, "v"), ".")
	if len(parts) != 3 {
		return v, false
	}
	for i, p := range parts {
		n, err := strconv.Atoi(p)
		if err != nil || n < 0 {
			return v, false
		}
		v[i] = n
	}
	return v, true
}

func compareVersions(a, b [3]int) int {
	for i := range a {
		if a[i] != b[i] {
			if a[i] > b[i] {
				return 1
			}
			return -1
		}
	}
	return 0
}

// reportJob is a job as the bug report shows it: what it syncs and when, and
// none of its hooks, whose commands can carry a password.
type reportJob struct {
	Name      string `json:"name"`
	Left      string `json:"left"`
	Right     string `json:"right"`
	Direction string `json:"direction,omitempty"`
	Mode      string `json:"mode,omitempty"`
	Schedule  string `json:"schedule,omitempty"`
	Watch     bool   `json:"watch,omitempty"`
	Disabled  bool   `json:"disabled,omitempty"`
}

// reportFinding is a finding without the names of its files, which are
// somebody's own. How many there are is what a bug needs.
type reportFinding struct {
	anomaly.Finding
	Files int `json:"files,omitempty"`
}

type report struct {
	Made     time.Time       `json:"made"`
	Versions versions        `json:"versions"`
	System   string          `json:"system"`
	Desktop  bool            `json:"desktop"`
	Settings map[string]any  `json:"settings"`
	Jobs     []reportJob     `json:"jobs"`
	Runs     []history.Run   `json:"runs"`
	Findings []reportFinding `json:"findings"`
}

// reportRuns is how far back the report reaches. A failure that matters is
// almost always among the last runs, and the file stays small enough to attach.
const reportRuns = 100

// diagnostics hands out one file for a bug report: the versions, the settings
// and jobs, the last runs and the open findings. The file goes into a public
// issue, so it leaves out the secrets, says only whether a notification
// address is set, and scrubs the errors and the paths.
func (s *Server) diagnostics(w http.ResponseWriter, r *http.Request) {
	cfg := s.Runner.Config()
	settings, err := cfg.SettingsAsMap()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	runs, err := s.History.Recent(r.Context(), "", history.ShowAll, reportRuns)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	open, _ := s.Runner.Findings(r.Context())
	clean := scrub.Knowing(cfg.Jobs)

	out := report{
		Made:     time.Now().UTC(),
		Versions: currentVersions(),
		System:   runtime.GOOS + "/" + runtime.GOARCH,
		Desktop:  s.Window != nil,
		Settings: withoutAddresses(withChannels(withoutHome(settings).(map[string]any), cfg.Notify)),
		Jobs:     make([]reportJob, 0, len(cfg.Jobs)),
		Runs:     make([]history.Run, 0, len(runs)),
		Findings: make([]reportFinding, 0, len(open)),
	}
	for _, j := range cfg.Jobs {
		out.Jobs = append(out.Jobs, reportJob{
			Name: j.Name, Left: scrub.Side(j.Left), Right: scrub.Side(j.Right),
			Direction: j.Direction, Mode: j.Mode, Schedule: j.Schedule, Watch: j.Watch, Disabled: j.Disabled,
		})
	}
	// The failure is read again from the scrubbed text, without the paths the
	// run kept beside it.
	for _, run := range runs {
		run.Err, run.Twice = clean(run.Err), nil
		out.Runs = append(out.Runs, run)
	}
	for _, f := range open {
		files := len(f.Paths)
		f.Paths = nil
		f.Detail = clean(f.Detail)
		if f.Kind == anomaly.Failing {
			f.Failure = failure.Of(f.Detail)
		}
		out.Findings = append(out.Findings, reportFinding{Finding: f, Files: files})
	}

	name := "arrowloop-report-" + out.Made.Format("2006-01-02") + ".json"
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	_ = enc.Encode(out)
}

// withoutHome writes every home folder in the strings of a settings value as
// "~". Many settings hold a path, such as the run log, the shared folders, the
// backup folder and the shared lists, so every string is scrubbed.
func withoutHome(value any) any {
	switch v := value.(type) {
	case string:
		return scrub.Home(v)
	case map[string]any:
		for k, e := range v {
			v[k] = withoutHome(e)
		}
	case []any:
		for i, e := range v {
			v[i] = withoutHome(e)
		}
	}
	return value
}

// withoutAddresses writes every notification address that names a person
// or a server of theirs without being secret as "set", so the report still
// shows which channels are set up. The secrets are placeholders already.
func withoutAddresses(settings map[string]any) map[string]any {
	block, _ := settings["notify"].(map[string]any)
	channels, _ := block["channels"].([]notify.Channel)
	set := func(v *string) {
		if *v != "" {
			*v = "set"
		}
	}
	for _, c := range channels {
		if m := c.Matrix; m != nil {
			set(&m.Homeserver)
			set(&m.Room)
		}
		if m := c.SMTP; m != nil {
			set(&m.Host)
			set(&m.Username)
			set(&m.From)
			set(&m.To)
		}
	}
	return settings
}
