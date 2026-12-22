package remotes

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configfile"

	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// ErrWrongPassword is returned for a password that does not open the targets.
var ErrWrongPassword = errors.New("the password does not open the targets")

// Password opens an rclone configuration that is locked with a password, and
// keeps the password for the next start.
type Password struct {
	// Path is the file the password is kept in, sealed with Key.
	Path string
	// Key is the install's key.
	Key []byte
}

// Locked says whether rclone's configuration is locked with a password that
// is not in force yet.
func Locked() bool {
	return os.Getenv("RCLONE_CONFIG_PASS") == "" && loadConf() != nil && confLocked()
}

// PasswordBeside keeps the password beside the configuration at configPath.
func PasswordBeside(configPath string, key []byte) Password {
	return Password{Path: filepath.Join(filepath.Dir(configPath), "rclone-password"), Key: key}
}

// Waiting says whether the targets stay closed until somebody types their
// password, after trying the one kept.
func (p Password) Waiting() bool {
	if !Locked() {
		return false
	}
	kept, err := p.kept()
	return err != nil || unlock(kept) != nil
}

// Open unlocks the targets and keeps the password.
func (p Password) Open(password string) error {
	if err := unlock(password); err != nil {
		return err
	}
	sealed, err := security.Seal(p.Key, password)
	if err == nil {
		err = os.WriteFile(p.Path, []byte(sealed), 0o600)
	}
	if err != nil {
		config.ClearConfigPassword()
		return fmt.Errorf("keep the password of the targets: %w", err)
	}
	return nil
}

func (p Password) kept() (string, error) {
	sealed, err := os.ReadFile(p.Path)
	if err != nil {
		return "", err
	}
	return security.Unseal(p.Key, string(sealed))
}

func unlock(password string) error {
	if strings.TrimSpace(password) == "" {
		return ErrWrongPassword
	}
	if err := config.SetConfigPassword(password); err != nil {
		return err
	}
	if err := loadConf(); err != nil {
		// rclone drops a key that does not fit, so one still in place means
		// the file failed for another reason.
		wrong := !config.IsEncrypted()
		config.ClearConfigPassword()
		if wrong {
			return ErrWrongPassword
		}
		return fmt.Errorf("read the rclone configuration %s: %w", config.GetConfigPath(), err)
	}
	return nil
}

// Readable reports why rclone's configuration cannot be read. rclone itself
// ends the process over that on the first look at a target.
func Readable() error {
	if err := loadConf(); err != nil {
		return fmt.Errorf("read the rclone configuration %s: %w", config.GetConfigPath(), err)
	}
	return nil
}

// loadConf reads the configuration without rclone asking for a password on
// the terminal.
func loadConf() error {
	ci := fs.GetConfig(context.Background())
	ask := ci.AskPassword
	ci.AskPassword = false
	// Asking again beats going on with the targets read earlier: the next save
	// would write them unlocked over a file locked in the meantime.
	defer func() { ci.AskPassword = ask }()
	err := (&configfile.Storage{}).Load()
	if errors.Is(err, config.ErrorConfigFileNotFound) {
		return nil
	}
	return err
}

// confLocked says whether the configuration on disk is locked with a password.
func confLocked() bool {
	raw, err := os.ReadFile(config.GetConfigPath())
	return err == nil && bytes.Contains(raw, []byte("RCLONE_ENCRYPT_V0:"))
}
