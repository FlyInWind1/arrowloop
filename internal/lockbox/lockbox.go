// Package lockbox ties the install's key to the passwords people open the app
// with. While there is one, everything the app keeps beside its configuration
// is encrypted and its backups are locked; without one it all lies there in
// clear, since nobody could open it on another machine.
package lockbox

import (
	"context"
	"crypto/subtle"
	"errors"
	"path/filepath"
	"slices"
	"sync"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
	"github.com/junkerderprovinz/parleyport/kit/sealedkey"
)

// AppAccount is the account of the password set in an app that has no sign-in,
// the desktop's and the phone's.
const AppAccount = "app"

// ErrWrongPassword is returned for a password that is not the one in force.
var ErrWrongPassword = errors.New("this is not the password in force")

// Box is the key of one install and what follows from who can open it.
type Box struct {
	config string
	key    *sealedkey.Box
	logf   func(format string, args ...any)

	mu     sync.Mutex
	runner *daemon.Runner
	lock   *autobackup.Lock
	// opener is the recovery code that unlocked the box, in the spelling of
	// sealedkey. It may be the last one, so it still sets a new password.
	opener string

	// working keeps one change of form from starting inside another.
	working sync.Mutex
	pending sync.WaitGroup
}

// Open opens the key beside the configuration at configPath as
// security.OpenKey does. While the box is locked, no sealed file opens.
func Open(configPath string, store security.KeyStore, logf func(format string, args ...any)) (*Box, error) {
	key, err := security.OpenKey(configPath, store, logf)
	if err != nil {
		return nil, err
	}
	b := &Box{config: configPath, key: key, logf: logf}
	if !b.Locked() {
		b.opened()
	}
	return b, nil
}

// opened puts the key in use.
func (b *Box) opened() {
	key := b.Key()
	sealed.Use(key, b.key.State().Recoverable)
	b.mu.Lock()
	b.lock = autobackup.OpenLock(filepath.Dir(b.config), key)
	b.mu.Unlock()
}

// Locked reports whether the key waits for a password or a recovery code.
func (b *Box) Locked() bool { return b.key.State().Locked }

// State is what the settings show about the key.
func (b *Box) State() sealedkey.State { return b.key.State() }

// Key is the install's key, and nil while the box is locked.
func (b *Box) Key() []byte {
	key, _ := b.key.Key()
	return key
}

// Unlock opens the key with a password or a recovery code. Another one is
// sealedkey.ErrWrong.
func (b *Box) Unlock(secret string) error {
	if err := b.key.Unlock(secret); err != nil {
		return err
	}
	b.opened()
	if code := sealedkey.NormalCode(secret); code != "" {
		b.mu.Lock()
		b.opener = code
		b.mu.Unlock()
		b.used(code)
	}
	return nil
}

// Serve gives runner the lock of its backups and brings what is kept on disk
// into the form the passwords call for, at once and whenever they change. Wait
// waits for that.
func (b *Box) Serve(runner *daemon.Runner) {
	b.mu.Lock()
	b.runner = runner
	runner.SetBackupLock(b.lock)
	b.mu.Unlock()
	b.follow()
}

// Lend gives runner the lock of its backups alone, for a command that leaves
// the files to the app itself.
func (b *Box) Lend(runner *daemon.Runner) { runner.SetBackupLock(b.lock) }

// Wait returns once everything on disk has the form it should have.
func (b *Box) Wait() { b.pending.Wait() }

// follow changes the form of what is on disk in the background, since the
// history of a busy install takes a while.
func (b *Box) follow() {
	b.pending.Add(1)
	go func() {
		defer b.pending.Done()
		b.working.Lock()
		defer b.working.Unlock()
		b.mu.Lock()
		runner := b.runner
		b.mu.Unlock()
		on := b.key.State().Recoverable
		sealed.Use(b.Key(), on)
		if runner == nil {
			return
		}
		err := errors.Join(remotes.Seal(b.config, b.Key(), on), runner.Reseal(context.Background()))
		if err != nil {
			b.logf("some files beside the configuration keep their form until the next start: %v", err)
		}
	}()
}

// SetPassword lets the password of account open the key and the next backups,
// and no other password. It is called with every password somebody sets or
// signs in with.
func (b *Box) SetPassword(account, password string) error {
	was := b.key.State().Recoverable
	if err := b.key.SetPassword(account, password); err != nil {
		return err
	}
	b.mu.Lock()
	runner := b.runner
	b.mu.Unlock()
	var err error
	if runner != nil {
		err = runner.LockBackups(account, password)
	}
	if !was {
		b.follow()
	}
	return errors.Join(err, b.removeOthers(account))
}

