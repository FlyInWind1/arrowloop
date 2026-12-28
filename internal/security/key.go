package security

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"

	"github.com/gofrs/flock"

	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
	"github.com/junkerderprovinz/parleyport/kit/sealedkey"
)

// KeyFileName is the file beside the configuration that keeps the install's
// key, sealed to the machine and to the passwords and recovery codes that open
// it. The key peppers the password hash, seals the second factor's secret and
// everything else in the folder that is sealed.
const KeyFileName = "key.json"

// RestoredKeyFileName holds the key of a restored backup until a start takes
// it over.
const RestoredKeyFileName = "app.key.restored"

// KeyEnv and plainKeyFileName are where older installs have their key, as 64
// hexadecimal characters. The first start takes it over into KeyFileName.
const (
	KeyEnv           = "ARROWLOOP_APP_KEY"
	plainKeyFileName = "app.key"
)

// DeviceKeyEnv hands the phone's engine the secret the Android Keystore keeps
// for it, which the engine cannot reach itself.
const DeviceKeyEnv = "ARROWLOOP_DEVICE_KEY"

// passwordHashEnv is web.PasswordHashEnv, which this package cannot import.
const passwordHashEnv = "ARROWLOOP_PASSWORD_HASH"

// keyedFiles hold what is sealed with the key or derived from it: the sign-in
// in both its files, the pairing with its older group.json, the VPN logins and
// the password the automatic backups are locked with.
var keyedFiles = []string{FileName, SignInFileName, "pairing.json", "group.json", "vpn.json", "backup-lock.json"}

// errUnfinished is a key file that is empty or holds the start of a key,
// which is what a first start that died while writing it left behind.
var errUnfinished = errors.New("the key file was never finished")

// OpenKey opens the install's key beside the configuration at configPath, and
// makes it or takes an older install's over on first use. store keeps a secret
// outside the folder that opens the key by itself, and nil leaves that to the
// machine's identifiers. The box comes back locked in a folder that was moved
// to another machine, for a password or a recovery code to open.
func OpenKey(configPath string, store KeyStore, logf func(format string, args ...any)) (*sealedkey.Box, error) {
	dir := filepath.Dir(configPath)
	path := filepath.Join(dir, KeyFileName)
	unlock, err := lockKey(path)
	if err != nil {
		return nil, err
	}
	defer unlock()

	if raw := strings.TrimSpace(os.Getenv(DeviceKeyEnv)); raw != "" {
		key, err := parseKey(raw)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", DeviceKeyEnv, err)
		}
		store = deviceKey(key)
	}

	o := sealedkey.Options{Path: path}
	restored, err := restoredKey(dir, logf)
	if err != nil {
		return nil, err
	}
	if restored != nil {
		if err := os.Remove(path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return nil, err
		}
		o.Adopt = restored
	}
	_, err = os.Stat(path)
	fresh := errors.Is(err, fs.ErrNotExist)
	if fresh && o.Adopt == nil {
		if o.Adopt, err = keySoFar(dir, store); err != nil {
			return nil, err
		}
	}
	if store != nil {
		secret, err := storeSecret(store, path, fresh, o.Adopt)
		if err != nil {
			logf("the key in %s is not sealed to the key store, which cannot be used: %v", path, err)
		} else {
			o.Sole = true
			o.Machine = func() []string { return []string{hex.EncodeToString(secret)} }
			if fresh && o.Adopt == nil {
				o.Adopt = secret
			}
		}
	}

	box, err := sealedkey.Open(o)
	if err != nil {
		return nil, err
	}
	if st := box.State(); st.Locked && !st.Recoverable {
		return nil, fmt.Errorf("%s opens only with the key store of the system it was made on: let ArrowLoop reach the key store again", path)
	}
	if key, err := box.Key(); err == nil {
		dropPlainKey(filepath.Join(dir, plainKeyFileName), key, logf)
	}
	if restored != nil {
		return box, os.Remove(filepath.Join(dir, RestoredKeyFileName))
	}
	return box, nil
}

// keySoFar is the key of an install from before KeyFileName, or nil for a new
// one. It fails where something here was made with a key that is gone.
func keySoFar(dir string, store KeyStore) ([]byte, error) {
	if raw := strings.TrimSpace(os.Getenv(KeyEnv)); raw != "" {
		key, err := parseKey(raw)
		if err != nil {
			return nil, fmt.Errorf("%s: %w", KeyEnv, err)
		}
		return key, nil
	}
	if store != nil {
		if key, err := store.Get(); err == nil {
			return key, nil
		}
	}
	key, err := readKey(filepath.Join(dir, plainKeyFileName))
	if !needsKey(err) {
		return key, err
	}
	if used := keyInUse(dir); used != "" {
		return nil, fmt.Errorf("the key is gone, but %s was made with it: put %s back into %s", used, KeyFileName, dir)
	}
	return nil, nil
}

// dropPlainKey removes the key file of an older install once KeyFileName holds
// its key. A file with another key in it is left for whoever put it there.
func dropPlainKey(path string, key []byte, logf func(string, ...any)) {
	plain, err := readKey(path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
	case errors.Is(err, errUnfinished) || err == nil && bytes.Equal(plain, key):
		if err := os.Remove(path); err != nil {
			logf("the key is in %s, but %s could not be removed: %v", KeyFileName, path, err)
		}
	default:
		logf("%s does not hold the key in use, so the file is left as it is", path)
	}
}

