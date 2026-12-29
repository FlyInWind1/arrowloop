package web_test

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha1"
	"encoding/base32"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/signin"

	"github.com/junkerderprovinz/arrowloop/internal/lockbox"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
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

// The file leaves the machine, so without a password nothing in it opens a
// target.
func TestADownloadedBackupWithoutAPasswordLeavesTheTargetsOut(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", "")
	if status != http.StatusOK {
		t.Fatalf("the backup = %d %s", status, body)
	}
	if strings.Contains(body, `"targets"`) || strings.Contains(body, "nas.lan") {
		t.Errorf("the backup without a password carries secrets:\n%s", body)
	}
	var doc struct{ Jobs []json.RawMessage }
	if err := json.Unmarshal([]byte(body), &doc); err != nil || len(doc.Jobs) == 0 {
		t.Errorf("the jobs are missing from the backup, %v:\n%s", err, body)
	}
}

func TestADownloadedBackupOpensWithThePasswordOfTheApp(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	lockBackups(t, h.harness, "open sesame")
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", "")
	if status != http.StatusOK || strings.Contains(body, "nas.lan") || strings.Contains(body, "photos") {
		t.Fatalf("the backup = %d %s", status, body)
	}
	if err := remotes.Delete("nas"); err != nil {
		t.Fatal(err)
	}
	status, answer := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": body, "password": "wrong"}))
	if status != http.StatusBadRequest || !strings.Contains(answer, "backup-password") {
		t.Errorf("a wrong password = %d %s", status, answer)
	}
	status, answer = sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/config/restore", asJSON(t, map[string]string{"doc": body, "password": "open sesame"}))
	if status != http.StatusOK || remotes.Sections()["nas"]["host"] != "nas.lan" {
		t.Errorf("the restore = %d %s with the targets %v", status, answer, remotes.Sections())
	}
}

func TestADownloadedBackupWithoutCredentialsHasNoTargets(t *testing.T) {
	h := keyServer(t, "", testKey)
	savedNAS(t)
	lockBackups(t, h.harness, "open sesame")
	if resp := put(t, h.harness, "/api/settings", `{"autoBackup":{"credentials":false}}`); resp.StatusCode != http.StatusOK {
		t.Fatalf("switching credentials off = %d", resp.StatusCode)
	}
	_, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/key/backup", "")
	doc, err := security.OpenBackup([]byte(body), "open sesame")
	if err != nil || bytes.Contains(doc, []byte("nas.lan")) {
		t.Errorf("the backup holds %s, %v", doc, err)
	}
}

func TestTheBackupIsDownloadedOnlyAfterSigningIn(t *testing.T) {
	h := keyServer(t, keyPassword, testKey)
	c := sameSite()
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/backup", ""); status != http.StatusUnauthorized {
		t.Fatalf("the backup before signing in = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPost, signin.APIPrefix+"login", `{"password":"`+keyPassword+`"}`); status != http.StatusOK {
		t.Fatalf("sign in = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/backup", ""); status != http.StatusOK {
		t.Fatalf("the backup after signing in = %d %s", status, body)
	}
}

func TestTheTokenForOtherProgramsNeverDownloadsTheBackup(t *testing.T) {
	t.Setenv(web.APITokenEnv, "a-long-random-token-for-a-file-manager")
	h := keyServer(t, "", testKey)
	status, body := sendKey(t, &http.Client{}, h.srv, http.MethodPost, "/api/key/backup", "{}", "X-ArrowLoop-Token", "a-long-random-token-for-a-file-manager")
	if status != http.StatusUnauthorized {
		t.Errorf("the backup with the API token = %d %s", status, body)
	}
}

// boxServer stands a server on a key of its own up, with a sign-in or without
// one as in the desktop window.
func boxServer(t *testing.T, withSignIn bool) (keyHarness, *lockbox.Box) {
	t.Helper()
	t.Setenv(web.PasswordHashEnv, "")
	t.Setenv(security.KeyEnv, "")
	h := newHarness(t)
	box, err := lockbox.Open(h.configPath, nil, t.Logf)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		box.Wait()
		sealed.Use(nil, false)
	})
	box.Serve(h.runner)
	s := &web.Server{History: h.history, Runner: h.runner, Key: box.Key(), Box: box}
	if withSignIn {
		s.SignIn, err = security.OpenSignIn(security.SignIn{
			ConfigPath: h.configPath, Key: box.Key(), Codes: box, Password: box.SetPassword, Removed: box.RemovePassword,
		})
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { _ = s.SignIn.Close() })
	}
	return keyHarness{h, newServer(t, s)}, box
}

