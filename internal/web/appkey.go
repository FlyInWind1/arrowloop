package web

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/notify"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// The codes a backup with a password is refused with, so the interface can
// ask for the password or say it was the wrong one.
const (
	backupLocked   = "backup-locked"
	backupPassword = "backup-password"
)

// downloadBackup hands out the configuration with the install's key and the
// targets locked in it with the password given, or else with the backup
// password where the credentials go along, and without either otherwise,
// since the file leaves the machine. Whoever holds the key opens the pairing, the VPN logins and
// the password, so it wants a sign-in from moments ago, as the phrase does.
func (s *Server) downloadBackup(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Password string `json:"password"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("send the password as {\"password\": \"...\"}: %w", err))
		return
	}
	if !s.signedInMoments(w, r) {
		return
	}
	password := body.Password
	if password == "" && s.Runner.Config().AutoBackup.KeepsCredentials() {
		var err error
		if password, err = s.Runner.BackupPassword(); err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
	}
	doc := s.Runner.Config().Raw()
	if password != "" {
		var err error
		if doc, err = remotes.AddToBackup(doc, password); err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		if s.Key != nil {
			if doc, err = security.AddBackupKey(doc, s.Key, password); err != nil {
				writeError(w, http.StatusInternalServerError, err)
				return
			}
		}
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(doc)
}

// restoreBackup puts a downloaded backup back, opening the key it carries
// with the password.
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

// restore opens the backup's key and targets before anything is replaced, so
// a wrong password leaves the setup as it was.
func (s *Server) restore(w http.ResponseWriter, doc []byte, password string) {
	s.saving.Lock()
	defer s.saving.Unlock()
	doc, off, err := fromPhone(doc, s.Runner.Config())
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	doc, key, targets, err := openBackup(doc, password)
	if err != nil {
		refuseBackup(w, err)
		return
	}
	s.backUpFirst()
	next, err := s.Runner.Config().Restore(doc)
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	s.Runner.Reload(next)
	if err := s.keepBackup(key, targets); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if len(off) > 0 {
		s.logf("the restored notification channels %s stay off until their secrets are typed again", strings.Join(off, ", "))
	}
	writeJSON(w, http.StatusOK, map[string]any{"jobs": len(next.Jobs)})
}

// fromPhone turns the file the phone app exports, the answers of GET
// /api/settings and GET /api/config beside the key and the targets, into a
// configuration file as the engine's own backups are, so it is restored in
// one step. Its notification secrets are placeholders, filled from the
// channels stored here where they can be; off names the channels that come
// back switched off without them. Any other doc comes back as it is.
func fromPhone(doc []byte, stored *job.Config) (out []byte, off []string, err error) {
	var phone struct {
		Kind     string                     `json:"kind"`
		Settings map[string]any             `json:"settings"`
		Config   map[string]json.RawMessage `json:"config"`
		AppKey   json.RawMessage            `json:"appKey"`
		Targets  json.RawMessage            `json:"targets"`
	}
	if json.Unmarshal(doc, &phone) != nil || phone.Kind != "arrowloop-settings" {
		return doc, nil, nil
	}
	file := phone.Settings
	if file == nil {
		file = map[string]any{}
	}
	dropAnswerOnly(file)
	for _, k := range keysLike(file, "notify") {
		if file[k] == nil {
			continue
		}
		sent, err := sentChannels(file[k])
		if err != nil {
			return nil, nil, err
		}
		var channels []notify.Channel
		channels, off = notify.Restore(sent, stored.Notify.Channels)
		file[k] = map[string]any{"channels": channels}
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

// openBackup splits a backup into the configuration, the key and the targets.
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

// keepKey stages a key other than the one in use for the next start. The
// running engine keeps its own: the sign-in, the pairing and the VPN hold it.
func (s *Server) keepKey(key []byte) error {
	if key == nil || bytes.Equal(key, s.Key) {
		return nil
	}
	if err := security.StageKey(s.Runner.Config().Dir(), key); err != nil {
		return fmt.Errorf("keep the key of the backup: %w", err)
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
