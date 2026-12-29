package web

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/anomaly"
	"github.com/junkerderprovinz/arrowloop/internal/boot"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/logring"
	"github.com/junkerderprovinz/arrowloop/internal/notify"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
)

// diagFile is one member of the bug report: a name and the bytes behind it.
type diagFile struct {
	Name string
	Data []byte
}

// diagManifest is the report's cover sheet. It says above all that the file
// is redacted, so nobody takes it for a backup of the configuration.
type diagManifest struct {
	Product   string         `json:"product"`
	Version   string         `json:"version"`
	CreatedAt string         `json:"createdAt"`
	Redacted  bool           `json:"redacted"`
	RemovedOn []string       `json:"removedOnPurpose"`
	Notes     []string       `json:"notes"`
	Files     []diagFileNote `json:"files"`
}

// diagFileNote is one line of the manifest's table of contents.
type diagFileNote struct {
	Name  string `json:"name"`
	About string `json:"about"`
}

// diagAbout says in one sentence what each member holds.
var diagAbout = map[string]string{
	"summary.md":     "A short summary to read first, with what looks wrong.",
	"manifest.json":  "What this file is, what was left out and what each member holds.",
	"system.json":    "The operating system, kernel, processor, memory, container limits, network interfaces and mounts with their free space.",
	"process.json":   "The process: uptime, CPU time, threads, open files, memory, Go runtime and GC figures, build and the names of the environment variables.",
	"cpu.pprof":      "A CPU profile of the process, for go tool pprof.",
	"cpu-top.txt":    "The functions the CPU profile found busiest.",
	"goroutines.txt": "Every goroutine with its stack, grouped and counted.",
	"heap.txt":       "Where the live memory was allocated.",
	"tools.json":     "The versions of rclone, age, ParleyPort, Yggdrasil, SQLite, Go and the installer this build carries.",
	"state.json":     "Pairing, relay, fortress, the network discovery, the VPN, schedules, running and waiting jobs and whether each target answers.",
	"settings.json":  "The settings with every secret and every address that names a person left out.",
	"jobs.json":      "The jobs: what they sync and when, whether they watch, run, wait for a drive or are held by a brake, without their hooks.",
	"runs.json":      "The last runs with their errors scrubbed.",
	"findings.json":  "The open findings of the anomaly checks, counting their files without naming them.",
	"systemlog.json": "The errors outside the runs: rclone, the connections to the servers and the integrations.",
	"log.txt":        "The recent log of this process, scrubbed.",
}

// reportRuns is how far back the report reaches. A failure that matters is
// almost always among the last runs.
const reportRuns = 100

// reportJob is a job as the bug report shows it: what it syncs and when and
// how it stands, and none of its hooks, whose commands can carry a password.
type reportJob struct {
	Name      string `json:"name"`
	Left      string `json:"left"`
	Right     string `json:"right"`
	Direction string `json:"direction,omitempty"`
	Mode      string `json:"mode,omitempty"`
	Schedule  string `json:"schedule,omitempty"`
	Watch     bool   `json:"watch,omitempty"`
	Disabled  bool   `json:"disabled,omitempty"`
	Running   bool   `json:"running,omitempty"`
	Queued    bool   `json:"queued,omitempty"`
	NextRun   string `json:"nextRun,omitempty"`
	// WaitingSince is since when the job waits for a drive or a folder, and
	// HeldSince since when a brake holds it.
	WaitingSince string `json:"waitingSince,omitempty"`
	HeldSince    string `json:"heldSince,omitempty"`
}

// reportFinding is a finding without the names of its files, which are
// somebody's own. How many there are is what a bug needs.
type reportFinding struct {
	anomaly.Finding
	Files int `json:"files,omitempty"`
}

