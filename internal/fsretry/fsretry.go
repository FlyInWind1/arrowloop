// Package fsretry changes files the way Windows lets them be changed.
package fsretry

import (
	"errors"
	"io/fs"
	"os"
	"runtime"
	"time"
)

// Rename is os.Rename, retried as Do retries.
func Rename(from, to string) error {
	return Do(func() error { return os.Rename(from, to) })
}

// Do runs op, and runs it again for up to three seconds while Windows refuses
// it. A virus scanner or the search indexer opens a file it has just seen
// written and holds it briefly, and until it lets go the file cannot be
// renamed or replaced. Elsewhere a refusal is final.
func Do(op func() error) error {
	err := op()
	if runtime.GOOS != "windows" {
		return err
	}
	for range 30 {
		if !errors.Is(err, fs.ErrPermission) {
			return err
		}
		time.Sleep(100 * time.Millisecond)
		err = op()
	}
	return err
}
