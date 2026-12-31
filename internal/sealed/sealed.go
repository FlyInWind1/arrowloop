// Package sealed keeps the app's own files encrypted, so a copy of the
// configuration folder names no job, target or file. The text files with shared
// lists stay as they are, for the other programs that read them. It does so
// only while a password or a recovery code opens the key as well, since a
// folder nobody can open is lost with its machine.
//
// The form is one for the whole process, as rclone's configuration is.
package sealed

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"sync"

	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
	"github.com/junkerderprovinz/arrowloop/internal/security"
	"github.com/junkerderprovinz/parleyport/kit/sealeddb"
)

// ErrLocked is returned for a sealed file while no key is in use.
var ErrLocked = errors.New("it is sealed, and the key that opens it is locked")

var form struct {
	sync.RWMutex
	key []byte
	on  bool
}

// Use sets the key, and whether files are written sealed with it.
func Use(key []byte, on bool) {
	form.Lock()
	defer form.Unlock()
	form.key, form.on = key, on
}

// Key is the key in use, or nil without one.
func Key() []byte {
	key, _ := inUse()
	return key
}

// On reports whether files are written sealed.
func On() bool {
	_, on := inUse()
	return on
}

func inUse() (key []byte, on bool) {
	form.RLock()
	defer form.RUnlock()
	return form.key, form.on
}

// Open opens the file at path for reading, sealed or not.
func Open(path string) (io.ReadCloser, error) {
	defer hold(path)()
	return open(path)
}

func open(path string) (io.ReadCloser, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	raw := bufio.NewReader(f)
	in := reading{Reader: raw, Closer: f}
	if head, _ := raw.Peek(security.SealedPrefixLen); !security.IsSealed(head) {
		return in, nil
	}
	key, _ := inUse()
	if key == nil {
		_ = f.Close()
		return nil, fmt.Errorf("read %s: %w", path, ErrLocked)
	}
	if in.Reader, err = security.UnsealFrom(key, raw); err != nil {
		_ = f.Close()
		return nil, fmt.Errorf("read %s: %w", path, err)
	}
	return in, nil
}

type reading struct {
	io.Reader
	io.Closer
}

// ReadFile reads the file at path, sealed or not.
func ReadFile(path string) ([]byte, error) {
	defer hold(path)()
	f, err := open(path)
	if err != nil {
		return nil, err
	}
	defer func() { _ = f.Close() }()
	return io.ReadAll(f)
}

// Create creates the file at path in the form in use, as os.OpenFile would
// with perm. It is complete once it is closed without an error.
func Create(path string, perm fs.FileMode) (io.WriteCloser, error) {
	f, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, perm)
	if err != nil {
		return nil, err
	}
	key, on := inUse()
	if !on {
		return f, nil
	}
	w, err := security.SealTo(key, f)
	if err != nil {
		_ = f.Close()
		return nil, fmt.Errorf("seal %s: %w", path, err)
	}
	return sealing{WriteCloser: w, file: f}, nil
}

type sealing struct {
	io.WriteCloser
	file *os.File
}

func (s sealing) Close() error {
	return errors.Join(s.WriteCloser.Close(), s.file.Close())
}

// WriteFile writes data to path in the form in use, as os.WriteFile does.
func WriteFile(path string, data []byte, perm fs.FileMode) error {
	return write(path, bytes.NewReader(data), perm)
}

func write(path string, from io.Reader, perm fs.FileMode) error {
	f, err := Create(path, perm)
	if err != nil {
		return err
	}
	_, err = io.Copy(f, from)
	return errors.Join(err, f.Close())
}

// holding keeps reading and changing one file apart. Windows Server can show a
// file as missing for the moment another is renamed over it, and most callers
// take a missing file for an empty one.
var holding sync.Map

func hold(path string) (release func()) {
	mu, _ := holding.LoadOrStore(filepath.Clean(path), &sync.Mutex{})
	mu.(*sync.Mutex).Lock()
	return mu.(*sync.Mutex).Unlock
}

// Replace writes data beside the file at path in the form in use and renames
// it into place, so a crash leaves the old file intact. A check that refuses
// the written file, unless nil, leaves the old one too.
func Replace(path string, data []byte, perm fs.FileMode, check func(tmp string) error) error {
	defer hold(path)()
	return replace(path, bytes.NewReader(data), perm, check)
}

// ReplaceFrom does the same with what from reads, for data too large to hold.
func ReplaceFrom(path string, from io.Reader, perm fs.FileMode) error {
	defer hold(path)()
	return replace(path, from, perm, nil)
}

func replace(path string, from io.Reader, perm fs.FileMode, check func(tmp string) error) error {
	tmp := path + ".writing"
	err := write(tmp, from, perm)
	if err == nil && check != nil {
		err = check(tmp)
	}
	if err == nil {
		err = fsretry.Rename(tmp, path)
	}
	if err != nil {
		_ = os.Remove(tmp)
	}
	return err
}

// Rewrite brings the file at path into the form in use. A missing one is fine.
func Rewrite(path string) error {
	defer hold(path)()
	is, info, err := formOf(path)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil || is == On() {
		return err
	}
	f, err := open(path)
	if err != nil {
		return err
	}
	defer func() { _ = f.Close() }()
	// Windows does not replace a file that is still open.
	return replace(path, f, info.Mode().Perm(), func(string) error { return f.Close() })
}

// Remove takes the file at path away. A missing one is fine.
func Remove(path string) error {
	defer hold(path)()
	err := fsretry.Do(func() error { return os.Remove(path) })
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return err
}

// formOf reports whether the file at path is sealed.
func formOf(path string) (bool, fs.FileInfo, error) {
	f, err := os.Open(path)
	if err != nil {
		return false, nil, err
	}
	defer func() { _ = f.Close() }()
	head := make([]byte, security.SealedPrefixLen)
	n, err := io.ReadFull(f, head)
	if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
		return false, nil, err
	}
	info, err := f.Stat()
	return security.IsSealed(head[:n]), info, err
}

// Database opens the SQLite database at path in the form in use, for many
// readers and one writer.
func Database(ctx context.Context, path string) (*sealeddb.DB, error) {
	key, on := inUse()
	return sealeddb.Open(ctx, path, sealeddb.Options{Key: key, Clear: !on, Pragmas: []string{"journal_mode=WAL"}})
}
