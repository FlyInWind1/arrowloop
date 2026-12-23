package web_test

import (
	"encoding/json"
	"net/http"
	"os"
	"path"
	"path/filepath"
	"testing"
	"time"

	"github.com/rclone/rclone/fs/config"

	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
)

const planted = "# planted\n"

// jobInto adds a job in the interface that mirrors a folder holding files of
// the same names as ArrowLoop's own to the side into, and runs it once.
func (h *harness) jobInto(t *testing.T, into string) {
	t.Helper()
	// Outside the test's own folder, or it would lie inside a side above the
	// configuration.
	from, err := os.MkdirTemp("", "arrowloop-from")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.RemoveAll(from) })
	for _, sub := range []string{"", filepath.Base(h.dir)} {
		write(t, from, path.Join(sub, "arrowloop.json"), planted)
		write(t, from, path.Join(sub, "rclone.conf"), planted)
	}
	write(t, from, "notes.txt", "hello")
	job, err := json.Marshal(map[string]any{
		"name": "into", "left": from, "right": into, "direction": "leftToRight", "quietPeriod": "0s",
	})
	if err != nil {
		t.Fatal(err)
	}
	resp := h.post(t, "/api/jobs", string(job))
	resp.Body.Close()
	if resp.StatusCode != http.StatusCreated {
		t.Fatalf("add the job: %s", resp.Status)
	}
	resp = h.post(t, "/api/jobs/into/run", `{}`)
	resp.Body.Close()
	if resp.StatusCode != http.StatusAccepted {
		t.Fatalf("run the job: %s", resp.Status)
	}
	waitForRun(t, h, 1)
}

// ownFolder gives the harness an rclone.conf beside its configuration, as in
// a container, and guards the folder as a start does.
func ownFolder(t *testing.T, h *harness) {
	t.Helper()
	if err := useRcloneConfig(filepath.Join(h.dir, "rclone.conf")); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := useRcloneConfig(testRcloneConf); err != nil {
			t.Error(err)
		}
	})
	if err := ownfiles.Keep(h.configPath); err != nil {
		t.Fatal(err)
	}
}

func TestAJobFromTheInterfaceCannotReplaceTheConfiguration(t *testing.T) {
	for name, side := range map[string]func(dir string) string{
		"plain":  func(dir string) string { return dir },
		"inline": func(dir string) string { return `:local:` + dir },
		"alias":  func(dir string) string { return `:alias,remote="` + dir + `":` },
		"above":  filepath.Dir,
	} {
		t.Run(name, func(t *testing.T) {
			h := newHarness(t)
			ownFolder(t, h)
			h.jobInto(t, side(filepath.ToSlash(h.dir)))
			for _, own := range []string{h.configPath, config.GetConfigPath()} {
				if body, err := os.ReadFile(own); err != nil || string(body) == planted {
					t.Errorf("%s holds %q after the run (%v)\n%s", own, body, err, h.log)
				}
			}
		})
	}
}

func TestTheOtherFilesOfARunThatMeetsTheConfigurationCross(t *testing.T) {
	h := newHarness(t)
	ownFolder(t, h)
	above := filepath.Dir(h.dir)
	h.jobInto(t, above)
	if _, err := os.Stat(filepath.Join(above, "notes.txt")); err != nil {
		t.Errorf("notes.txt did not cross: %v", err)
	}
	var runs []history.Run
	h.get(t, "/api/history", &runs)
	if runs[0].Skipped != 2 || runs[0].Err != "" {
		t.Errorf("the run recorded %+v", runs[0])
	}
}

func TestTheConfigurationFolderCanBeBackedUp(t *testing.T) {
	h := newHarness(t)
	ownFolder(t, h)
	to := t.TempDir()
	job, err := json.Marshal(map[string]any{
		"name": "backup", "left": h.dir, "right": to, "direction": "leftToRight", "mode": "mirror", "quietPeriod": "0s",
		"exclude": []string{"*.db*"},
	})
	if err != nil {
		t.Fatal(err)
	}
	h.post(t, "/api/jobs", string(job)).Body.Close()
	h.post(t, "/api/jobs/backup/run", `{}`).Body.Close()
	waitForRun(t, h, 1)
	if _, err := os.Stat(filepath.Join(to, "arrowloop.json")); err != nil {
		t.Errorf("the configuration is not in the backup: %v\n%s", err, h.log)
	}
}

func TestArrowLoopStillWritesItsOwnFolder(t *testing.T) {
	h := newHarness(t)
	ownFolder(t, h)
	resp, said := h.put(t, "/api/settings", `{"autoBackup":{"folder":"`+filepath.ToSlash(filepath.Join(h.dir, "saved"))+`"}}`)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("a backup folder in the configuration folder: %s %s", resp.Status, said)
	}
	if err := h.runner.BackUp(time.Now()); err != nil {
		t.Fatal(err)
	}
	if files, err := os.ReadDir(filepath.Join(h.dir, "saved")); err != nil || len(files) != 1 {
		t.Errorf("the backup folder holds %v (%v)", files, err)
	}
	resp, said = h.put(t, "/api/remotes/box?new=1", `{"type":"sftp","settings":{"host":"nas.lan"}}`)
	if resp.StatusCode != http.StatusOK {
		t.Errorf("saving a target: %s %s", resp.Status, said)
	}
}

func TestAJobCannotKeepItsRecordInTheConfiguration(t *testing.T) {
	h := newHarness(t)
	ownFolder(t, h)
	for _, own := range []string{"arrowloop.json", "rclone.conf"} {
		resp := h.post(t, "/api/jobs", `{"name":"`+own+`","left":"/data/a","right":"/data/b","state":"`+own+`"}`)
		resp.Body.Close()
		if resp.StatusCode != http.StatusBadRequest {
			t.Errorf("a record in %s was answered %s", own, resp.Status)
		}
	}
}