// StageKey keeps the key a restored backup brought beside the configuration
// in dir, for the next start to take over, and reports whether it did. Where a
// password opens the key in use or files are made with it, it does not, since no
// start would take the other over and the file is in the clear.
func StageKey(dir string, key []byte) (bool, error) {
	unlock, err := lockKey(filepath.Join(dir, KeyFileName))
	if err != nil {
		return false, err
	}
	defer unlock()
	st, err := peekKey(filepath.Join(dir, KeyFileName))
	if err != nil || st.Recoverable || keyInUse(dir) != "" {
		return false, err
	}
	return true, writeKey(filepath.Join(dir, RestoredKeyFileName), key)
}

// restoredKey is the staged key as long as nothing here was made with the key
// in use, which would no longer open. Otherwise the staged key goes, since it
// lies there in the clear and the backup it came with still holds it.
func restoredKey(dir string, logf func(string, ...any)) ([]byte, error) {
	path := filepath.Join(dir, RestoredKeyFileName)
	key, err := readKey(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	st, err := peekKey(filepath.Join(dir, KeyFileName))
	if err != nil {
		return nil, err
	}
	if st.Recoverable || keyInUse(dir) != "" {
		if err := os.Remove(path); err != nil {
			logf("%s holds the key of a restored backup in the clear and could not be removed: %v", path, err)
		}
		return nil, nil
	}
	return key, nil
}

// peekKey is the state of the key at path as a machine sees it that cannot
// open it. A missing file is the zero state.
func peekKey(path string) (sealedkey.State, error) {
	if _, err := os.Stat(path); errors.Is(err, fs.ErrNotExist) {
		return sealedkey.State{}, nil
	}
	box, err := sealedkey.Open(sealedkey.Options{Path: path, Machine: func() []string { return nil }})
	if err != nil {
		return sealedkey.State{}, err
	}
	return box.State(), nil
}

// PasswordAccounts are the accounts whose passwords open the key beside the
// configuration at configPath.
func PasswordAccounts(configPath string) ([]string, error) {
	path := filepath.Join(filepath.Dir(configPath), KeyFileName)
	body, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	var kept struct {
		Passwords map[string]json.RawMessage `json:"passwords"`
	}
	if err := json.Unmarshal(body, &kept); err != nil {
		return nil, fmt.Errorf("%s is damaged: %w", path, err)
	}
	return slices.Sorted(maps.Keys(kept.Passwords)), nil
}

// lockKey keeps every other start away from the key until unlock is called.
func lockKey(path string) (unlock func(), err error) {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return nil, fmt.Errorf("prepare %s: %w", dir, err)
	}
	lock := flock.New(path + ".lock")
	if err := lock.Lock(); err != nil {
		return nil, fmt.Errorf("lock %s: %w", lock.Path(), err)
	}
	return func() { _ = lock.Unlock() }, nil
}

func drawKey() ([]byte, error) {
	key := make([]byte, 32)
	if _, err := rand.Read(key); err != nil {
		return nil, fmt.Errorf("draw a key: %w", err)
	}
	return key, nil
}

func readKey(path string) ([]byte, error) {
	body, err := os.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	raw := strings.TrimSpace(string(body))
	key, err := parseKey(raw)
	if err == nil {
		return key, nil
	}
	if len(raw) < 64 && strings.Trim(raw, "0123456789abcdef") == "" {
		return nil, fmt.Errorf("%s: %w", path, errUnfinished)
	}
	return nil, fmt.Errorf("%s: %w", path, err)
}

func needsKey(err error) bool {
	return errors.Is(err, fs.ErrNotExist) || errors.Is(err, errUnfinished)
}

// keyInUse names what depends on the key, if anything does. A key that never
// made it into its file was never handed out, so nothing can have been made
// with it, but an empty file on its own does not prove that it was never
// written: a power cut after an unsynced write leaves one too. A fresh key is
// safe only while nothing it would fail to open exists.
func keyInUse(dir string) string {
	if os.Getenv(passwordHashEnv) != "" {
		return passwordHashEnv
	}
	for _, name := range keyedFiles {
		if _, err := os.Lstat(filepath.Join(dir, name)); !errors.Is(err, fs.ErrNotExist) {
			return name
		}
	}
	return ""
}

// writeKey syncs the key in a file of its own and renames it into place, so
// no start ever reads part of a key and a power cut cannot empty the file.
// The rename replaces nothing another start wrote, since every start that
// writes holds the lock and has looked again first.
func writeKey(path string, key []byte) error {
	tmp := path + ".writing"
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = f.WriteString(hex.EncodeToString(key) + "\n")
	if err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = fsretry.Rename(tmp, path)
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	syncDir(filepath.Dir(path))
	return nil
}

// syncDir makes the rename itself survive a power cut. It is best effort:
// Windows cannot sync a folder, some network filesystems refuse to, and the
// key is already safe in its synced file either way.
func syncDir(dir string) {
	if runtime.GOOS == "windows" {
		return
	}
	if d, err := os.Open(dir); err == nil {
		_ = d.Sync()
		_ = d.Close()
	}
}

func parseKey(raw string) ([]byte, error) {
	key, err := hex.DecodeString(raw)
	if err != nil || len(key) != 32 {
		return nil, errors.New("the key has to be 64 hexadecimal characters, as openssl rand -hex 32 prints")
	}
	return key, nil
}
