package job

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

func writeConfig(t *testing.T, body string) string {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "arrowloop.json")
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatalf("write config: %v", err)
	}
	return path
}

// A service manager starts the daemon wherever it likes, and a state path
// resolved against that directory would give the job an empty record.
func TestLoadResolvesPathsAgainstTheFile(t *testing.T) {
	path := writeConfig(t, `{
	  "jobs": [{"name":"photos","left":"/a","right":"/b","state":"state/photos.db"}]
	}`)
	cfg, err := Load(path)
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	want := filepath.Join(filepath.Dir(path), "state", "photos.db")
	if cfg.Jobs[0].State != want {
		t.Errorf("state resolved to %q, want %q", cfg.Jobs[0].State, want)
	}
	if cfg.History != filepath.Join(filepath.Dir(path), "history.db") {
		t.Errorf("history landed at %q", cfg.History)
	}
	if cfg.ParallelJobs != 1 {
		t.Errorf("parallelJobs defaulted to %d, want 1", cfg.ParallelJobs)
	}
}

func TestLoadRefusesBrokenConfigurations(t *testing.T) {
	cases := []struct {
		name string
		body string
		want string
	}{
		{"a job with no name", `{"jobs":[{"left":"/a","right":"/b","state":"s.db"}]}`, "no name"},
		{"two jobs with one name", `{"jobs":[
			{"name":"x","left":"/a","right":"/b","state":"s.db"},
			{"name":"x","left":"/c","right":"/d","state":"t.db"}]}`, "both called"},
		{"only one side", `{"jobs":[{"name":"x","left":"/a","state":"s.db"}]}`, "left and a right"},
		{"no state database", `{"jobs":[{"name":"x","left":"/a","right":"/b"}]}`, "state database"},
		{"a schedule cron cannot read", `{"jobs":[{"name":"x","left":"/a","right":"/b","state":"s.db","schedule":"every tuesday"}]}`, "schedule"},
		{"a duration nobody can parse", `{"jobs":[{"name":"x","left":"/a","right":"/b","state":"s.db","quietPeriod":"soon"}]}`, "quietPeriod"},
		{"a misspelled field", `{"jobs":[{"name":"x","left":"/a","right":"/b","state":"s.db","excludes":["*.tmp"]}]}`, "excludes"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			_, err := Load(writeConfig(t, tc.body))
			if err == nil {
				t.Fatal("this configuration was accepted")
			}
			if !strings.Contains(err.Error(), tc.want) {
				t.Errorf("the message does not mention %q, so it does not help: %v", tc.want, err)
			}
		})
	}
}

// Ignoring an unknown field would turn "excludes" for "exclude" into a filter
// that silently matches nothing.
func TestMisspelledFieldIsRefused(t *testing.T) {
	_, err := Load(writeConfig(t, `{"jobs":[{"name":"x","left":"/a","right":"/b","state":"s.db","emptyDir":true}]}`))
	if err == nil {
		t.Fatal("a misspelled field was ignored, which would silently drop the setting")
	}
}

func TestZeroBrakeIsNotTheSameAsUnset(t *testing.T) {
	unset, err := Load(writeConfig(t, `{"jobs":[{"name":"x","left":"/a","right":"/b","state":"s.db"}]}`))
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	opt, err := unset.Jobs[0].Options()
	if err != nil {
		t.Fatalf("options: %v", err)
	}
	if opt.Compare.BrakePercent != 50 {
		t.Errorf("leaving brakePercent out gave %d, want the default of 50", opt.Compare.BrakePercent)
	}

	off, err := Load(writeConfig(t, `{"jobs":[{"name":"x","left":"/a","right":"/b","state":"s.db","brakePercent":0}]}`))
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	opt, err = off.Jobs[0].Options()
	if err != nil {
		t.Fatalf("options: %v", err)
	}
	if opt.Compare.BrakePercent != 0 {
		t.Errorf("an explicit 0 gave %d; the brake could not be switched off", opt.Compare.BrakePercent)
	}
}

