package autobackup

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"hash"
	"io"
	"io/fs"
	"maps"
	"path/filepath"
	"slices"
	"sync"

	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// LockFile is the file beside the configuration that keeps what backups are
// locked with. It stays out of arrowloop.json, which every backup copies and
// every restore replaces.
const LockFile = "backup-lock.json"

// ownPassword stands for an account in the locks of an install that has the
// backup password of an older version and no password of its own yet.
const ownPassword = "backup"

type lockFile struct {
	// Locks holds the lock of every account with a password.
	Locks map[string]security.BackupLock `json:"locks,omitempty"`
	// Codes are the recovery codes that open the backups beside the passwords.
	Codes security.CodeLock `json:"codes,omitzero"`
	// Password is the backup password of an older version, sealed with the
	// install's key. It opens the backups made with it until they are locked
	// again.
	Password string `json:"password,omitempty"`
}

// Lock locks backups to the passwords the app itself has. It keeps none of
// them, so the app can lock a backup and not open it.
type Lock struct {
	path string
	key  []byte
	mu   sync.Mutex
}

// OpenLock is the lock kept in dir, for the install with key.
func OpenLock(dir string, key []byte) *Lock {
	return &Lock{path: filepath.Join(dir, LockFile), key: key}
}

// On reports whether backups are locked. A lock that cannot be read counts, or
// the next backup would go out in clear.
func (l *Lock) On() bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	return err != nil || len(f.Locks) > 0
}

// Set locks the next backups to password as well, in place of the last one of
// account and of a backup password from an older version, which it returns.
func (l *Lock) Set(account, password string) (older string, err error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	if err != nil {
		return "", err
	}
	older, err = l.older(f)
	if err != nil {
		return "", err
	}
	if have, ok := f.Locks[account]; ok && have.Fits(password) {
		return "", nil
	}
	lock, err := security.NewBackupLock(password)
	if err != nil {
		return "", err
	}
	f.Locks = maps.Clone(f.Locks)
	if f.Locks == nil {
		f.Locks = map[string]security.BackupLock{}
	}
	delete(f.Locks, ownPassword)
	f.Locks[account], f.Password = lock, ""
	return older, l.write(f)
}

// Remove takes away the lock of an account whose password is gone.
func (l *Lock) Remove(account string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	if err != nil {
		return err
	}
	if _, ok := f.Locks[account]; !ok {
		return nil
	}
	f.Locks = maps.Clone(f.Locks)
	delete(f.Locks, account)
	return l.write(f)
}

// SetCodes locks the next backups to codes as well, in place of the recovery
// codes before. They open nothing while there is no password.
func (l *Lock) SetCodes(codes []string) error {
	return l.changeCodes(func(security.CodeLock) (security.CodeLock, error) {
		if len(codes) == 0 {
			return security.CodeLock{}, nil
		}
		return security.NewCodeLock(codes)
	})
}

// DropCode leaves a used recovery code out of the next backups.
func (l *Lock) DropCode(code string) error {
	return l.changeCodes(func(have security.CodeLock) (security.CodeLock, error) {
		if len(have.Recipients) == 0 {
			return have, nil
		}
		return have.Without(code)
	})
}

func (l *Lock) changeCodes(change func(security.CodeLock) (security.CodeLock, error)) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	if err != nil {
		return err
	}
	if f.Codes, err = change(f.Codes); err != nil {
		return err
	}
	return l.write(f)
}

// Accounts are the accounts with a lock.
func (l *Lock) Accounts() ([]string, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	if err != nil {
		return nil, err
	}
	delete(f.Locks, ownPassword)
	return slices.Sorted(maps.Keys(f.Locks)), nil
}

// Is reports whether password is the last one Set for account, which is false
// for an account that never set one.
func (l *Lock) Is(account, password string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	have, ok := f.Locks[account]
	return err == nil && ok && have.Fits(password)
}