// accounts are all whose password opens the key or the next backups.
func (b *Box) accounts() ([]string, error) {
	opens, err := security.PasswordAccounts(b.config)
	if err != nil {
		return nil, err
	}
	locks, err := b.lock.Accounts()
	if err != nil {
		return nil, err
	}
	return slices.Compact(slices.Sorted(slices.Values(slices.Concat(opens, locks)))), nil
}

// removeOthers ends the passwords of every account but the given one. An
// install has one password, and a settings folder that moved between the app
// and a server brings the one it had there under another account.
func (b *Box) removeOthers(account string) error {
	accounts, err := b.accounts()
	for _, other := range accounts {
		if other != account {
			err = errors.Join(err, b.RemovePassword(other))
		}
	}
	return err
}

// DropFormer ends the passwords of accounts the sign-in does not have, as they
// stay behind where the sign-in was reset by deleting its file. While it has
// none of them, one of these is the last password there is, and all stay.
func (b *Box) DropFormer(exists func(account string) bool) error {
	accounts, err := b.accounts()
	if err != nil || !slices.ContainsFunc(accounts, exists) {
		return err
	}
	for _, account := range accounts {
		if !exists(account) {
			err = errors.Join(err, b.RemovePassword(account))
		}
	}
	return err
}

// RemovePassword ends that for an account whose password is gone.
func (b *Box) RemovePassword(account string) error {
	was := b.key.State().Recoverable
	if err := b.key.RemovePassword(account); err != nil {
		return err
	}
	b.mu.Lock()
	runner := b.runner
	b.mu.Unlock()
	var err error
	if runner != nil {
		err = runner.UnlockBackups(account)
	}
	if was && !b.key.State().Recoverable {
		b.follow()
	}
	return err
}

// ChangeAppPassword sets the password of an app without a sign-in, or removes
// it when next is empty. current is the one in force, if there is one, or a
// recovery code.
func (b *Box) ChangeAppPassword(current, next string) error {
	if !b.MayChange(current) {
		return ErrWrongPassword
	}
	var err error
	if next == "" {
		err = errors.Join(b.removeOthers(AppAccount), b.RemovePassword(AppAccount))
	} else {
		err = b.SetPassword(AppAccount, next)
	}
	if err == nil {
		b.forgetOpener()
	}
	return err
}

// MayChange reports whether secret is the password of an app without a sign-in
// or a recovery code, which it uses up.
func (b *Box) MayChange(secret string) bool {
	if b.AppPasswordFits(secret) {
		return true
	}
	code := sealedkey.NormalCode(secret)
	if code == "" {
		return false
	}
	b.mu.Lock()
	opener := b.opener
	b.mu.Unlock()
	return subtle.ConstantTimeCompare([]byte(code), []byte(opener)) == 1 || b.UseCode(code) == nil
}

func (b *Box) forgetOpener() {
	b.mu.Lock()
	b.opener = ""
	b.mu.Unlock()
}

// AppPasswordFits reports whether password is the one of an app without a
// sign-in, as any is while there is none. In a settings folder that came from
// a server it is the one from there until the app sets its own.
func (b *Box) AppPasswordFits(password string) bool {
	accounts, err := b.lock.Accounts()
	if err != nil {
		return false
	}
	if slices.Contains(accounts, AppAccount) {
		accounts = []string{AppAccount}
	}
	return len(accounts) == 0 || slices.ContainsFunc(accounts, func(a string) bool { return b.lock.Is(a, password) })
}

// Knows reports whether password is the one account set or signed in with last.
func (b *Box) Knows(account, password string) bool { return b.lock.Is(account, password) }

// NewCodes returns fresh recovery codes in place of the ones before. Each works
// once wherever one is asked for, and opens the backups made until then.
func (b *Box) NewCodes() ([]string, error) {
	codes, err := b.key.NewCodes()
	if err != nil {
		return nil, err
	}
	b.forgetOpener()
	if err := b.lock.SetCodes(codes); err != nil {
		b.logf("the new recovery codes open everything but the backups: %v", err)
	}
	return codes, nil
}

// UseCode uses up a recovery code. One that does not count is
// sealedkey.ErrWrong.
func (b *Box) UseCode(code string) error {
	if err := b.key.UseCode(code); err != nil {
		return err
	}
	b.used(code)
	return nil
}

func (b *Box) used(code string) {
	if err := b.lock.DropCode(code); err != nil {
		b.logf("a used recovery code still opens the next backups: %v", err)
	}
}

// DropCodes ends every recovery code.
func (b *Box) DropCodes() error {
	if err := b.key.DropCodes(); err != nil {
		return err
	}
	b.forgetOpener()
	return b.lock.SetCodes(nil)
}

// CodesLeft is how many recovery codes are unused.
func (b *Box) CodesLeft() int { return b.key.CodesLeft() }
