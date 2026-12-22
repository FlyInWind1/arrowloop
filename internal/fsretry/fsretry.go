// Package fsretry changes files the way Windows lets them be changed.
package fsretry

import (
	"errors"
	"io/fs"
	"os"
	"runtime"
	"syscall"
	"time"
)

// Rename is os.Rename, retried as Do retries.
func Rename(from, to string) error {
	return Do(func() error { return os.Rename(from, to) })
}

// sharingViolation is Windows' answer about a file somebody else has open,
// which package syscall has no name for.
const sharingViolation = syscall.Errno(32)

// Do runs op, and runs it again for up to three seconds while Windows refuses
// it. A virus scanner or the search indexer opens a file it has just seen
// written and holds it briefly, and until it lets go the file cannot be
// renamed, replaced or removed. Elsewhere a refusal is final.
func Do(op func() error) error {
	err := op()
	if runtime.GOOS != "windows" {
		return err
	}
	for range 30 {
		if !errors.Is(err, fs.ErrPermission) && !errors.Is(err, sharingViolation) {
			return err
		}
		time.Sleep(100 * time.Millisecond)
		err = op()
	}
	return err
}