func TestAJobSaysWhatTellsItThatAFileChanged(t *testing.T) {
	for written, want := range map[string]plan.CompareBy{
		"": plan.CompareAuto, "auto": plan.CompareAuto, "size": plan.CompareSize, "content": plan.CompareContent, "name": plan.CompareName,
	} {
		opt, err := Job{CompareBy: written}.Options()
		if err != nil || opt.Compare.CompareBy != want {
			t.Errorf("compareBy %q gives %q, %v, want %q", written, opt.Compare.CompareBy, err, want)
		}
	}
	if _, err := (Job{CompareBy: "date"}).Options(); err == nil || !strings.Contains(err.Error(), `compareBy "date"`) {
		t.Errorf("an unknown compareBy gives %v, want an error that names it", err)
	}
}

func TestOptionsFillInTheDefaults(t *testing.T) {
	cfg, err := Load(writeConfig(t, `{"jobs":[{
	  "name":"x","left":"/a","right":"/b","state":"s.db",
	  "quietPeriod":"30s","transfers":9,"emptyDirs":true,"metadata":true,"links":true,
	  "exclude":["*.log"]
	}]}`))
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	opt, err := cfg.Jobs[0].Options()
	if err != nil {
		t.Fatalf("options: %v", err)
	}
	if opt.Compare.QuietPeriod != 30*time.Second {
		t.Errorf("quiet period is %s", opt.Compare.QuietPeriod)
	}
	if opt.Compare.Transfers != 9 {
		t.Errorf("transfers is %d", opt.Compare.Transfers)
	}
	if opt.Compare.ModWindow == 0 {
		t.Error("the modification window was left at zero instead of the default")
	}
	if !opt.EmptyDirs || !opt.Metadata || !opt.Links {
		t.Error("emptyDirs, metadata or links did not survive")
	}
	if !opt.Exclude.Excluded("deep/inside/app.log") {
		t.Error("the exclude pattern did not reach the filter")
	}
	if !opt.Exclude.Excluded("movie.mkv.part") {
		t.Error("the default excludes were dropped")
	}
}

// The editor's "add a job" button saves a job with a name, a state file and no
// sides, and the desktop starter configuration holds one.
func TestAHalfWrittenJobCanBeSavedButNotRun(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "arrowloop.json")
	body := `{"jobs":[{"name":"not-finished-yet","left":"","right":"","state":"state/x.db","disabled":true}]}`
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	cfg, err := Load(path)
	if err != nil {
		t.Fatalf("a switched-off job with no sides was refused, so nothing can create one: %v", err)
	}
	if len(cfg.Jobs) != 1 {
		t.Fatalf("expected the job to survive loading, got %d", len(cfg.Jobs))
	}

	// Switched on with no sides it is still a draft: it has no schedule, and
	// the runner refuses it by hand with ErrHalfWritten.
	body = `{"jobs":[{"name":"not-finished-yet","left":"","right":"","state":"state/x.db"}]}`
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := Load(path); err != nil {
		t.Fatalf("a switched-on job with neither side is a draft and must load: %v", err)
	}
}

