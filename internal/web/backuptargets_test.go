package web_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/signin"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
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

func TestABackupBringsTheTargetsBack(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	status, backup := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":"open sesame"}`)
	if status != http.StatusOK || !strings.Contains(backup, `"targets"`) || strings.Contains(backup, "nas.lan") {
		t.Fatalf("the backup = %d %s", status, backup)
	}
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
	_, backup := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":"open sesame"}`)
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

func TestAnAutomaticBackupIsReadOnlyByAFreshSignIn(t *testing.T) {
	h := keyServer(t, keyPassword, testKey)
	savedNAS(t)
	if err := h.runner.BackUp(time.Now()); err != nil {
		t.Fatal(err)
	}
	c := sameSite()
	sendKey(t, c, h.srv, http.MethodPost, signin.APIPrefix+"login", `{"password":"`+keyPassword+`"}`)
	var state daemon.Backups
	if status, body := sendKey(t, c, h.srv, http.MethodGet, "/api/config/backups", ""); status != http.StatusOK || json.Unmarshal([]byte(body), &state) != nil || len(state.Files) != 1 {
		t.Fatalf("the backups = %d %s", status, body)
	}
	path := "/api/config/backups/" + state.Files[0].Name
	status, body := sendKey(t, c, h.srv, http.MethodPost, signin.APIPrefix+"me/tokens", `{"name":"everything","scopes":["all"]}`)
	if status != http.StatusOK {
		t.Fatalf("making a token = %d %s", status, body)
	}
	var token struct{ Value string }
	_ = json.Unmarshal([]byte(body), &token)

	status, body = sendKey(t, &http.Client{}, h.srv, http.MethodGet, path, "", "Authorization", "Bearer "+token.Value)
	if status != http.StatusForbidden || !strings.Contains(body, "signInAgain") || strings.Contains(body, "nas.lan") {
		t.Errorf("the backup with a token for everything = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodGet, path, ""); status != http.StatusOK || !strings.Contains(body, "nas.lan") {
		t.Errorf("the backup after signing in = %d %s", status, body)
	}
}
