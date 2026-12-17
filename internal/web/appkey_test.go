package web_test

import (
	"bytes"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/parleyport/kit/signin"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/security"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

const keyPassword = "a long enough passphrase"

// backedUpKey is the key of the install a backup comes from.
var backedUpKey = bytes.Repeat([]byte{0x5a}, 32)

type keyHarness struct {
	*harness
	srv *httptest.Server
}

// keyServer stands a server on the test's key up, with keyPassword set in the
// interface unless password is empty.
func keyServer(t *testing.T, password string, key []byte) keyHarness {
	t.Helper()
	t.Setenv(web.PasswordHashEnv, "")
	t.Setenv(security.KeyEnv, "")
	h := newHarness(t)
	auth := web.OpenSignIn(t, h.dir, testKey, password)
	return keyHarness{h, newServer(t, &web.Server{History: h.history, Runner: h.runner, SignIn: auth, Key: key})}
}

func sendKey(t *testing.T, c *http.Client, srv *httptest.Server, method, path, body string, header ...string) (int, string) {
	t.Helper()
	req, err := http.NewRequest(method, srv.URL+path, strings.NewReader(body))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	for i := 0; i+1 < len(header); i += 2 {
		req.Header.Set(header[i], header[i+1])
	}
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	out, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(out)
}

func asJSON(t *testing.T, v any) string {
	t.Helper()
	b, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// backupOf is the harness's configuration as an install with key downloads it.
func (h keyHarness) backupOf(t *testing.T, key []byte, password string) []byte {
	t.Helper()
	doc, err := os.ReadFile(h.configPath)
	if err != nil {
		t.Fatal(err)
	}
	backup, err := security.AddBackupKey(doc, key, password)
	if err != nil {
		t.Fatal(err)
	}
	return backup
}

func (h keyHarness) staged(t *testing.T) []byte {
	t.Helper()
	body, err := os.ReadFile(filepath.Join(h.dir, security.RestoredKeyFileName))
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		t.Fatal(err)
	}
	key, err := hex.DecodeString(strings.TrimSpace(string(body)))
	if err != nil {
		t.Fatal(err)
	}
	return key
}

// The file leaves the machine, so without a password nothing in it opens the
// pairing, the VPN or a target.
func TestADownloadedBackupWithoutAPasswordLeavesTheKeyAndTheTargetsOut(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":""}`)
	if status != http.StatusOK {
		t.Fatalf("the backup = %d %s", status, body)
	}
	if strings.Contains(body, `"appKey"`) || strings.Contains(body, `"targets"`) || strings.Contains(body, "nas.lan") {
		t.Errorf("the backup without a password carries secrets:\n%s", body)
	}
	var doc struct{ Jobs []json.RawMessage }
	if err := json.Unmarshal([]byte(body), &doc); err != nil || len(doc.Jobs) == 0 {
		t.Errorf("the jobs are missing from the backup, %v:\n%s", err, body)
	}
}

// withBackupPassword gives the engine a stored backup password.
func withBackupPassword(t *testing.T, h keyHarness, password string) {
	t.Helper()
	h.runner.SetBackupLock(autobackup.OpenLock(h.dir, testKey))
	if err := h.runner.LockBackups(password); err != nil {
		t.Fatal(err)
	}
}

func TestAnExportWithoutAPasswordSealsTheSecretsWithTheBackupPassword(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	withBackupPassword(t, h, "stored")
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":""}`)
	if status != http.StatusOK || strings.Contains(body, "nas.lan") || strings.Contains(body, hex.EncodeToString(testKey)) {
		t.Fatalf("the backup = %d %s", status, body)
	}
	if strings.Contains(body, "stored") {
		t.Errorf("the backup shows the stored password:\n%s", body)
	}
	rest, key, err := security.TakeBackupKey([]byte(body), "stored")
	if err != nil || !bytes.Equal(key, testKey) {
		t.Fatalf("the stored password opens the key as %x, %v", key, err)
	}
	if _, targets, err := remotes.TakeFromBackup(rest, "stored"); err != nil || targets["nas"]["host"] != "nas.lan" {
		t.Errorf("the stored password opens the targets as %v, %v", targets, err)
	}
}

func TestAnExportWithoutCredentialsLeavesTheSecretsOutDespiteTheBackupPassword(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	withBackupPassword(t, h, "stored")
	if resp := put(t, h.harness, "/api/settings", `{"autoBackup":{"credentials":false}}`); resp.StatusCode != http.StatusOK {
		t.Fatalf("switching credentials off = %d", resp.StatusCode)
	}
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":""}`)
	if status != http.StatusOK || strings.Contains(body, `"appKey"`) || strings.Contains(body, `"targets"`) {
		t.Errorf("the backup = %d %s", status, body)
	}
	status, body = sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":"typed"}`)
	if _, key, err := security.TakeBackupKey([]byte(body), "typed"); status != http.StatusOK || !bytes.Equal(key, testKey) {
		t.Errorf("a typed password seals the key as %x, %v", key, err)
	}
}

func TestATypedExportPasswordWinsOverTheBackupPassword(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	withBackupPassword(t, h, "stored")
	_, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":"typed"}`)
	if _, _, err := security.TakeBackupKey([]byte(body), "stored"); !errors.Is(err, security.ErrBackupPassword) {
		t.Errorf("the stored password opens the key: %v", err)
	}
	if _, key, err := security.TakeBackupKey([]byte(body), "typed"); err != nil || !bytes.Equal(key, testKey) {
		t.Errorf("the typed password opens the key as %x, %v", key, err)
	}
}

func TestADownloadedBackupWithAPasswordHidesTheKey(t *testing.T) {
	h := keyServer(t, "", testKey)
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", `{"password":"open sesame"}`)
	if status != http.StatusOK || strings.Contains(body, hex.EncodeToString(testKey)) {
		t.Fatalf("the backup = %d %s", status, body)
	}
	_, key, err := security.TakeBackupKey([]byte(body), "open sesame")
	if err != nil || !bytes.Equal(key, testKey) {
		t.Errorf("the password opens %x, %v", key, err)
	}
}

func TestTheBackupIsDownloadedOnlyByAFreshSignIn(t *testing.T) {
	h := keyServer(t, keyPassword, testKey)
	c := sameSite()
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/backup", "{}"); status != http.StatusUnauthorized {
		t.Fatalf("the backup before signing in = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPost, signin.APIPrefix+"login", `{"password":"`+keyPassword+`"}`); status != http.StatusOK {
		t.Fatalf("sign in = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/backup", `{"password":"pw"}`); status != http.StatusOK || !strings.Contains(body, `"appKey"`) {
		t.Fatalf("the backup after signing in = %d %s", status, body)
	}
}

// A token is never a sign-in from moments ago, however much it may open.
func TestAnAPITokenNeverDownloadsTheKey(t *testing.T) {
	h := keyServer(t, keyPassword, testKey)
	c := sameSite()
	sendKey(t, c, h.srv, http.MethodPost, signin.APIPrefix+"login", `{"password":"`+keyPassword+`"}`)
	status, body := sendKey(t, c, h.srv, http.MethodPost, signin.APIPrefix+"me/tokens", `{"name":"everything","scopes":["all"]}`)
	if status != http.StatusOK {
		t.Fatalf("making a token = %d %s", status, body)
	}
	var token struct{ Value string }
	_ = json.Unmarshal([]byte(body), &token)

	status, body = sendKey(t, &http.Client{}, h.srv, http.MethodPost, "/api/key/backup", "{}", "Authorization", "Bearer "+token.Value)
	if status != http.StatusForbidden || !strings.Contains(body, "signInAgain") || strings.Contains(body, hex.EncodeToString(testKey)) {
		t.Errorf("the backup with a token for everything = %d %s", status, body)
	}
}

func TestTheTokenForOtherProgramsNeverDownloadsTheKey(t *testing.T) {
	t.Setenv(web.APITokenEnv, "a-long-random-token-for-a-file-manager")
	h := keyServer(t, "", testKey)
	status, body := sendKey(t, &http.Client{}, h.srv, http.MethodPost, "/api/key/backup", "{}", "X-ArrowLoop-Token", "a-long-random-token-for-a-file-manager")
	if status != http.StatusUnauthorized || strings.Contains(body, hex.EncodeToString(testKey)) {
		t.Errorf("the backup with the API token = %d %s", status, body)
	}
}

func TestARestoreAsksForTheBackupsPassword(t *testing.T) {
	h := keyServer(t, "", testKey)
	backup := string(h.backupOf(t, backedUpKey, "open sesame"))
	before, _ := os.ReadFile(h.configPath)

	for password, code := range map[string]string{"": "backup-locked", "wrong": "backup-password"} {
		status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": backup, "password": password}))
		if status != http.StatusBadRequest || !strings.Contains(body, `"code":"`+code+`"`) {
			t.Errorf("restoring with %q = %d %s", password, status, body)
		}
	}
	if after, _ := os.ReadFile(h.configPath); !bytes.Equal(before, after) {
		t.Errorf("a refused restore changed the configuration:\n%s", after)
	}
	if h.staged(t) != nil {
		t.Error("a refused restore kept a key")
	}

	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": backup, "password": "open sesame"}))
	if status != http.StatusOK {
		t.Fatalf("restoring with the password = %d %s", status, body)
	}
	if !bytes.Equal(h.staged(t), backedUpKey) {
		t.Errorf("the next start would take %x", h.staged(t))
	}
	if after, _ := os.ReadFile(h.configPath); bytes.Contains(after, []byte("appKey")) {
		t.Errorf("the key went into the configuration:\n%s", after)
	}
}

func TestARestoreOfABackupWithoutPasswordKeepsItsKey(t *testing.T) {
	h := keyServer(t, "", testKey)
	req, _ := http.NewRequest(http.MethodPut, h.srv.URL+"/api/config/raw", bytes.NewReader(h.backupOf(t, backedUpKey, "")))
	resp, err := h.srv.Client().Do(req)
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("the restore = %s", resp.Status)
	}
	if !bytes.Equal(h.staged(t), backedUpKey) {
		t.Errorf("the next start would take %x", h.staged(t))
	}
}

func TestARestoreOfThisInstallsOwnBackupStagesNothing(t *testing.T) {
	h := keyServer(t, "", testKey)
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": string(h.backupOf(t, testKey, ""))}))
	if status != http.StatusOK || h.staged(t) != nil {
		t.Errorf("the restore = %d %s, staged %x", status, body, h.staged(t))
	}
}

func TestABackupWithoutAKeyRestoresAsBefore(t *testing.T) {
	h := keyServer(t, "", testKey)
	doc, _ := os.ReadFile(h.configPath)
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": string(doc)}))
	if status != http.StatusOK || h.staged(t) != nil {
		t.Errorf("the restore = %d %s, staged %x", status, body, h.staged(t))
	}
}

func TestThePhonesOwnBackupHandsItsKeyBack(t *testing.T) {
	h := keyServer(t, "", testKey)
	var backup struct{ AppKey json.RawMessage }
	if err := json.Unmarshal(h.backupOf(t, backedUpKey, "open sesame"), &backup); err != nil {
		t.Fatal(err)
	}
	file := phoneBackup(h.harness, map[string]any{"appKey": backup.AppKey})
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": file, "password": "wrong"}))
	if status != http.StatusBadRequest || !strings.Contains(body, "backup-password") || h.staged(t) != nil {
		t.Errorf("a wrong password = %d %s", status, body)
	}
	status, body = sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": file, "password": "open sesame"}))
	if status != http.StatusOK || !bytes.Equal(h.staged(t), backedUpKey) {
		t.Errorf("the key = %d %s, staged %x", status, body, h.staged(t))
	}
}
