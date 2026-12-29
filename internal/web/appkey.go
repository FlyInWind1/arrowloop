package web

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os"
	"slices"
	"strconv"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/lockbox"
	"github.com/junkerderprovinz/arrowloop/internal/notify"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/security"
	"github.com/junkerderprovinz/parleyport/kit/sealedkey"
	"github.com/junkerderprovinz/parleyport/kit/signin"
)

// The codes a backup with a password is refused with, so the interface can
// ask for the password or say it was the wrong one.
const (
	backupLocked   = "backup-locked"
	backupPassword = "backup-password"
)

// readKey tells how the install's key is kept.
func (s *Server) readKey(w http.ResponseWriter, _ *http.Request) {
	s.answerKey(w)
}

func (s *Server) answerKey(w http.ResponseWriter) {
	st := s.Box.State()
	writeJSON(w, http.StatusOK, map[string]any{
		// Sealed says a password encrypts the settings, the history and the
		// backups.
		"sealed": st.Recoverable,
		// Readable says the key lies in its file in clear, as it does where
		// the machine has nothing to seal it to.
		"readable": st.Readable,
		"codes":    st.Codes,
		// OwnPassword says the password is set here and not in the sign-in.
		"ownPassword": s.ownPassword(),
	})
}

// ownPassword reports whether this app has no sign-in to take a password from:
// the desktop window and the phone.
func (s *Server) ownPassword() bool { return s.SignIn == nil || s.Deployment == "phone" }

// writeAppPassword sets, changes or removes the password of an app without a
// sign-in.
func (s *Server) writeAppPassword(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Current  string `json:"current"`
		Password string `json:"password"`
	}
	if !readBody(w, r, &body) {
		return
	}
	if !s.ownPassword() {
		writeError(w, http.StatusConflict, errors.New("the password is the one of the sign-in, so it is changed there"))
		return
	}
	err := s.Box.ChangeAppPassword(body.Current, body.Password)
	if errors.Is(err, lockbox.ErrWrongPassword) {
		writeJSON(w, http.StatusForbidden, map[string]string{"code": "wrongPassword", "error": err.Error()})
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	s.answerKey(w)
}