// diagnostics hands out the bug report as a zip of its members. The file goes
// into a public issue, so it leaves out the secrets, says only whether a
// notification address is set, and scrubs the errors and the paths.
//
// It is built in memory, so a failure halfway through still answers with an
// error instead of a cut-off file.
func (s *Server) diagnostics(w http.ResponseWriter, r *http.Request) {
	files := s.buildDiagnostics(r.Context())
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, f := range files {
		fw, err := zw.Create(f.Name)
		if err == nil {
			_, err = fw.Write(f.Data)
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, fmt.Errorf("build the bug report: %w", err))
			return
		}
	}
	if err := zw.Close(); err != nil {
		writeError(w, http.StatusInternalServerError, fmt.Errorf("build the bug report: %w", err))
		return
	}
	name := "arrowloop-diagnostics-" + time.Now().UTC().Format("2006-01-02") + ".zip"
	w.Header().Set("Content-Type", "application/zip")
	w.Header().Set("Content-Disposition", `attachment; filename="`+name+`"`)
	_, _ = w.Write(buf.Bytes())
}

// scrubLogs takes the secrets and names out of logs this process did not write
// and the bug report therefore lacks: those the phone app kept of its engine.
func (s *Server) scrubLogs(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Texts []string `json:"texts"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<20)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the logs: %w", err))
		return
	}
	clean := s.scrubber(r.Context(), s.Runner.Config())
	for i, text := range body.Texts {
		body.Texts[i] = clean(text)
	}
	writeJSON(w, http.StatusOK, body)
}

// scrubber takes the sides of cfg's jobs, the names of the members and of the
// files, and the servers of the VPNs out of a text.
func (s *Server) scrubber(ctx context.Context, cfg *job.Config) func(string) string {
	withoutSides, members, withoutFiles := scrub.Knowing(cfg.Jobs), s.memberNames(), s.withoutFiles(ctx, cfg)
	return func(text string) string {
		return withoutNames(withoutCallers(withoutVPNServers(withoutFiles(withoutSides(text)))), members)
	}
}

// buildDiagnostics puts the members together. A read that fails becomes the
// content of its member, since a report that refuses to be made over one
// query is worthless exactly when it is needed.
func (s *Server) buildDiagnostics(ctx context.Context) []diagFile {
	var files []diagFile
	add := func(name string, v any, err error) {
		if err == nil {
			var b []byte
			if b, err = json.MarshalIndent(v, "", "  "); err == nil {
				files = append(files, diagFile{Name: name, Data: b})
				return
			}
		}
		files = append(files, diagFile{Name: name, Data: []byte(`{"error":` + strconv.Quote(scrub.Text(err.Error())) + `}`)})
	}
	text := func(name, body string) {
		files = append(files, diagFile{Name: name, Data: []byte(body)})
	}

	// The profile goes first, so it watches the engine at rest rather than
	// the report being put together.
	facts := s.gatherFacts(ctx)
	cfg, clean := facts.cfg, facts.clean
	add("system.json", facts.system, nil)
	add("process.json", facts.process, nil)
	files = append(files, diagFile{Name: "cpu.pprof", Data: profileWithoutHome(facts.cpu.Profile)})
	text("cpu-top.txt", cpuTopText(facts.cpu))
	text("goroutines.txt", pprofText("goroutine"))
	text("heap.txt", pprofText("heap"))
	add("tools.json", facts.tools, nil)
	add("state.json", facts.state, nil)

	settings, err := cfg.SettingsAsMap()
	if err == nil {
		settings = withoutAddresses(withChannels(withoutHome(settings).(map[string]any), cfg.Notify))
		// Whoever knows such a name can reach an install without a password.
		for _, k := range keysLike(settings, "allowedHosts") {
			names, _ := settings[k].([]any)
			settings[k] = len(names)
		}
	}
	add("settings.json", settings, err)
	add("jobs.json", s.reportJobs(ctx), nil)
	add("runs.json", facts.runs, facts.runsErr)
	add("findings.json", s.reportFindings(ctx, clean), nil)

	lines, err := s.History.SystemLog(ctx, history.SystemLogKeep)
	for i := range lines {
		lines[i].Text = clean(lines[i].Text)
	}
	if lines == nil {
		lines = []history.SystemLine{}
	}
	add("systemlog.json", lines, err)

	text("log.txt", clean(logring.Default.String()))

	body := files
	files = []diagFile{{Name: "summary.md", Data: []byte(facts.summaryText())}}
	add("manifest.json", diagnosticsManifest(append([]diagFile{{Name: "summary.md"}, {Name: "manifest.json"}}, body...)), nil)
	return append(files, body...)
}

// diagnosticsManifest is manifest.json for a report of these members.
func diagnosticsManifest(members []diagFile) diagManifest {
	notes := make([]diagFileNote, 0, len(members))
	for _, f := range members {
		notes = append(notes, diagFileNote{Name: f.Name, About: diagAbout[f.Name]})
	}
	return diagManifest{
		Product:   "ArrowLoop",
		Version:   boot.Version,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
		Redacted:  true,
		RemovedOn: []string{
			"the pairing and fortress phrases, member keys and names",
			"the values of environment variables, APP_KEY among them",
			"the sign-in: password hash, two-factor secrets, passkeys, sessions and API tokens",
			"the install's key and the password of the settings backups",
			"the credentials of the storage targets and the parameters of connection strings",
			"notification passwords, tokens and webhook addresses, and every address that names a person or a server of theirs",
			"the commands of the hooks and what a failed hook printed",
			"the names of the files behind each finding, and of the files a log line or an error is about, written as <file>",
			"the name of the person in a home folder, written as ~",
			"the allowed host names, of which only the number is given",
			"the relay's address, the VPN logins, the VPN servers, written as <vpn>, and the wifi networks they trust",
		},
		Notes: []string{
			"This is a bug report, not a backup of the configuration. Do not restore from it.",
			"log.txt holds the recent output of this process and starts empty after a restart. For a run before it, look at the container's log with docker logs.",
		},
		Files: notes,
	}
}

func (s *Server) reportJobs(ctx context.Context) []reportJob {
	cfg := s.Runner.Config()
	running, queued := s.Runner.Running(), s.Runner.Queued()
	now := time.Now()
	stamp := func(t time.Time) string { return t.UTC().Format(time.RFC3339) }
	out := make([]reportJob, 0, len(cfg.Jobs))
	for _, j := range cfg.Jobs {
		row := reportJob{
			Name: j.Name, Left: scrub.Side(j.Left), Right: scrub.Side(j.Right),
			Direction: j.Direction, Mode: j.Mode, Schedule: j.Schedule, Watch: j.Watch, Disabled: j.Disabled,
			Running: running[j.Name], Queued: queued[j.Name],
		}
		last, _ := s.Runner.LastTurn(ctx, j.Key())
		if when, ok := nextRun(cfg, j, last, now); ok {
			row.NextRun = stamp(when)
		}
		if since, ok := s.Runner.WaitingFor(j.Key()); ok {
			row.WaitingSince = stamp(since)
		}
		if since, ok := s.Runner.Held(j.Key()); ok {
			row.HeldSince = stamp(since)
		}
		out = append(out, row)
	}
	return out
}

func (s *Server) reportFindings(ctx context.Context, clean func(string) string) []reportFinding {
	open, _ := s.Runner.Findings(ctx)
	out := make([]reportFinding, 0, len(open))
	for _, f := range open {
		files := len(f.Paths)
		f.Paths = nil
		f.Detail = clean(f.Detail)
		if f.Kind == anomaly.Failing {
			f.Failure = failure.Of(f.Detail)
		}
		out = append(out, reportFinding{Finding: f, Files: files})
	}
	return out
}

var (
	groupCaller    = regexp.MustCompile(`(the instance )"(?:[^"\\]|\\.)*" \([^)]*\)`)
	fortressCaller = regexp.MustCompile(`(fortress: .+? on ).+ \([^)]*\)( opened this interface)`)
	fortressAdder  = regexp.MustCompile(`( on ).+?( added the job )`)
)

// withoutCallers takes out the members a log line names as the one who acted.
// They may have been renamed since or have left, so no list holds their names.
func withoutCallers(text string) string {
	text = groupCaller.ReplaceAllString(text, `${1}"<member>" (<member>)`)
	text = fortressCaller.ReplaceAllString(text, `${1}<member> (<member>)${2}`)
	return fortressAdder.ReplaceAllString(text, `${1}<member>${2}`)
}

// withoutNames writes each of names in text as "<member>": the log names the
// instances of the group and the fortress when they come and go.
func withoutNames(text string, names []string) string {
	pairs := make([]string, 0, 2*len(names))
	for _, n := range names {
		pairs = append(pairs, n, "<member>")
	}
	return strings.NewReplacer(pairs...).Replace(text)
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
