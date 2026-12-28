package job_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// write puts one configuration on disk and loads it.
func write(t *testing.T, body string) *job.Config {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "arrowloop.json")
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	cfg, err := job.Load(path)
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	return cfg
}

const sides = `"left":"/tmp/a","right":"/tmp/b","state":"a.db"`

// effective is what a job runs with, as far as a defaults block could reach.
func effective(t *testing.T, j job.Job) string {
	t.Helper()
	o, err := j.Options()
	if err != nil {
		t.Fatalf("options of %s: %v", j.Name, err)
	}
	c := o.Compare
	fold := "ask"
	if o.ForceFoldCase != nil {
		fold = fmt.Sprint(*o.ForceFoldCase)
	}
	return fmt.Sprintf(
		"direction %v mode %v schedule %q transfers %d modWindow %s quiet %s brakes %d/%d/%d emptyDirs %v metadata %v foldCase %s keepVersions %d reconnect %s refused %v",
		c.Direction, c.Mode, j.Schedule, c.Transfers, c.ModWindow, c.QuietPeriod,
		c.BrakePercent, c.ChangePercent, c.BrakeFloor, o.EmptyDirs, o.Metadata,
		fold, j.KeepVersions, c.ReconnectFor, j.Refused() != nil,
	)
}

// Each file with a defaults block runs its jobs exactly as the same file does
// with every value written on the job that took it, both as loaded and as the
// converted file reads on the next start.
func TestADefaultsBlockMovesIntoTheJobs(t *testing.T) {
	for _, c := range []struct {
		name, defaults, jobs, written string
	}{{
		name:     "a job that says nothing takes every default",
		defaults: `{"transfers": 8, "modWindow": "3s", "quietPeriod": "1m", "brakePercent": 30, "changePercent": 20, "brakeFloor": 4, "emptyDirs": true, "metadata": true, "foldCase": true, "keepVersions": 3, "schedule": "0 3 * * *"}`,
		jobs:     `{"name":"x",` + sides + `}`,
		written:  `{"name":"x","transfers": 8, "modWindow": "3s", "quietPeriod": "1m", "brakePercent": 30, "changePercent": 20, "brakeFloor": 4, "emptyDirs": true, "metadata": true, "foldCase": true, "keepVersions": 3, "schedule": "0 3 * * *",` + sides + `}`,
	}, {
		name:     "a job keeps what it says",
		defaults: `{"transfers": 8, "brakePercent": 30, "schedule": "0 3 * * *"}`,
		jobs:     `{"name":"x","transfers":2,"brakePercent":90,"schedule":"0 5 * * *",` + sides + `}`,
		written:  `{"name":"x","transfers":2,"brakePercent":90,"schedule":"0 5 * * *",` + sides + `}`,
	}, {
		name:     "off and zero are answers",
		defaults: `{"emptyDirs": true, "metadata": true, "foldCase": true, "brakePercent": 50, "changePercent": 50, "brakeFloor": 10}`,
		jobs:     `{"name":"x","emptyDirs":false,"metadata":false,"foldCase":false,"brakePercent":0,"changePercent":0,"brakeFloor":0,` + sides + `}`,
		written:  `{"name":"x","foldCase":false,"brakePercent":0,"changePercent":0,"brakeFloor":0,` + sides + `}`,
	}, {
		name:     "a zero count or an empty duration was unset",
		defaults: `{"transfers": 8, "keepVersions": 3, "modWindow": "3s"}`,
		jobs:     `{"name":"x","transfers":0,"keepVersions":0,"modWindow":"",` + sides + `}`,
		written:  `{"name":"x","transfers":8,"keepVersions":3,"modWindow":"3s",` + sides + `}`,
	}, {
		name:     "an empty schedule runs only when asked",
		defaults: `{"schedule": "0 3 * * *"}`,
		jobs:     `{"name":"asked","schedule":"",` + sides + `},{"name":"quiet",` + sides + `}`,
		written:  `{"name":"asked",` + sides + `},{"name":"quiet","schedule":"0 3 * * *",` + sides + `}`,
	}, {
		name:     "direction and mode go together",
		defaults: `{"direction": "leftToRight", "mode": "mirror"}`,
		jobs:     `{"name":"follows",` + sides + `},{"name":"back","direction":"rightToLeft",` + sides + `},{"name":"both","direction":"both",` + sides + `}`,
		written:  `{"name":"follows","direction":"leftToRight","mode":"mirror",` + sides + `},{"name":"back","direction":"rightToLeft",` + sides + `},{"name":"both",` + sides + `}`,
	}, {
		name:     "a mirror without its own direction stays refused",
		defaults: `{"direction": "leftToRight"}`,
		jobs:     `{"name":"mirror","mode":"mirror",` + sides + `},{"name":"plain",` + sides + `}`,
		written:  `{"name":"mirror","mode":"mirror",` + sides + `},{"name":"plain","direction":"leftToRight",` + sides + `}`,
	}} {
		t.Run(c.name, func(t *testing.T) {
			path := filepath.Join(t.TempDir(), "arrowloop.json")
			body := `{"defaults":` + c.defaults + `,"jobs":[` + c.jobs + `]}`
			if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
				t.Fatalf("write: %v", err)
			}
			loaded, err := job.Load(path)
			if err != nil {
				t.Fatalf("load: %v", err)
			}
			if raw, _ := os.ReadFile(path); strings.Contains(string(raw), `"defaults"`) {
				t.Fatalf("the converted file still has a defaults block:\n%s", raw)
			}
			again, err := job.Load(path)
			if err != nil {
				t.Fatalf("the converted file does not load: %v", err)
			}
			want := write(t, `{"jobs":[`+c.written+`]}`)
			for _, w := range want.Jobs {
				for _, got := range []*job.Config{loaded, again} {
					j, ok := got.Find(w.Name)
					if !ok {
						t.Fatalf("the job %s went missing", w.Name)
					}
					if g, e := effective(t, j), effective(t, w); g != e {
						t.Errorf("%s runs with\n%s\nwant\n%s", w.Name, g, e)
					}
				}
			}
		})
	}
}