// newRecoveryCodes answers with new codes in place of every one before. Each
// stands in once for the password or the second factor.
func (s *Server) newRecoveryCodes(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Current string `json:"current"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
		writeError(w, http.StatusBadRequest, fmt.Errorf("read the request: %w", err))
		return
	}
	if !s.mayMakeCodes(w, r, body.Current) {
		return
	}
	var codes []string
	var err error
	if s.ownPassword() {
		codes, err = s.Box.NewCodes()
	} else {
		codes, err = s.SignIn.NewCodes(r.Context())
	}
	if errors.Is(err, sealedkey.ErrNoPassword) {
		writeJSON(w, http.StatusConflict, map[string]string{"code": "noPassword", "error": "set a password first: the codes stand in for it"})
		return
	}
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"codes": codes})
}

// mayMakeCodes reports whether the visitor of r may have new recovery codes,
// and answers when not. They open what the password opens, so where nobody
// signs in the password or a code itself is asked for.
func (s *Server) mayMakeCodes(w http.ResponseWriter, r *http.Request, password string) bool {
	if s.ownPassword() {
		if !s.Box.MayChange(password) {
			writeJSON(w, http.StatusForbidden, map[string]string{"code": "wrongPassword", "error": lockbox.ErrWrongPassword.Error()})
			return false
		}
		return true
	}
	if v, ok := signin.From(r.Context()); !ok || v.Via != signin.ViaNoSignIn {
		return s.signedInMoments(w, r)
	}
	return s.ownerPassword(w, r, password)
}

// ownerPassword checks the owner's password or a recovery code while the
// sign-in is off, and answers when it is neither.
func (s *Server) ownerPassword(w http.ResponseWriter, r *http.Request, password string) bool {
	v, _ := signin.From(r.Context())
	_, err := s.SignIn.CheckPassword(r, "codes", "", password)
	if err == nil {
		s.passwordHeard(v.Account, password)
		return true
	}
	var no *signin.Refusal
	if !errors.As(err, &no) {
		writeError(w, http.StatusInternalServerError, err)
		return false
	}
	if no.Code == "throttled" {
		w.Header().Set("Retry-After", strconv.Itoa(int(math.Ceil(no.Retry.Seconds()))))
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"code": no.Code, "error": "too many wrong passwords, try again later"})
		return false
	}
	// CheckPassword turns an account with two-factor down whatever the password.
	knows := s.Box.Knows(v.Account, password)
	if hash := strings.TrimSpace(os.Getenv(PasswordHashEnv)); hash != "" {
		// The box learns of a new hash only when somebody signs in with its
		// password, and holds the one before until then.
		knows = security.VerifyPassword(s.Key, password, hash)
	}
	if knows {
		s.passwordHeard(v.Account, password)
		return true
	}
	if s.Box.UseCode(password) == nil {
		return true
	}
	writeJSON(w, http.StatusForbidden, map[string]string{"code": "wrongPassword", "error": lockbox.ErrWrongPassword.Error()})
	return false
}

// passwordHeard lets a password that was right open the key and the backups,
// as one somebody signs in with does.
func (s *Server) passwordHeard(account, password string) {
	if err := s.Box.SetPassword(account, password); err != nil {
		s.logf("the password does not lock everything yet, the next sign-in tries again: %v", err)
	}
}

// downloadBackup hands out the setup as the automatic backups keep it: locked
// with the password, or without the targets where there is none.
func (s *Server) downloadBackup(w http.ResponseWriter, _ *http.Request) {
	doc, err := s.Runner.BackupFile()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(doc)
}

// restoreBackup puts a downloaded backup back, opening it with the password
// that was in force when it was made.
func (s *Server) restoreBackup(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Doc      string `json:"doc"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 5<<20)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("send the backup as {\"doc\": \"...\", \"password\": \"...\"}: %w", err))
		return
	}
	s.restore(w, []byte(body.Doc), body.Password)
}

// restore opens the backup before anything is replaced, so
// a wrong password leaves the setup as it was.
func (s *Server) restore(w http.ResponseWriter, doc []byte, password string) {
	s.saving.Lock()
	defer s.saving.Unlock()
	b, err := unpackBackup(doc, password, s.Runner.Config())
	if err != nil {
		refuseBackup(w, err)
		return
	}
	s.backUpFirst()
	next, err := s.Runner.Config().Restore(b.config)
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	s.Runner.Reload(next)
	if err := s.keepBackup(b.key, b.targets); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if len(b.off) > 0 {
		s.logf("the restored notification channels %s stay off until their secrets are typed again", strings.Join(b.off, ", "))
	}
	writeJSON(w, http.StatusOK, map[string]any{"jobs": len(next.Jobs)})
}

// backup is a backup taken apart: the configuration, the key and the targets
// it brings, and the notification channels that come back switched off.
type backup struct {
	config  []byte
	key     []byte
	targets map[string]map[string]string
	off     []string
}

func unpackBackup(doc []byte, password string, stored *job.Config) (backup, error) {
	doc, err := security.OpenBackup(doc, password)
	if err != nil {
		return backup{}, err
	}
	doc, off, err := fromPhone(doc, stored)
	if err != nil {
		return backup{}, err
	}
	config, key, targets, err := openBackup(doc, password)
	return backup{config, key, targets, off}, err
}

