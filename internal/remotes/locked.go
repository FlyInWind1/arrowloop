package remotes

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	iofs "io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configfile"

	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// ErrWrongPassword is returned for a password that does not open the targets.
var ErrWrongPassword = errors.New("the password does not open the targets")

// Password opens an rclone configuration that is locked with a password. It
// keeps one the user set in rclone for the next start, and needs none for a
// file Seal locked.
type Password struct {
	// Path is the file the password is kept in, sealed with Key.
	Path string
	// Key is the install's key.
	Key []byte
}

// errChanged refuses a save that would drop a password changed in rclone.
var errChanged = errors.New("the rclone configuration got another password: restart ArrowLoop and type it")

// conf is rclone's configuration file. rclone forgets a password that stops
// fitting the file, and would then save the targets unlocked.
type conf struct{ configfile.Storage }

func (c *conf) Save() error {
	if confLocked() && !config.IsEncrypted() {
		return errChanged
	}
	return c.Storage.Save()
}

// Install lets rclone read its targets from its configuration file. It never
// asks for the password on the terminal, which ends a process without one.
func Install() {
	ci := fs.GetConfig(context.Background())
	ci.AskPassword = false
	// A target on top of another, such as an encrypted one, would share the
	// lower one through rclone's cache. That keeps settings changed since, and
	// one user logging out would close the connection of every other.
	ci.FsCacheExpireDuration = 0
	config.SetData(&conf{})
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
	if kept, err := p.kept(); err == nil && unlock(kept) == nil {
		return false
	}
	err := unlock(ownPassword(p.Key))
	ours.Store(err == nil)
	return err != nil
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

// ownPassword locks rclone's configuration where nobody set a password for it.
func ownPassword(key []byte) string {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte("arrowloop:rclone.conf"))
	return hex.EncodeToString(mac.Sum(nil))
}

// ours is set while the password in force is ownPassword.
var ours atomic.Bool

// Seal locks rclone's configuration with a password made from key, or opens it
// again when on is false. It leaves alone a file that has a password already,
// and one that is not beside the configuration at configPath, since rclone
// itself uses that one too.
func Seal(configPath string, key []byte, on bool) error {
	beside, err := filepath.Abs(filepath.Join(filepath.Dir(configPath), "rclone.conf"))
	if err != nil {
		return err
	}
	if config.GetConfigPath() != beside || os.Getenv("RCLONE_CONFIG") != "" || os.Getenv("RCLONE_CONFIG_PASS") != "" {
		return nil
	}
	data := config.LoadedData()
	switch {
	case on && !confLocked():
		if !config.IsEncrypted() {
			if err := config.SetConfigPassword(ownPassword(key)); err != nil {
				return err
			}
			ours.Store(true)
		}
	case !on && ours.Swap(false):
		config.ClearConfigPassword()
		if c, ok := data.(*conf); ok {
			data = &c.Storage
		}
	default:
		return nil
	}
	if _, err := os.Stat(beside); errors.Is(err, iofs.ErrNotExist) {
		return nil
	}
	return saveConfig(data)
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

func loadConf() error {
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