// Lock locks doc, and returns it as it is while backups are not locked.
func (l *Lock) Lock(doc []byte) ([]byte, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	if err != nil || len(f.Locks) == 0 {
		return doc, err
	}
	return security.LockBackup(doc, slices.Collect(maps.Values(f.Locks)), f.Codes, l.mark(doc, f))
}

// LockExport returns a writer that locks an export on its way to w for the same
// passwords and codes as a backup and for this install, and w itself while
// backups are not locked.
func (l *Lock) LockExport(w io.Writer) (io.WriteCloser, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	if err != nil {
		return nil, err
	}
	if len(f.Locks) == 0 {
		return Unlocked{w}, nil
	}
	return security.LockExport(w, slices.Collect(maps.Values(f.Locks)), f.Codes, l.key)
}

// Unlocked passes an export on as it is.
type Unlocked struct{ io.Writer }

// Close does nothing, since the writer below is the caller's.
func (Unlocked) Close() error { return nil }

// OpenExport reads an export, locked or not. This install opens its own
// without a password.
func (l *Lock) OpenExport(r io.Reader, password string) (io.Reader, error) {
	return security.OpenExport(r, l.key, password)
}

// Same reports whether file is doc as Lock would lock it.
func (l *Lock) Same(file, doc []byte) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	f, err := l.read()
	if err != nil {
		return false
	}
	mark, ok := security.BackupMark(file)
	return ok && len(f.Locks) > 0 && hmac.Equal([]byte(mark), []byte(l.mark(doc, f)))
}

// Proof starts the code that shows this install made an export. Everything the
// export holds goes into it.
func (l *Lock) Proof() hash.Hash {
	mac := hmac.New(sha256.New, l.key)
	mac.Write([]byte("arrowloop:export"))
	return mac
}

// mark differs with the content, the passwords and the codes, and tells none of
// them to anyone without the install's key.
func (l *Lock) mark(doc []byte, f lockFile) string {
	mac := hmac.New(sha256.New, l.key)
	mac.Write([]byte("arrowloop:backup"))
	for _, account := range slices.Sorted(maps.Keys(f.Locks)) {
		mac.Write([]byte(f.Locks[account].Recipient))
	}
	for _, code := range f.Codes.Recipients {
		mac.Write([]byte(code))
	}
	mac.Write(doc)
	return hex.EncodeToString(mac.Sum(nil))
}

// read brings the file of an older version up to date on the way. The caller
// holds the lock.
func (l *Lock) read() (lockFile, error) {
	var f lockFile
	body, err := sealed.ReadFile(l.path)
	if errors.Is(err, fs.ErrNotExist) {
		return f, nil
	}
	if err != nil {
		return f, fmt.Errorf("read %s: %w", l.path, err)
	}
	if err := json.Unmarshal(body, &f); err != nil {
		return f, fmt.Errorf("%s is damaged: %w", l.path, err)
	}
	if f.Password == "" || len(f.Locks) > 0 {
		return f, nil
	}
	password, err := l.older(f)
	if err != nil {
		return f, err
	}
	lock, err := security.NewBackupLock(password)
	if err != nil {
		return f, err
	}
	f.Locks = map[string]security.BackupLock{ownPassword: lock}
	return f, l.write(f)
}

func (l *Lock) older(f lockFile) (string, error) {
	password, err := security.Unseal(l.key, f.Password)
	if err != nil {
		return "", fmt.Errorf("the backup password in %s does not open: %w", l.path, err)
	}
	return password, nil
}

func (l *Lock) write(f lockFile) error {
	if len(f.Locks) == 0 {
		if err := sealed.Remove(l.path); err != nil {
			return fmt.Errorf("unlock the backups: %w", err)
		}
		return nil
	}
	body, err := json.MarshalIndent(f, "", "  ")
	if err != nil {
		return err
	}
	if err := sealed.Replace(l.path, append(body, '\n'), 0o600, nil); err != nil {
		return fmt.Errorf("write %s: %w", l.path, err)
	}
	return nil
}