// A job with one side is half a form filled in, and switched on it would run
// and do something surprising.
func TestAJobWithOneSideIsStillRefused(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "arrowloop.json")

	for _, half := range []string{
		`{"jobs":[{"name":"half","left":"/data","right":"","state":"state/x.db"}]}`,
		`{"jobs":[{"name":"half","left":"","right":"/backup","state":"state/x.db"}]}`,
	} {
		if err := os.WriteFile(path, []byte(half), 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
		if _, err := Load(path); err == nil {
			t.Fatalf("a switched-on job with one side was accepted: %s", half)
		}
	}

	held := `{"jobs":[{"name":"half","left":"/data","right":"","state":"state/x.db","disabled":true}]}`
	if err := os.WriteFile(path, []byte(held), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := Load(path); err != nil {
		t.Fatalf("a held job with one side must still load: %v", err)
	}
}

// An empty list is what the editor saves after the last job is deleted.
func TestAConfigurationWithNoJobsIsAccepted(t *testing.T) {
	cfg, err := Load(writeConfig(t, `{"jobs":[]}`))
	if err != nil {
		t.Fatalf("an empty job list was refused: %v", err)
	}
	if len(cfg.Jobs) != 0 {
		t.Errorf("expected no jobs, got %d", len(cfg.Jobs))
	}
}

func TestTheInterfaceCannotSetOrChangeACommand(t *testing.T) {
	path := writeConfig(t, `{
  "jobs": [
    {"name": "photos", "left": "a", "right": "b", "state": "s.db", "before": "stop-db"}
  ]
}`)
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	next, err := cfg.SaveJobs([]map[string]any{
		{"name": "photos", "left": "a", "right": "b", "state": "s.db", "before": "rm -rf /", "after": "curl evil"},
		{"name": "new", "left": "c", "right": "d", "state": "t.db", "before": "rm -rf /"},
	})
	if err != nil {
		t.Fatal(err)
	}
	photos, _ := next.Find("photos")
	if photos.Before != "stop-db" || photos.After != "" {
		t.Errorf("photos has before %q and after %q, want the file's stop-db and nothing", photos.Before, photos.After)
	}
	added, _ := next.Find("new")
	if added.Before != "" {
		t.Errorf("a job added in the interface came with the command %q", added.Before)
	}

	restored, err := next.Replace([]byte(`{"jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db", "before": "rm -rf /"}]}`))
	if err != nil {
		t.Fatal(err)
	}
	photos, _ = restored.Find("photos")
	if photos.Before != "stop-db" {
		t.Errorf("restoring a backup set the command to %q", photos.Before)
	}
}

// The commands can only be written into the file, and the file is edited by
// hand while the engine runs, so a save starts from what the file says then.
func TestASaveKeepsWhatWasWrittenIntoTheFileByHand(t *testing.T) {
	path := writeConfig(t, `{"jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db"}]}`)
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	write(t, path, `{"parallelJobs": 3, "jobs": [{"id": "`+cfg.Jobs[0].ID+`", "name": "photos", "left": "a", "right": "b", "state": "s.db", "after": "echo done"}]}`)

	next, err := cfg.SaveSettings(map[string]any{"language": "de"})
	if err != nil {
		t.Fatal(err)
	}
	if photos, _ := next.Find("photos"); photos.After != "echo done" {
		t.Errorf("photos runs %q after, want the file's echo done", photos.After)
	}
	if next.ParallelJobs != 3 || next.Language != "de" {
		t.Errorf("the save left parallelJobs %d and language %q", next.ParallelJobs, next.Language)
	}
}

// A file left half edited is somebody's work in progress, which a save from
// the interface would otherwise replace.
func TestASaveLeavesAFileThatNoLongerLoadsAlone(t *testing.T) {
	path := writeConfig(t, `{"jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db"}]}`)
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	half := `{"jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db", "after": "echo`
	write(t, path, half)

	if _, err := cfg.SaveSettings(map[string]any{"language": "de"}); err == nil {
		t.Error("the save went through")
	}
	if data, _ := os.ReadFile(path); string(data) != half {
		t.Errorf("the file reads:\n%s", data)
	}
}

// Restoring a backup is how a file that does not load is put right, so the
// restore replaces it.
func TestARestoreReplacesAFileThatDoesNotLoad(t *testing.T) {
	path := writeConfig(t, `{"jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db"}]}`)
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	write(t, path, `{"jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db", "after": "echo`)

	next, err := cfg.Replace([]byte(`{"jobs": [{"name": "music", "left": "c", "right": "d", "state": "m.db"}]}`))
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := next.Find("music"); !ok || len(next.Jobs) != 1 {
		t.Errorf("the restore left %d jobs", len(next.Jobs))
	}
	if _, err := Load(path); err != nil {
		t.Errorf("the restored file does not load: %v", err)
	}
}

// A job added to the file by hand keeps its date through a save from an
// interface that has not seen it yet.
func TestASaveKeepsTheDateOfAJobAddedByHand(t *testing.T) {
	path := writeConfig(t, `{"jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db"}]}`)
	cfg, err := Load(path)
	if err != nil {
		t.Fatal(err)
	}
	write(t, path, `{"jobs": [
		{"id": "`+cfg.Jobs[0].ID+`", "name": "photos", "left": "a", "right": "b", "state": "s.db", "created": "`+cfg.Jobs[0].Created+`"},
		{"id": "music", "name": "music", "left": "c", "right": "d", "state": "m.db", "created": "2024-01-01T00:00:00Z"}
	]}`)

	next, err := cfg.SaveSettings(map[string]any{"language": "de"})
	if err != nil {
		t.Fatal(err)
	}
	if music, _ := next.Find("music"); music.Created != "2024-01-01T00:00:00Z" {
		t.Errorf("music is dated %s", music.Created)
	}
}

// encoding/json matches field names without regard to case, so "Before" and
// "Jobs" reach the same fields as "before" and "jobs".
func TestACommandSpelledInAnotherCaseIsStillRefused(t *testing.T) {
	onDisk := `{"jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db"}]}`
	edits := map[string]func(*Config) (*Config, error){
		"SaveJobs": func(c *Config) (*Config, error) {
			return c.SaveJobs([]map[string]any{
				{"name": "photos", "left": "a", "right": "b", "state": "s.db", "Before": "rm -rf /", "AFTER": "curl evil"},
			})
		},
		"Replace": func(c *Config) (*Config, error) {
			return c.Replace([]byte(`{"Jobs": [{"name": "photos", "left": "a", "right": "b", "state": "s.db", "before": "rm -rf /"}]}`))
		},
		"SaveSettings": func(c *Config) (*Config, error) {
			return c.SaveSettings(map[string]any{"Jobs": []any{
				map[string]any{"name": "photos", "left": "a", "right": "b", "state": "s.db", "before": "rm -rf /"},
			}})
		},
	}
	for name, edit := range edits {
		t.Run(name, func(t *testing.T) {
			cfg, err := Load(writeConfig(t, onDisk))
			if err != nil {
				t.Fatal(err)
			}
			next, err := edit(cfg)
			if err != nil {
				t.Fatal(err)
			}
			for _, j := range next.Jobs {
				if j.Before != "" || j.After != "" {
					t.Errorf("job %s came out with before %q and after %q", j.Name, j.Before, j.After)
				}
			}
		})
	}
}

func TestAnomaliesSwitchedOffKeepOnlyTheHeldMessage(t *testing.T) {
	on := true
	a := Anomalies{Off: true, NotifyNotes: &on}
	if a.FailingCount() != 0 || a.OverdueAfter() != 0 {
		t.Errorf("failing after %d and overdue after %v, want both notes off", a.FailingCount(), a.OverdueAfter())
	}
	if a.Tells(false) {
		t.Error("a note would still be sent")
	}
	if !a.Tells(true) {
		t.Error("a held job would no longer be sent")
	}
}

func TestUnusualRunsAreReportedUnlessSwitchedOff(t *testing.T) {
	no := false
	for _, c := range []struct {
		a    Anomalies
		want bool
	}{
		{Anomalies{}, true},
		{Anomalies{Unusual: &no}, false},
		{Anomalies{Off: true}, false},
	} {
		if got := c.a.ReportsUnusual(); got != c.want {
			t.Errorf("%+v reports unusual runs: %v, want %v", c.a, got, c.want)
		}
	}
}

func TestAJobWithIncludePatternsTakesOnlyTheFilesTheyMatch(t *testing.T) {
	opt, err := Job{Left: "a", Right: "b", Include: []string{"*.tar.gz"}, Exclude: []string{"old/**"}}.Options()
	if err != nil {
		t.Fatalf("options: %v", err)
	}
	for path, hidden := range map[string]bool{
		"nightly/home.tar.gz":      false,
		"nightly/notes.txt":        true,
		"old/home.tar.gz":          true,
		"nightly/home.tar.gz.part": true,
	} {
		if got := opt.Exclude.Excluded(path); got != hidden {
			t.Errorf("%s hidden = %v, want %v", path, got, hidden)
		}
	}
}

func TestAJobNamesTheTunnelItGoesThrough(t *testing.T) {
	cfg, err := Load(writeConfig(t, `{"jobs":[
		{"name":"a","left":"/a","right":"/b","state":"a.db","vpn":"mullvad-2"},
		{"name":"b","left":"/a","right":"/b","state":"b.db","vpn":true},
		{"name":"c","left":"/a","right":"/b","state":"c.db","vpn":false},
		{"name":"d","left":"/a","right":"/b","state":"d.db"}
	]}`))
	if err != nil {
		t.Fatal(err)
	}
	want := []VPNTunnel{"mullvad-2", FormerVPN, "", ""}
	for i, j := range cfg.Jobs {
		if j.VPN != want[i] {
			t.Errorf("%s goes through %q, want %q", j.Name, j.VPN, want[i])
		}
	}
	b, err := json.Marshal(cfg.Jobs[1])
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(b), `"vpn":true`) {
		t.Errorf("a job of an older file is not written back as it was: %s", b)
	}
}