// The file as it was goes into the automatic backups, once, so the settings
// import can put it back.
func TestTheFileWithDefaultsIsBackedUpOnce(t *testing.T) {
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	body := []byte(`{"defaults":{"transfers":8},"jobs":[{"name":"x",` + sides + `}]}`)
	if err := os.WriteFile(path, body, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	cfg, err := job.Load(path)
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	if _, err := job.Load(path); err != nil {
		t.Fatalf("load again: %v", err)
	}
	files, err := autobackup.List(cfg.BackupDir())
	if err != nil || len(files) != 1 {
		t.Fatalf("the backups are %v (%v), want one", files, err)
	}
	kept, err := autobackup.Read(cfg.BackupDir(), files[0].Name)
	if err != nil || !bytes.Equal(kept, body) {
		t.Errorf("the backup holds %s (%v), want the file as it was", kept, err)
	}
}

// Without a backup the file stays as it is, and the jobs run with the defaults
// until a later start converts it.
func TestWithoutABackupTheFileKeepsItsDefaults(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "arrowloop.json")
	if err := os.WriteFile(filepath.Join(dir, "blocked"), nil, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	body := []byte(`{"autoBackup":{"folder":"blocked"},"defaults":{"transfers":8},"jobs":[{"name":"x",` + sides + `}]}`)
	if err := os.WriteFile(path, body, 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	cfg, err := job.Load(path)
	if err != nil {
		t.Fatalf("load: %v", err)
	}
	if cfg.Jobs[0].Transfers != 8 {
		t.Errorf("transfers is %d, the defaults said 8", cfg.Jobs[0].Transfers)
	}
	if raw, _ := os.ReadFile(path); !bytes.Equal(raw, body) {
		t.Errorf("the file was rewritten without a backup:\n%s", raw)
	}
}

func TestABadDefaultIsRefusedLikeAnythingElse(t *testing.T) {
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	body := `{
		"defaults": {"quietPeriod": "not a duration"},
		"jobs": [{"name":"x",` + sides + `}]
	}`
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if _, err := job.Load(path); err == nil {
		t.Error("a default that makes every job invalid was accepted")
	}
}

// An older interface sends the defaults with the other settings.
func TestSavedSettingsLeaveTheDefaultsOut(t *testing.T) {
	cfg := write(t, `{"jobs": [{"name":"x",`+sides+`}]}`)
	next, err := cfg.SaveSettings(map[string]any{
		"bwlimit":  "2M",
		"defaults": map[string]any{"transfers": 8},
	})
	if err != nil {
		t.Fatalf("save: %v", err)
	}
	if next.BwLimit != "2M" {
		t.Errorf("bwlimit is %q, want 2M", next.BwLimit)
	}
	if next.Jobs[0].Transfers != 0 {
		t.Errorf("the job took transfers %d from the defaults sent", next.Jobs[0].Transfers)
	}
	if settings, _ := next.SettingsAsMap(); settings["defaults"] != nil {
		t.Errorf("the file took the defaults: %v", settings["defaults"])
	}
}

// A job written with the starting values runs as one that leaves them out,
// apart from the brakes.
func TestANewJobStartsFromTheEnginesOwnValues(t *testing.T) {
	values, err := json.Marshal(job.StartingValues())
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var fresh map[string]any
	if err := json.Unmarshal(values, &fresh); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	fresh["name"], fresh["left"], fresh["right"], fresh["state"] = "fresh", "/tmp/a", "/tmp/b", "a.db"
	doc, _ := json.Marshal(map[string]any{"jobs": []any{fresh}})
	started := write(t, string(doc))
	bare := write(t, `{"jobs":[{"name":"bare","brakePercent":0,"changePercent":0,"emptyGuard":false,`+sides+`}]}`)

	if g, e := effective(t, started.Jobs[0]), effective(t, bare.Jobs[0]); g != e {
		t.Errorf("a job with the starting values runs with\n%s\nwant\n%s", g, e)
	}
	if started.Jobs[0].SettleFor() != bare.Jobs[0].SettleFor() {
		t.Errorf("the watcher waits %s, want %s", started.Jobs[0].SettleFor(), bare.Jobs[0].SettleFor())
	}
}

// The override stays a pointer all the way to the engine, so "not set" (ask
// the backends) can be told from false (match case exactly).
func TestTheCaseOverrideReachesTheEngine(t *testing.T) {
	yes := write(t, `{
		"jobs": [{"name":"x","foldCase":true,`+sides+`}]
	}`)
	if yes.Jobs[0].FoldCase == nil || !*yes.Jobs[0].FoldCase {
		t.Fatalf("foldCase true did not survive loading: %v", yes.Jobs[0].FoldCase)
	}
	opt, err := yes.Jobs[0].Options()
	if err != nil {
		t.Fatalf("options: %v", err)
	}
	if opt.ForceFoldCase == nil || !*opt.ForceFoldCase {
		t.Errorf("the override did not reach the engine: %v", opt.ForceFoldCase)
	}

	// And the ordinary job asks the backends rather than being told.
	plain := write(t, `{"jobs": [{"name":"x",`+sides+`}]}`)
	plainOpt, err := plain.Jobs[0].Options()
	if err != nil {
		t.Fatalf("options: %v", err)
	}
	if plainOpt.ForceFoldCase != nil {
		t.Errorf("a job that said nothing arrived with an override: %v", plainOpt.ForceFoldCase)
	}
}

func TestANamedExcludeSetReachesTheJobThatAsksForIt(t *testing.T) {
	cfg := write(t, `{
		"excludeSets": {"junk": ["*.tmp", "Thumbs.db"], "media": ["*.iso"]},
		"jobs": [{"name":"x","exclude":["own.txt"],"excludeSets":["junk"],`+sides+`}]
	}`)

	got := cfg.Jobs[0].Exclude
	want := map[string]bool{"own.txt": true, "*.tmp": true, "Thumbs.db": true}
	if len(got) != len(want) {
		t.Fatalf("the job ended up with %v", got)
	}
	for _, p := range got {
		if !want[p] {
			t.Errorf("unexpected pattern %q; the media set was not asked for", p)
		}
	}
}

// A set adds to the job's own list rather than replacing it.
func TestTheJobsOwnPatternsAreKept(t *testing.T) {
	cfg := write(t, `{
		"excludeSets": {"junk": ["*.tmp"]},
		"jobs": [{"name":"x","exclude":["private/**"],"excludeSets":["junk"],`+sides+`}]
	}`)
	var found bool
	for _, p := range cfg.Jobs[0].Exclude {
		if p == "private/**" {
			found = true
		}
	}
	if !found {
		t.Errorf("the job's own pattern was lost: %v", cfg.Jobs[0].Exclude)
	}
}

// A filter that silently matches nothing would sync what somebody asked to
// leave alone.
func TestASetNobodyDefinedIsRefused(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "arrowloop.json")
	body := `{
		"excludeSets": {"junk": ["*.tmp"]},
		"jobs": [{"name":"x","excludeSets":["typo"],` + sides + `}]
	}`
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	_, err := job.Load(path)
	if err == nil {
		t.Fatal("a job asking for a set that does not exist was accepted")
	}
	if !strings.Contains(err.Error(), "typo") {
		t.Errorf("the refusal does not name the set that is missing: %v", err)
	}
	// The interface calls them shared lists, and the refusal is shown there.
	if !strings.Contains(err.Error(), "shared list") {
		t.Errorf("the refusal does not call it a shared list: %v", err)
	}
}

func TestThePhonesLanguageIsKeptWithTheSettings(t *testing.T) {
	cfg := write(t, `{"jobs": [{"name":"a",`+sides+`}]}`)
	next, err := cfg.SaveSettings(map[string]any{"language": "fr"})
	if err != nil {
		t.Fatalf("save the language: %v", err)
	}
	if next.Language != "fr" {
		t.Errorf("language = %q, want fr", next.Language)
	}
	settings, err := next.SettingsAsMap()
	if err != nil || settings["language"] != "fr" {
		t.Errorf("the settings read back as %v (%v), want language fr", settings, err)
	}
}

func TestThePhonesSpeedUnitIsKeptWithTheSettings(t *testing.T) {
	cfg := write(t, `{"jobs": [{"name":"a",`+sides+`}]}`)
	next, err := cfg.SaveSettings(map[string]any{"speedUnit": "bits"})
	if err != nil {
		t.Fatalf("save the unit: %v", err)
	}
	if settings, err := next.SettingsAsMap(); err != nil || settings["speedUnit"] != "bits" {
		t.Errorf("the settings read back as %v (%v), want speedUnit bits", settings, err)
	}
}

func TestTheFileKeptBeforeAConversionIsLockedLikeAnyBackup(t *testing.T) {
	key := bytes.Repeat([]byte{7}, 32)
	sealed.Use(key, true)
	t.Cleanup(func() { sealed.Use(nil, false) })
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	if err := os.WriteFile(path, []byte(`{"defaults":{"transfers":8},"jobs":[{"name":"photos",`+sides+`}]}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := autobackup.OpenLock(filepath.Dir(path), key).Set("app", "open sesame"); err != nil {
		t.Fatal(err)
	}
	cfg, err := job.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(cfg.Raw(), []byte("defaults")) {
		t.Fatalf("the file was not converted: %s", cfg.Raw())
	}
	files, err := autobackup.List(cfg.BackupDir())
	if err != nil || len(files) != 1 {
		t.Fatalf("backups: %v, %v", files, err)
	}
	doc, err := autobackup.Read(cfg.BackupDir(), files[0].Name)
	if err != nil {
		t.Fatal(err)
	}
	if _, locked := security.BackupMark(doc); !locked {
		t.Errorf("anyone can read the backup: %s", doc)
	}
}