func TestThePasswordOfTheSignInSealsTheSettings(t *testing.T) {
	h, box := boxServer(t, true)
	c := sameSite()
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", ""); status != http.StatusConflict || !strings.Contains(body, "noPassword") {
		t.Errorf("recovery codes without a password = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPut, "/api/key/password", `{"password":"open sesame"}`); status != http.StatusConflict {
		t.Errorf("a password beside the sign-in = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPut, signin.APIPrefix+"me/password", `{"next":"`+keyPassword+`"}`); status != http.StatusOK {
		t.Fatalf("setting the password = %d %s", status, body)
	}
	box.Wait()
	if raw, _ := os.ReadFile(h.configPath); bytes.Contains(raw, []byte("photos")) {
		t.Errorf("the configuration stayed readable:\n%s", raw)
	}
	if !h.runner.Backups().Locked {
		t.Error("the backups are not locked")
	}
	status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", "")
	var made struct{ Codes []string }
	if err := json.Unmarshal([]byte(body), &made); err != nil || status != http.StatusOK || len(made.Codes) != 5 {
		t.Errorf("the recovery codes = %d %s", status, body)
	}
	if _, body := sendKey(t, c, h.srv, http.MethodGet, "/api/key", ""); !strings.Contains(body, `"sealed":true`) || !strings.Contains(body, `"codes":5`) || !strings.Contains(body, `"ownPassword":false`) {
		t.Errorf("the state reads %s", body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodDelete, signin.APIPrefix+"me/password", `{"current":"`+keyPassword+`"}`); status != http.StatusOK {
		t.Fatalf("removing the password = %d %s", status, body)
	}
	box.Wait()
	if raw, _ := os.ReadFile(h.configPath); !bytes.Contains(raw, []byte("photos")) {
		t.Error("the configuration stayed sealed without a password")
	}
}

func TestAnAppWithoutASignInHasAPasswordOfItsOwn(t *testing.T) {
	h, box := boxServer(t, false)
	c := sameSite()
	if status, body := sendKey(t, c, h.srv, http.MethodPut, "/api/key/password", `{"password":"open sesame"}`); status != http.StatusOK || !strings.Contains(body, `"sealed":true`) || !strings.Contains(body, `"ownPassword":true`) {
		t.Fatalf("setting the password = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPut, "/api/key/password", `{"current":"wrong","password":""}`); status != http.StatusForbidden || !strings.Contains(body, "wrongPassword") {
		t.Errorf("removing it with a wrong one = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPut, "/api/key/password", `{"current":"open sesame","password":""}`); status != http.StatusOK || !strings.Contains(body, `"sealed":false`) {
		t.Errorf("removing it = %d %s", status, body)
	}
	box.Wait()
}

// The codes stand in for the password, so whoever only holds the unlocked
// phone gets none.
func TestAnAppWithoutASignInAsksForItsPasswordBeforeNewCodes(t *testing.T) {
	h, box := boxServer(t, false)
	c := sameSite()
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", ""); status != http.StatusConflict || !strings.Contains(body, "noPassword") {
		t.Errorf("recovery codes without a password = %d %s", status, body)
	}
	if err := box.SetPassword(lockbox.AppAccount, "open sesame"); err != nil {
		t.Fatal(err)
	}
	for _, sent := range []string{"", `{}`, `{"current":"wrong"}`} {
		if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", sent); status != http.StatusForbidden || !strings.Contains(body, "wrongPassword") {
			t.Errorf("recovery codes for %q = %d %s", sent, status, body)
		}
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", `{"current":"open sesame"}`); status != http.StatusOK || !strings.Contains(body, `"codes"`) {
		t.Errorf("recovery codes with the password = %d %s", status, body)
	}
}

// signedOff is a client nobody signed in on, on a server whose sign-in is
// switched off while keyPassword stays set.
func (h keyHarness) signedOff(t *testing.T, admin *http.Client) *http.Client {
	t.Helper()
	if status, body := sendKey(t, admin, h.srv, http.MethodPatch, signin.APIPrefix+"settings", `{"signIn":false}`); status != http.StatusOK {
		t.Fatalf("switching the sign-in off = %d %s", status, body)
	}
	return sameSite()
}

func TestNewCodesAskForThePasswordWhileTheSignInIsOff(t *testing.T) {
	h, _ := boxServer(t, true)
	admin := sameSite()
	if status, body := sendKey(t, admin, h.srv, http.MethodPut, signin.APIPrefix+"me/password", `{"next":"`+keyPassword+`"}`); status != http.StatusOK {
		t.Fatalf("setting the password = %d %s", status, body)
	}
	c := h.signedOff(t, admin)
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", `{"current":"`+keyPassword+`"}`); status != http.StatusOK || !strings.Contains(body, `"codes"`) {
		t.Errorf("recovery codes with the password = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", ""); status != http.StatusForbidden || !strings.Contains(body, "wrongPassword") {
		t.Errorf("recovery codes without the password = %d %s", status, body)
	}
	for range 20 {
		status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", `{"current":"wrong"}`)
		if status == http.StatusTooManyRequests && strings.Contains(body, "throttled") {
			return
		}
		if status != http.StatusForbidden {
			t.Fatalf("recovery codes with a wrong password = %d %s", status, body)
		}
	}
	t.Error("guessing the password is never slowed down")
}

func TestNewCodesTakeThePasswordOfAnAccountWithTwoFactor(t *testing.T) {
	h, _ := boxServer(t, true)
	admin := sameSite()
	if status, body := sendKey(t, admin, h.srv, http.MethodPut, signin.APIPrefix+"me/password", `{"next":"`+keyPassword+`"}`); status != http.StatusOK {
		t.Fatalf("setting the password = %d %s", status, body)
	}
	_, body := sendKey(t, admin, h.srv, http.MethodPost, signin.APIPrefix+"me/totp", "{}")
	var pending struct{ Secret string }
	if err := json.Unmarshal([]byte(body), &pending); err != nil || pending.Secret == "" {
		t.Fatalf("the second factor = %s, %v", body, err)
	}
	if status, body := sendKey(t, admin, h.srv, http.MethodPost, signin.APIPrefix+"me/totp/confirm", `{"code":"`+totpCode(t, pending.Secret)+`"}`); status != http.StatusOK {
		t.Fatalf("confirming the second factor = %d %s", status, body)
	}
	c := h.signedOff(t, admin)
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", `{"current":"wrong"}`); status != http.StatusForbidden || !strings.Contains(body, "wrongPassword") {
		t.Errorf("recovery codes with a wrong password = %d %s", status, body)
	}
	if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", `{"current":"`+keyPassword+`"}`); status != http.StatusOK || !strings.Contains(body, `"codes"`) {
		t.Errorf("recovery codes with the password = %d %s", status, body)
	}
}