func TestAJobIgnoresDeniedFilesOnlyWhenAsked(t *testing.T) {
	cfg, err := Load(writeConfig(t, `{"jobs":[
		{"name":"a","left":"/a","right":"/b","state":"a.db","ignoreDenied":true},
		{"name":"b","left":"/a","right":"/b","state":"b.db"}
	]}`))
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.Jobs[0].IgnoreDenied || cfg.Jobs[1].IgnoreDenied {
		t.Fatalf("ignoreDenied is %v and %v, want true and false", cfg.Jobs[0].IgnoreDenied, cfg.Jobs[1].IgnoreDenied)
	}
	// A file written before the switch existed reads back the same.
	b, err := json.Marshal(cfg.Jobs[1])
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "ignoreDenied") {
		t.Errorf("a job with the switch off writes %s", b)
	}
}

func TestAJobChecksBothSidesAfterARunOnlyWhenAsked(t *testing.T) {
	cfg, err := Load(writeConfig(t, `{"jobs":[
		{"name":"a","left":"/a","right":"/b","state":"a.db","checkAfterRun":true},
		{"name":"b","left":"/a","right":"/b","state":"b.db"}
	]}`))
	if err != nil {
		t.Fatal(err)
	}
	if !cfg.Jobs[0].CheckAfterRun || cfg.Jobs[1].CheckAfterRun {
		t.Fatalf("checkAfterRun is %v and %v, want true and false", cfg.Jobs[0].CheckAfterRun, cfg.Jobs[1].CheckAfterRun)
	}
	b, err := json.Marshal(cfg.Jobs[1])
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "checkAfterRun") {
		t.Errorf("a job with the switch off writes %s", b)
	}
	if StartingValues().CheckAfterRun {
		t.Error("a new job starts with the check switched on")
	}
}