// fromPhone turns the file the phone app exports, the answers of GET
// /api/settings and GET /api/config beside the key and the targets, into a
// configuration file as the engine's own backups are, so it is restored in
// one step. Placeholders for notification secrets, there or in the answer of
// GET /api/config/raw, are filled from the channels stored here where they can
// be. off names the channels that come back switched off without them. Any
// other doc comes back as it is.
func fromPhone(doc []byte, stored *job.Config) (out []byte, off []string, err error) {
	var phone struct {
		Kind     string                     `json:"kind"`
		Settings map[string]any             `json:"settings"`
		Config   map[string]json.RawMessage `json:"config"`
		AppKey   json.RawMessage            `json:"appKey"`
		Targets  json.RawMessage            `json:"targets"`
	}
	if json.Unmarshal(doc, &phone) != nil || phone.Kind != "arrowloop-settings" {
		var file map[string]any
		if json.Unmarshal(doc, &file) != nil || !holdsPlaceholder(file) {
			return doc, nil, nil
		}
		if off, err = fillSecrets(file, stored); err != nil {
			return nil, nil, err
		}
		out, err = json.Marshal(file)
		return out, off, err
	}
	file := phone.Settings
	if file == nil {
		file = map[string]any{}
	}
	dropAnswerOnly(file)
	if off, err = fillSecrets(file, stored); err != nil {
		return nil, nil, err
	}
	for k, v := range phone.Config {
		file[k] = v
	}
	if phone.AppKey != nil {
		file["appKey"] = phone.AppKey
	}
	if phone.Targets != nil {
		file["targets"] = phone.Targets
	}
	out, err = json.Marshal(file)
	return out, off, err
}

func holdsPlaceholder(file map[string]any) bool {
	return slices.ContainsFunc(keysLike(file, "notify"), func(k string) bool {
		block, _ := json.Marshal(file[k])
		return bytes.Contains(block, []byte(strconv.Quote(notify.Placeholder)))
	})
}

// fillSecrets puts the stored notification secrets in place of the
// placeholders in file, and names the channels it switched off for want of
// one.
func fillSecrets(file map[string]any, stored *job.Config) (off []string, err error) {
	for _, k := range keysLike(file, "notify") {
		if file[k] == nil {
			continue
		}
		sent, err := sentChannels(file[k])
		if err != nil {
			return nil, err
		}
		var channels []notify.Channel
		channels, off = notify.Restore(sent, stored.Notify.Channels)
		file[k] = map[string]any{"channels": channels}
	}
	return off, nil
}

// openBackup splits a backup into the configuration, the key and the targets.
// Only backups of older versions have a key, and a password on it and on the
// targets alone.
func openBackup(doc []byte, password string) ([]byte, []byte, map[string]map[string]string, error) {
	doc, key, err := security.TakeBackupKey(doc, password)
	if err != nil {
		return nil, nil, nil, err
	}
	doc, targets, err := remotes.TakeFromBackup(doc, password)
	if err != nil {
		return nil, nil, nil, err
	}
	return doc, key, targets, nil
}

// keepBackup writes the backup's targets and stages its key.
func (s *Server) keepBackup(key []byte, targets map[string]map[string]string) error {
	if targets != nil {
		if err := remotes.PutSections(targets); err != nil {
			return err
		}
	}
	return s.keepKey(key)
}

// keepKey stages a key other than the one in use for the next start, unless a
// password opens the one in use or files are made with it. The running engine
// keeps its own: the sign-in, the pairing and the VPN hold it.
func (s *Server) keepKey(key []byte) error {
	if key == nil || bytes.Equal(key, s.Key) {
		return nil
	}
	staged, err := security.StageKey(s.Runner.Config().Dir(), key)
	if err != nil {
		return fmt.Errorf("keep the key of the backup: %w", err)
	}
	if !staged {
		s.logf("the restored backup has a key of its own, which stays in the backup, since the key here is in use")
		return nil
	}
	s.logf("kept the key of the restored backup for the next start")
	return nil
}

func refuseBackup(w http.ResponseWriter, err error) {
	body := map[string]string{"error": err.Error()}
	switch {
	case errors.Is(err, security.ErrBackupLocked):
		body["code"] = backupLocked
	case errors.Is(err, security.ErrBackupPassword):
		body["code"] = backupPassword
	}
	writeJSON(w, http.StatusBadRequest, body)
}