func TestNewCodesFollowThePasswordFromTheEnvironment(t *testing.T) {
	h, box := boxServer(t, true)
	admin := sameSite()
	if status, body := sendKey(t, admin, h.srv, http.MethodPut, signin.APIPrefix+"me/password", `{"next":"`+keyPassword+`"}`); status != http.StatusOK {
		t.Fatalf("setting the password = %d %s", status, body)
	}
	h.signedOff(t, admin)
	hash, err := security.HashPassword(box.Key(), "another password")
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv(web.PasswordHashEnv, hash)
	auth, err := security.OpenSignIn(security.SignIn{
		ConfigPath: h.configPath, Key: box.Key(), PasswordHash: hash, Codes: box, Password: box.SetPassword, Removed: box.RemovePassword,
	})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = auth.Close() })
	restarted := newServer(t, &web.Server{History: h.history, Runner: h.runner, Key: box.Key(), Box: box, SignIn: auth})
	if status, body := sendKey(t, sameSite(), restarted, http.MethodPost, "/api/key/codes", `{"current":"`+keyPassword+`"}`); status != http.StatusForbidden || !strings.Contains(body, "wrongPassword") {
		t.Errorf("recovery codes with the password from before = %d %s", status, body)
	}
	if status, body := sendKey(t, sameSite(), restarted, http.MethodPost, "/api/key/codes", `{"current":"another password"}`); status != http.StatusOK {
		t.Errorf("recovery codes with the password in force = %d %s", status, body)
	}
	backup, err := h.runner.BackupFile()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := security.OpenBackup(backup, "another password"); err != nil {
		t.Errorf("the password in force does not open the next backup: %v", err)
	}
	if _, err := security.OpenBackup(backup, keyPassword); err == nil {
		t.Error("the password from before opens the next backup")
	}
}

func TestAResetSignInLeavesNoPasswordFromBefore(t *testing.T) {
	h, box := boxServer(t, true)
	setTo := func(srv *httptest.Server, password string) {
		t.Helper()
		if status, body := sendKey(t, sameSite(), srv, http.MethodPut, signin.APIPrefix+"me/password", `{"next":"`+password+`"}`); status != http.StatusOK {
			t.Fatalf("setting the password = %d %s", status, body)
		}
	}
	setTo(h.srv, keyPassword)
	for _, name := range []string{security.SignInFileName, security.FileName} {
		if err := os.Remove(filepath.Join(h.dir, name)); err != nil && !os.IsNotExist(err) {
			t.Fatal(err)
		}
	}
	auth, err := security.OpenSignIn(security.SignIn{ConfigPath: h.configPath, Key: box.Key(), Codes: box, Password: box.SetPassword, Removed: box.RemovePassword})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = auth.Close() })
	setTo(newServer(t, &web.Server{History: h.history, Runner: h.runner, Key: box.Key(), Box: box, SignIn: auth}), "another password")

	backup, err := h.runner.BackupFile()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := security.OpenBackup(backup, "another password"); err != nil {
		t.Errorf("the new password does not open the next backup: %v", err)
	}
	if _, err := security.OpenBackup(backup, keyPassword); err == nil {
		t.Error("the password from before the reset opens the next backup")
	}
	if accounts, err := security.PasswordAccounts(h.configPath); err != nil || len(accounts) != 1 {
		t.Errorf("the key opens with the passwords of %v, %v", accounts, err)
	}
}

