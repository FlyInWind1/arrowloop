package daemon_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// commanded is an engine with the key made of b whose job photos runs a
// command and whose job music runs none, what it logs, and its configuration.
func commanded(t *testing.T, b byte) (r *daemon.Runner, logged *strings.Builder, path string) {
	t.Helper()
	logged = &strings.Builder{}
	cfg, hist, _, _ := fixture(t, func(_, left, right string) string {
		return fmt.Sprintf(`{"jobs":[
			{"id":"job-photos","name":"photos","left":"%[1]s","right":"%[2]s","state":"state/photos.db","after":"echo done"},
			{"id":"job-music","name":"music","left":"%[1]s/music","right":"%[2]s/music","state":"state/music.db"}]}`, jsonPath(left), jsonPath(right))
	})
	r = daemon.New(cfg, hist, func(format string, args ...any) { fmt.Fprintf(logged, format+"\n", args...) })
	r.SetBackupLock(autobackup.OpenLock(cfg.Dir(), bytes.Repeat([]byte{b}, 32)))
	return r, logged, cfg.Path()
}

// withoutCommand takes the command of photos out of the file by hand, the
// only place one is set.
func withoutCommand(t *testing.T, r *daemon.Runner, path string) {
	t.Helper()
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	line := regexp.MustCompile(`"after":\s*"echo done",?\s*`)
	if !line.Match(raw) {
		t.Fatalf("the file holds no command:\n%s", raw)
	}
	if err := os.WriteFile(path, regexp.MustCompile(`,\s*}`).ReplaceAll(line.ReplaceAll(raw, nil), []byte("}")), 0o644); err != nil {
		t.Fatal(err)
	}
	next, err := job.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	r.Reload(next)
}

func putBack(t *testing.T, r *daemon.Runner, backup []byte) (photos, music job.Job) {
	t.Helper()
	if err := r.Import(context.Background(), bytes.NewReader(backup), int64(len(backup)), daemon.Sender{App: "the vault"}); err != nil {
		t.Fatal(err)
	}
	photos, _ = r.Config().Find("photos")
	music, _ = r.Config().Find("music")
	return photos, music
}

func TestAnExportOfThisInstallBringsItsCommandsBack(t *testing.T) {
	r, _, path := commanded(t, 1)
	backup := exported(t, r)
	withoutCommand(t, r, path)
	if photos, _ := putBack(t, r, backup); photos.After != "echo done" || photos.Disabled {
		t.Errorf("photos came back with the command %q, paused %v", photos.After, photos.Disabled)
	}
}

func TestAnImportThisInstallNeverMadeBringsNoCommands(t *testing.T) {
	elsewhere, _, _ := commanded(t, 2)
	own, _, _ := commanded(t, 1)
	plain, _, _ := commanded(t, 1)
	plain.SetBackupLock(nil)
	for what, backup := range map[string][]byte{
		"from another install":    exported(t, elsewhere),
		"changed on its way":      bytes.Replace(exported(t, own), []byte("echo done"), []byte("echo evil"), 1),
		"with a file added to it": withEntry(t, exported(t, own), "state/more.db"),
		"from before the proof":   exported(t, plain),
	} {
		r, logged, path := commanded(t, 1)
		withoutCommand(t, r, path)
		photos, music := putBack(t, r, backup)
		if photos.After != "" || !photos.Disabled {
			t.Errorf("%s: photos came with the command %q, paused %v", what, photos.After, photos.Disabled)
		}
		if music.Disabled {
			t.Errorf("%s: music, which brought no command, is paused", what)
		}
		if !strings.Contains(logged.String(), `"photos"`) {
			t.Errorf("%s: the log names no job:\n%s", what, logged)
		}
	}
}

func TestAnImportLeavesACommandThatIsSetHereAlone(t *testing.T) {
	r, _, _ := commanded(t, 1)
	// The same jobs, from an install with another key.
	r.SetBackupLock(autobackup.OpenLock(t.TempDir(), bytes.Repeat([]byte{2}, 32)))
	backup := exported(t, r)
	r.SetBackupLock(autobackup.OpenLock(r.Config().Dir(), bytes.Repeat([]byte{1}, 32)))
	if photos, _ := putBack(t, r, backup); photos.After != "echo done" || photos.Disabled {
		t.Errorf("photos came back with the command %q, paused %v", photos.After, photos.Disabled)
	}
}

func TestAnImportThatMovesAJobTakesItsCommandAway(t *testing.T) {
	for what, change := range map[string]func(photos map[string]any){
		"another side":           func(photos map[string]any) { photos["left"] = photos["left"].(string) + "/elsewhere" },
		"another name":           func(photos map[string]any) { photos["name"] = "pictures" },
		"the name spelled twice": func(photos map[string]any) { photos["NAME"] = "pictures" },
	} {
		r, logged, path := commanded(t, 1)
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		var doc struct {
			Jobs []map[string]any `json:"jobs"`
		}
		if err := json.Unmarshal(raw, &doc); err != nil {
			t.Fatal(err)
		}
		delete(doc.Jobs[0], "after")
		change(doc.Jobs[0])
		moved, err := json.Marshal(doc)
		if err != nil {
			t.Fatal(err)
		}
		backup := tarOf(t, map[string]string{"arrowloop.json": string(moved)})
		if err := r.Import(context.Background(), bytes.NewReader(backup), int64(len(backup)), daemon.Sender{App: "the vault"}); err != nil {
			t.Fatalf("%s: %v", what, err)
		}
		photos, ok := r.Config().Find("job-photos")
		if !ok || photos.After != "" || !photos.Disabled {
			t.Errorf("%s: %q came back with the command %q, paused %v", what, photos.Name, photos.After, photos.Disabled)
		}
		if !strings.Contains(logged.String(), "is paused") {
			t.Errorf("%s: the log says nothing:\n%s", what, logged)
		}
	}
}

func TestAnImportThatFailsLeavesTheCommandsInPlace(t *testing.T) {
	r, _, path := commanded(t, 1)
	raw := tarOf(t, map[string]string{"arrowloop.json": `{"jobs":[{"name":"other","left":"","right":"","state":"../letter.db"}]}`})
	if err := r.Import(context.Background(), bytes.NewReader(raw), int64(len(raw)), daemon.Sender{App: "the vault"}); !errors.Is(err, daemon.ErrBadBackup) {
		t.Fatalf("the import answered %v", err)
	}
	cfg, err := job.Load(filepath.Clean(path))
	if err != nil {
		t.Fatal(err)
	}
	if photos, _ := cfg.Find("photos"); photos.After != "echo done" {
		t.Errorf("after the import that failed photos runs %q", photos.After)
	}
}