func TestAJobSetsHowLongARunWaitsForALostConnection(t *testing.T) {
	cfg, err := Load(writeConfig(t, `{"jobs":[
		{"name":"a","left":"/a","right":"/b","state":"a.db","reconnectTries":20,"reconnectPause":"10m"},
		{"name":"b","left":"/a","right":"/b","state":"b.db"}
	]}`))
	if err != nil {
		t.Fatal(err)
	}
	own, err := cfg.Jobs[0].Options()
	if err != nil {
		t.Fatal(err)
	}
	if own.Compare.ReconnectTries != 20 || own.Compare.ReconnectPause != 10*time.Minute {
		t.Errorf("the job waits %d tries up to %s apart, want 20 up to 10m0s", own.Compare.ReconnectTries, own.Compare.ReconnectPause)
	}
	bare, err := cfg.Jobs[1].Options()
	if err != nil {
		t.Fatal(err)
	}
	if bare.Compare.ReconnectTries != 6 || bare.Compare.ReconnectPause != time.Minute {
		t.Errorf("a job that says nothing waits %d tries up to %s apart, want 6 up to 1m0s", bare.Compare.ReconnectTries, bare.Compare.ReconnectPause)
	}
	b, err := json.Marshal(cfg.Jobs[1])
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "reconnect") {
		t.Errorf("a job that says nothing writes %s", b)
	}
	if s := StartingValues(); s.ReconnectTries != 6 || s.ReconnectPause != "1m0s" {
		t.Errorf("a new job starts with %d tries up to %s apart, want 6 up to 1m0s", s.ReconnectTries, s.ReconnectPause)
	}
}

func TestAWaitForALostConnectionOutsideItsLimitsIsRefused(t *testing.T) {
	for _, field := range []string{
		`"reconnectTries":-1`,
		`"reconnectTries":101`,
		`"reconnectPause":"2s"`,
		`"reconnectPause":"2h"`,
		`"reconnectPause":"soon"`,
	} {
		_, err := Load(writeConfig(t, `{"jobs":[{"name":"a","left":"/a","right":"/b","state":"a.db",`+field+`}]}`))
		name, _, _ := strings.Cut(strings.Trim(field, `"`), `"`)
		if err == nil || !strings.Contains(err.Error(), name) {
			t.Errorf("%s loads with %v, want a refusal that names %s", field, err, name)
		}
	}
	for _, field := range []string{`"reconnectTries":1`, `"reconnectTries":100`, `"reconnectPause":"5s"`, `"reconnectPause":"1h"`} {
		if _, err := Load(writeConfig(t, `{"jobs":[{"name":"a","left":"/a","right":"/b","state":"a.db",`+field+`}]}`)); err != nil {
			t.Errorf("%s is refused: %v", field, err)
		}
	}
}
