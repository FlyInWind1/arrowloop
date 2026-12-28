//go:build !linux

package appdata

import "os"

const noFollow = 0

// handOver has nothing to do where there are no app folders to adopt into.
func (h *handler) handOver(f *os.File, app *os.Root, dir bool) error { return nil }
