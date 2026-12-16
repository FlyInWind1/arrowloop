package autobackup

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"sync"

	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// LockFile is the file beside the configuration that keeps the password the
// automatic backups are locked with. It stays out of arrowloop.json, which
// every backup copies and every restore replaces.
const LockFile = "backup-lock.json"

// lockFile is what LockFile holds. Password is sealed with the install's key.
type lockFile struct {
	Password string `json:"password"`
}

// Lock is the password the automatic backups are locked with. It is read from
// LockFile on every use, so a backup always takes the one saved last.
type Lock struct {
	path string
	key  []byte
	mu   sync.Mutex
}

// OpenLock is the lock kept in dir, sealed with key.
func OpenLock(dir string, key []byte) *Lock {
	return &Lock{path: filepath.Join(dir, LockFile), key: key}
}

// On reports whether a password is set, whether or not it opens.
func (l *Lock) On() bool {
	sealed, err := l.read()
	return err != nil || sealed != ""
}

// Password opens the password, which is empty when none is set.
func (l *Lock) Password() (string, error) {
	sealed, err := l.read()
	if err != nil || sealed == "" {
		return "", err
	}
	plain, err := security.Unseal(l.key, sealed)
	if err != nil {
		return "", fmt.Errorf("the backup password in %s does not open: %w", l.path, err)
	}
	return plain, nil
}

// Set seals password into the file. An empty one removes the file and with it
// the lock.
func (l *Lock) Set(password string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if password == "" {
		if err := os.Remove(l.path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return fmt.Errorf("remove the backup password: %w", err)
		}
		return nil
	}
	sealed, err := security.Seal(l.key, password)
	if err != nil {
		return fmt.Errorf("seal the backup password: %w", err)
	}
	body, err := json.MarshalIndent(lockFile{Password: sealed}, "", "  ")
	if err != nil {
		return err
	}
	tmp := l.path + ".tmp"
	if err := os.WriteFile(tmp, append(body, '\n'), 0o600); err != nil {
		return fmt.Errorf("write the backup password: %w", err)
	}
	if err := fsretry.Rename(tmp, l.path); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("write the backup password: %w", err)
	}
	return nil
}

func (l *Lock) read() (string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	body, err := os.ReadFile(l.path)
	if errors.Is(err, fs.ErrNotExist) {
		return "", nil
	}
	if err != nil {
		return "", fmt.Errorf("read %s: %w", l.path, err)
	}
	var f lockFile
	if err := json.Unmarshal(body, &f); err != nil {
		return "", fmt.Errorf("%s is damaged: %w", l.path, err)
	}
	return f.Password, nil
}
