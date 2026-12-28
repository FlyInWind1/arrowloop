// Package container tells whether the program runs in a container.
package container

import (
	"os"
	"path/filepath"
)

// Root is where the marker files are looked for, which a test changes.
var Root = "/"

// Inside reports whether the program runs in a container of Docker or Podman.
func Inside() bool {
	for _, marker := range []string{".dockerenv", "run/.containerenv"} {
		if _, err := os.Stat(filepath.Join(Root, marker)); err == nil {
			return true
		}
	}
	return false
}
