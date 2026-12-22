package security

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"

	"filippo.io/age"
	"golang.org/x/crypto/argon2"
)

// BackupLock locks backups to a password without knowing it: Recipient is an
// age key made from the password and Salt, which encrypts and cannot decrypt.
type BackupLock struct {
	Salt      []byte `json:"salt"`
	Recipient string `json:"recipient"`
}

// A backup leaves the machine, where nothing slows down whoever tries
// passwords on it, so it costs them more than the sign-in does.
const (
	backupMemoryKiB = 64 * 1024
	backupTime      = 3
	backupSaltLen   = 16
	// backupMaxLocks is the most passwords a file may ask a restore to try.
	backupMaxLocks = 16
)

// NewBackupLock is the lock that password opens.
func NewBackupLock(password string) (BackupLock, error) {
	salt := make([]byte, backupSaltLen)
	if _, err := rand.Read(salt); err != nil {
		return BackupLock{}, fmt.Errorf("draw a salt: %w", err)
	}
	id, err := backupIdentity(password, salt)
	if err != nil {
		return BackupLock{}, err
	}
	return BackupLock{Salt: salt, Recipient: id.Recipient().String()}, nil
}

// Fits reports whether password opens what l locks.
func (l BackupLock) Fits(password string) bool {
	id, err := backupIdentity(password, l.Salt)
	return err == nil && id.Recipient().String() == l.Recipient
}

func backupIdentity(password string, salt []byte) (*age.HybridIdentity, error) {
	secret := argon2.IDKey([]byte(password), salt, backupTime, backupMemoryKiB, 1, 32)
	return age.ParseHybridIdentity(bech32("AGE-SECRET-KEY-PQ-", secret))
}

// lockedBackup is a locked backup's file.
type lockedBackup struct {
	Locked struct {
		Salts [][]byte `json:"salts"`
		// Mark tells the app that wrote the file whether it still holds the
		// same setup, which it cannot open the file to find out.
		Mark string `json:"mark"`
		Age  []byte `json:"age"`
	} `json:"arrowloopBackup"`
}

func readLocked(doc []byte) (lockedBackup, bool) {
	var file lockedBackup
	err := json.Unmarshal(doc, &file)
	return file, err == nil && file.Locked.Age != nil
}

// LockBackup locks doc for the password of every one of locks. BackupMark
// returns mark again.
func LockBackup(doc []byte, locks []BackupLock, mark string) ([]byte, error) {
	var file lockedBackup
	file.Locked.Mark = mark
	var to []age.Recipient
	for _, l := range locks {
		r, err := age.ParseHybridRecipient(l.Recipient)
		if err != nil {
			return nil, fmt.Errorf("read the key the backups are locked with: %w", err)
		}
		to = append(to, r)
		file.Locked.Salts = append(file.Locked.Salts, l.Salt)
	}
	var box bytes.Buffer
	w, err := age.Encrypt(&box, to...)
	if err != nil {
		return nil, err
	}
	if _, err := w.Write(doc); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	file.Locked.Age = box.Bytes()
	return json.MarshalIndent(file, "", "  ")
}

// BackupMark is the mark in a file LockBackup wrote, and false for any other.
func BackupMark(doc []byte) (string, bool) {
	file, ok := readLocked(doc)
	return file.Locked.Mark, ok
}

// OpenBackup opens what LockBackup locked, and returns any other doc as it is.
func OpenBackup(doc []byte, password string) ([]byte, error) {
	file, ok := readLocked(doc)
	switch {
	case !ok:
		return doc, nil
	case password == "":
		return nil, ErrBackupLocked
	case len(file.Locked.Salts) > backupMaxLocks:
		return nil, errors.New("the backup is damaged: it names too many passwords")
	}
	for _, salt := range file.Locked.Salts {
		id, err := backupIdentity(password, salt)
		if err != nil {
			return nil, err
		}
		r, err := age.Decrypt(bytes.NewReader(file.Locked.Age), id)
		var wrong *age.NoIdentityMatchError
		if errors.As(err, &wrong) {
			continue
		}
		if err == nil {
			doc, err = io.ReadAll(r)
		}
		if err != nil {
			return nil, fmt.Errorf("the backup is damaged: %w", err)
		}
		return doc, nil
	}
	return nil, ErrBackupPassword
}
