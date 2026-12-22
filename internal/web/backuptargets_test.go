package web_test

import (
	"bytes"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/signin"

	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

func savedNAS(t *testing.T) {
	t.Helper()
	withRcloneConfig(t)
	if err := remotes.Save("nas", "sftp", map[string]string{"host": "nas.lan", "user": "anna", "pass": "secret"}); err != nil {
		t.Fatal(err)
	}
}

// olderBackup is the harness's setup as older versions downloaded it,
// with a password on the key and the targets alone.
func (h keyHarness) olderBackup(t *testing.T, password string) string {
	t.Helper()
	doc, err := remotes.AddToBackup(h.backupOf(t, testKey, password), password)
	if err != nil {
		t.Fatal(err)
	}
	return string(doc)
}

func TestAnOlderLockedBackupBringsTheTargetsBack(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	backup := h.olderBackup(t, "open sesame")
	if err := remotes.Delete("nas"); err != nil {
		t.Fatal(err)
	}
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": backup, "password": "open sesame"}))
	if status != http.StatusOK {
		t.Fatalf("the restore = %d %s", status, body)
	}
	if got := remotes.Sections()["nas"]; got["host"] != "nas.lan" || got["pass"] == "" {
		t.Errorf("the target came back as %v", got)
	}
}

func TestAnOlderBackupWithItsSecretsInTheClearStillRestores(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	backup, err := security.AddBackupTargets(h.backupOf(t, backedUpKey, ""), []byte(`{"nas":{"type":"sftp","host":"nas.lan"}}`), "")
	if err != nil {
		t.Fatal(err)
	}
	if err := remotes.Delete("nas"); err != nil {
		t.Fatal(err)
	}
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": string(backup), "password": ""}))
	if status != http.StatusOK {
		t.Fatalf("the restore = %d %s", status, body)
	}
	if got := remotes.Sections()["nas"]; got["host"] != "nas.lan" {
		t.Errorf("the target came back as %v", got)
	}
	if !bytes.Equal(h.staged(t), backedUpKey) {
		t.Errorf("the next start would take %x", h.staged(t))
	}
}

func TestAWrongPasswordPutsNoTargetBack(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	backup := h.olderBackup(t, "open sesame")
	if err := remotes.Delete("nas"); err != nil {
		t.Fatal(err)
	}
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": backup, "password": "wrong"}))
	if status != http.StatusBadRequest || !strings.Contains(body, "backup-password") {
		t.Errorf("a wrong password = %d %s", status, body)
	}
	if _, ok := remotes.Sections()["nas"]; ok {
		t.Error("a wrong password put the target back anyway")
	}
}

func TestABackupWithATargetThatCannotBeWrittenReplacesNothing(t *testing.T) {
	h := keyServer(t, "", testKey)
	withRcloneConfig(t)
	before, err := os.ReadFile(h.configPath)
	if err != nil {
		t.Fatal(err)
	}
	doc := `{"targets":{"plain":{"leftover":{"host":"nas.lan"}}},"jobs":[]}`
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": doc, "password": ""}))
	if status != http.StatusBadRequest || !strings.Contains(body, "has no type") {
		t.Errorf("the restore = %d %s", status, body)
	}
	if after, _ := os.ReadFile(h.configPath); !bytes.Equal(before, after) {
		t.Errorf("a refused restore replaced the configuration with %s", after)
	}
}

func TestAnAutomaticBackupIsReadAfterSigningIn(t *testing.T) {
	h := keyServer(t, keyPassword, testKey)
	savedNAS(t)
	if err := h.runner.BackUp(time.Now()); err != nil {
		t.Fatal(err)
	}
	path := "/api/config/backups/" + h.runner.Backups().Files[0].Name
	c := sameSite()
	if status, body := sendKey(t, c, h.srv, http.MethodGet, path, ""); status != http.StatusUnauthorized {
		t.Errorf("the backup before signing in = %d %s", status, body)
	}
	sendKey(t, c, h.srv, http.MethodPost, signin.APIPrefix+"login", `{"password":"`+keyPassword+`"}`)
	if status, body := sendKey(t, c, h.srv, http.MethodGet, path, ""); status != http.StatusOK || !strings.Contains(body, "photos") {
		t.Errorf("the backup after signing in = %d %s", status, body)
	}
}
