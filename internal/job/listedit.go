package job

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
)

// ErrNoList is the answer for a name that is no file in the lists folder.
var ErrNoList = errors.New("there is no such list in the lists folder")

// A LineError is a list line that reads as no pattern ArrowLoop can use.
type LineError struct {
	Line int
	msg  string
}

func (e *LineError) Error() string { return e.msg }

func lineError(n int, format string, args ...any) error {
	return &LineError{Line: n, msg: fmt.Sprintf(format, args...)}
}

// ListFile is the file the shared list name is read from. The name has to be
// one the lists folder holds, so no name reaches a file outside it.
func (c *Config) ListFile(name string) (string, error) {
	if name == "" || strings.ContainsAny(name, `/\`) || strings.Contains(name, "..") {
		return "", fmt.Errorf("%w: %q", ErrNoList, name)
	}
	names, err := listFiles(c.ListsDir())
	if err != nil {
		return "", err
	}
	if !slices.Contains(names, name+".txt") {
		return "", fmt.Errorf("%w: %q", ErrNoList, name)
	}
	return filepath.Join(c.ListsDir(), name+".txt"), nil
}

// ListText is the list file as it is written, comments and blank lines too.
func (c *Config) ListText(name string) (string, error) {
	file, err := c.ListFile(name)
	if err != nil {
		return "", err
	}
	data, err := os.ReadFile(file)
	if err != nil {
		return "", fmt.Errorf("read the list %s: %w", file, err)
	}
	return string(data), nil
}

// SaveList writes text over the list file name as it stands, once every line
// reads as a pattern. The file is replaced in one rename, so a run reading it
// meanwhile sees the old list or the new one and never half of each.
func (c *Config) SaveList(name, text string) error {
	file, err := c.ListFile(name)
	if err != nil {
		return err
	}
	if _, err := rsyncPatterns([]byte(text)); err != nil {
		return err
	}
	was, err := os.Stat(file)
	if err != nil {
		return fmt.Errorf("read the list %s: %w", file, err)
	}
	// Not ending in .txt, so the lists folder never counts it as a list.
	f, err := os.CreateTemp(filepath.Dir(file), "."+filepath.Base(file)+".*.saving")
	if err != nil {
		return fmt.Errorf("write the list %s: %w", file, err)
	}
	tmp := f.Name()
	_, err = f.WriteString(text)
	if err == nil {
		err = f.Sync()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = os.Chmod(tmp, was.Mode().Perm())
	}
	if err == nil {
		keepOwner(tmp, was)
		err = fsretry.Rename(tmp, file)
	}
	if err != nil {
		os.Remove(tmp)
		return fmt.Errorf("write the list %s: %w", file, err)
	}
	// Best effort: Windows cannot sync a folder, and the list is safe in its
	// synced file either way.
	if d, err := os.Open(filepath.Dir(file)); err == nil {
		_ = d.Sync()
		_ = d.Close()
	}
	return nil
}
