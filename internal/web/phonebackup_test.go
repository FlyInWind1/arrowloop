package web_test

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/remotes"
)

// phoneBackup is the file the phone app exports: what GET /api/settings and
// GET /api/config answered, here as a v2.9.7 engine did for a file with a
// defaults block and an ntfy channel.
func phoneBackup(h *harness, extra map[string]any) string {
	settings := `{"defaults":{"brakePercent":30,"direction":"leftToRight","mode":"mirror","schedule":"0 3 * * *"},` +
		`"notify":{"channels":[{"id":"phone","kind":"ntfy","enabled":true,"on":"failure","ntfy":{"url":"********"}}]},` +
		`"newJob":{"direction":"both"},"listFiles":{}}`
	config := fmt.Sprintf(`{"jobs":[{"id":"0d1a7dbba78f","left":"%[1]s/left","name":"photos","right":"%[1]s/right","state":"state/0d1a7dbba78f.db"}],"groups":[]}`,
		filepath.ToSlash(h.dir))
	file := map[string]any{
		"kind":     "arrowloop-settings",
		"version":  1,
		"settings": json.RawMessage(settings),
		"config":   json.RawMessage(config),
	}
	for k, v := range extra {
		file[k] = v
	}
	out, _ := json.Marshal(file)
	return string(out)
}

func restoreFile(t *testing.T, h *harness, file, password string) (int, string) {
	t.Helper()
	resp := h.post(t, "/api/config/restore", asJSON(t, map[string]string{"doc": file, "password": password}))
	defer resp.Body.Close()
	body, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(body)
}

func TestThePhonesOwnBackupRestoresWithWhatItsDefaultsGaveTheJobs(t *testing.T) {
	h := engineFor(t, `{"jobs":[],"history":"%[1]s/history.db"}`)
	if status, body := restoreFile(t, h, phoneBackup(h, nil), ""); status != http.StatusOK {
		t.Fatalf("the restore = %d %s", status, body)
	}
	j, ok := h.runner.Config().Find("photos")
	if !ok {
		t.Fatal("the job did not come back")
	}
	o, err := j.Options()
	if err != nil {
		t.Fatal(err)
	}
	if j.Direction != "leftToRight" || j.Mode != "mirror" || j.Schedule != "0 3 * * *" || o.Compare.BrakePercent != 30 {
		t.Errorf("the job came back as %s/%s on %q with brake %d%%", j.Direction, j.Mode, j.Schedule, o.Compare.BrakePercent)
	}
}

// The backup holds placeholders for the secrets, which a fresh engine has
// nothing to fill in for.
func TestAChannelWhoseSecretStayedOnTheOldPhoneComesBackSwitchedOff(t *testing.T) {
	h := engineFor(t, `{"jobs":[],"history":"%[1]s/history.db"}`)
	if status, body := restoreFile(t, h, phoneBackup(h, nil), ""); status != http.StatusOK {
		t.Fatalf("the restore = %d %s", status, body)
	}
	channels := h.runner.Config().Notify.Channels
	if len(channels) != 1 || channels[0].Enabled || channels[0].Ntfy.URL != "" {
		t.Errorf("the channel came back as %+v", channels)
	}
	if _, ok := h.runner.Config().Find("photos"); !ok {
		t.Error("the jobs did not come back beside the channel")
	}
}

func TestThePhonesOwnBackupBringsItsTargetsBack(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	_, out := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":"open sesame"}`)
	var key struct{ AppKey, Targets json.RawMessage }
	if err := json.Unmarshal([]byte(out), &key); err != nil {
		t.Fatal(err)
	}
	if err := remotes.Delete("nas"); err != nil {
		t.Fatal(err)
	}
	file := phoneBackup(h.harness, map[string]any{"appKey": key.AppKey, "targets": key.Targets})

	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": file, "password": "wrong"}))
	if status != http.StatusBadRequest || !strings.Contains(body, "backup-password") {
		t.Fatalf("a wrong password = %d %s", status, body)
	}
	if j, _ := h.runner.Config().Find("photos"); j.Direction == "leftToRight" {
		t.Error("a wrong password replaced the jobs")
	}
	status, body = sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": file, "password": "open sesame"}))
	if status != http.StatusOK {
		t.Fatalf("the restore = %d %s", status, body)
	}
	if got := remotes.Sections()["nas"]; got["host"] != "nas.lan" {
		t.Errorf("the target came back as %v", got)
	}
}

func TestAnOlderPhoneBackupWithItsSecretsInTheClearStillRestores(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	var backup struct{ AppKey json.RawMessage }
	if err := json.Unmarshal(h.backupOf(t, backedUpKey, ""), &backup); err != nil {
		t.Fatal(err)
	}
	targets := map[string]any{"plain": map[string]map[string]string{"nas": {"type": "sftp", "host": "nas.lan"}}}
	if err := remotes.Delete("nas"); err != nil {
		t.Fatal(err)
	}
	file := phoneBackup(h.harness, map[string]any{"appKey": backup.AppKey, "targets": targets})
	if status, body := restoreFile(t, h.harness, file, ""); status != http.StatusOK {
		t.Fatalf("the restore = %d %s", status, body)
	}
	if got := remotes.Sections()["nas"]; got["host"] != "nas.lan" {
		t.Errorf("the target came back as %v", got)
	}
	if !bytes.Equal(h.staged(t), backedUpKey) {
		t.Errorf("the next start would take %x", h.staged(t))
	}
}

// A backup exported without a password carries no secrets, so the targets and
// the key already here stay as they are.
func TestAPhoneBackupWithoutSecretsLeavesTheTargetsAndTheKeyHere(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	if status, body := restoreFile(t, h.harness, phoneBackup(h.harness, nil), ""); status != http.StatusOK {
		t.Fatalf("the restore = %d %s", status, body)
	}
	if got := remotes.Sections()["nas"]; got["pass"] == "" {
		t.Errorf("the target here came back as %v", got)
	}
	if h.staged(t) != nil {
		t.Errorf("the next start would take %x", h.staged(t))
	}
	if _, ok := h.runner.Config().Find("photos"); !ok {
		t.Error("the jobs did not come back")
	}
}