// totpCode is the code an authenticator app shows for secret (RFC 6238).
func totpCode(t *testing.T, secret string) string {
	t.Helper()
	key, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(strings.ReplaceAll(secret, " ", ""))
	if err != nil {
		t.Fatal(err)
	}
	mac := hmac.New(sha1.New, key)
	_ = binary.Write(mac, binary.BigEndian, time.Now().Unix()/30)
	sum := mac.Sum(nil)
	at := sum[len(sum)-1] & 0xf
	return fmt.Sprintf("%06d", binary.BigEndian.Uint32(sum[at:at+4])&0x7fffffff%1000000)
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
	if h.staged(t) != nil {
		t.Error("the key of the backup is on the disk in the clear")
	}
	if after, _ := os.ReadFile(h.configPath); bytes.Contains(after, []byte("appKey")) {
		t.Errorf("the key went into the configuration:\n%s", after)
	}
}

func TestARestoreOfABackupWithoutPasswordLeavesItsKeyOut(t *testing.T) {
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
	if h.staged(t) != nil {
		t.Error("the key of the backup is on the disk in the clear")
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

func TestThePhonesOwnBackupAsksForItsPassword(t *testing.T) {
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
	if status != http.StatusOK || h.staged(t) != nil {
		t.Errorf("the key = %d %s, staged %x", status, body, h.staged(t))
	}
}

func TestOneSetOfCodesSignsInResetsAndOpensBackups(t *testing.T) {
	h, box := boxServer(t, true)
	admin := sameSite()
	if status, body := sendKey(t, admin, h.srv, http.MethodPut, signin.APIPrefix+"me/password", `{"next":"`+keyPassword+`"}`); status != http.StatusOK {
		t.Fatalf("setting the password = %d %s", status, body)
	}
	var made struct{ Codes []string }
	if _, body := sendKey(t, admin, h.srv, http.MethodPost, "/api/key/codes", ""); json.Unmarshal([]byte(body), &made) != nil || len(made.Codes) != 5 {
		t.Fatalf("the recovery codes = %s", body)
	}
	backup := func() []byte {
		_, body := sendKey(t, admin, h.srv, http.MethodPost, "/api/key/backup", "")
		return []byte(body)
	}
	if _, err := security.OpenBackup(backup(), made.Codes[0]); err != nil {
		t.Errorf("a code opens no backup: %v", err)
	}
	if status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, signin.APIPrefix+"reset", `{"code":"`+made.Codes[0]+`","password":"a much newer password"}`); status != http.StatusOK {
		t.Fatalf("resetting the password with a code = %d %s", status, body)
	}
	box.Wait()
	if n := box.CodesLeft(); n != 4 {
		t.Errorf("%d codes are left", n)
	}
}

func TestACodeStandsInForThePasswordBeforeNewCodes(t *testing.T) {
	for _, withSignIn := range []bool{false, true} {
		h, box := boxServer(t, withSignIn)
		c := sameSite()
		if withSignIn {
			if status, body := sendKey(t, c, h.srv, http.MethodPut, signin.APIPrefix+"me/password", `{"next":"`+keyPassword+`"}`); status != http.StatusOK {
				t.Fatalf("setting the password = %d %s", status, body)
			}
			c = h.signedOff(t, c)
		} else if err := box.SetPassword(lockbox.AppAccount, keyPassword); err != nil {
			t.Fatal(err)
		}
		codes, err := box.NewCodes()
		if err != nil {
			t.Fatal(err)
		}
		if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", `{"current":"`+codes[4]+`"}`); status != http.StatusOK {
			t.Errorf("with a sign-in %v, new codes for a code = %d %s", withSignIn, status, body)
		}
		if status, body := sendKey(t, c, h.srv, http.MethodPost, "/api/key/codes", `{"current":"`+codes[3]+`"}`); status != http.StatusForbidden {
			t.Errorf("with a sign-in %v, new codes for a replaced code = %d %s", withSignIn, status, body)
		}
		box.Wait()
	}
}
