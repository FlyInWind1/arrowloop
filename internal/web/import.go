package web

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/junkerderprovinz/arrowloop/internal/importer"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
)

// The codes a file that cannot be imported is refused with, so the interface
// can say why in the reader's language.
const (
	importUnknown    = "import-unknown"
	importOldProfile = "import-old-profile"
	importEncrypted  = "import-encrypted"
	importLarge      = "import-large"
)

// checkImport reads a file and answers what importing it would do, without
// saving anything: what one from another program adds, under the names it
// would get here, and what one of ArrowLoop's own leaves in place of the setup.
func (s *Server) checkImport(w http.ResponseWriter, r *http.Request) {
	file, password, err := importFile(r)
	if err != nil {
		refuseImport(w, err)
		return
	}
	p, err := s.importPlan(file)
	if err != nil {
		refuseImport(w, err)
		return
	}
	if p.Source != importer.ArrowLoop {
		writeJSON(w, http.StatusOK, p)
		return
	}
	restored, err := s.restorePlan(file, password)
	if err != nil {
		refuseBackup(w, err)
		return
	}
	writeJSON(w, http.StatusOK, restored)
}

func refuseImport(w http.ResponseWriter, err error) {
	body := map[string]string{"error": err.Error()}
	switch {
	case errors.Is(err, importer.ErrUnknown):
		body["code"] = importUnknown
	case errors.Is(err, importer.ErrOldProfile):
		body["code"] = importOldProfile
	case errors.Is(err, importer.ErrEncryptedBackup):
		body["code"] = importEncrypted
	case errors.Is(err, importer.ErrLarge):
		body["code"] = importLarge
	}
	writeJSON(w, http.StatusBadRequest, body)
}

// applyImport adds what checkImport showed. The file is read again rather
// than the plan taken back, so a caller cannot slip a job past the mapping.
func (s *Server) applyImport(w http.ResponseWriter, r *http.Request) {
	s.saving.Lock()
	defer s.saving.Unlock()
	file, _, err := importFile(r)
	if err != nil {
		refuseImport(w, err)
		return
	}
	p, err := s.importPlan(file)
	if err != nil {
		refuseImport(w, err)
		return
	}
	if p.Source == importer.ArrowLoop {
		writeError(w, http.StatusBadRequest, errors.New("an ArrowLoop backup replaces the whole setup, so it goes through the restore"))
		return
	}
	s.backUpFirst()

	var made []string
	undo := func() {
		for _, name := range made {
			_ = remotes.Delete(name)
		}
	}
	for _, t := range p.Targets {
		remotes.CompleteAddress(t.Type, t.Settings)
		if err := remotes.Create(t.Name, t.Type, t.Settings); err != nil {
			undo()
			writeError(w, http.StatusBadRequest, fmt.Errorf("create the target %s: %w", t.Name, err))
			return
		}
		made = append(made, t.Name)
	}
	next, err := s.Runner.Config().AddJobs(p.Jobs...)
	if err != nil {
		undo()
		writeError(w, http.StatusBadRequest, err)
		return
	}
	s.Runner.Reload(next)
	writeJSON(w, http.StatusOK, p)
}

func importFile(r *http.Request) (file []byte, password string, err error) {
	// A text file comes as it is, a binary one such as FolderSync's zipped
	// database in base64. Only ArrowLoop's own backups have a password.
	var body struct {
		File     string `json:"file"`
		Data     string `json:"data"`
		Password string `json:"password"`
	}
	// A FolderSync database also holds the history of every synced file, so
	// it gets far more room than the four megabytes a restore takes.
	if err := json.NewDecoder(io.LimitReader(r.Body, 96<<20)).Decode(&body); err != nil {
		return nil, "", fmt.Errorf("send the file as {\"file\": \"...\"} or {\"data\": \"<base64>\"}: %w", err)
	}
	if body.Data == "" {
		return []byte(body.File), body.Password, nil
	}
	if file, err = base64.StdEncoding.DecodeString(body.Data); err != nil {
		return nil, "", fmt.Errorf("decode the file: %w", err)
	}
	return file, body.Password, nil
}

func (s *Server) importPlan(file []byte) (importer.Plan, error) {
	p, err := importer.Read(file)
	if err != nil {
		return p, err
	}

	cfg := s.Runner.Config()
	targets := map[string]bool{}
	for _, t := range remotes.List() {
		targets[t.Name] = true
	}
	importer.Settle(&p,
		func(name string) bool { _, ok := cfg.Find(name); return ok },
		func(name string) bool { return targets[name] })
	return p, nil
}
