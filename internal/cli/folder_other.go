//go:build !windows

package cli

import "os"

func newFolder(dir string) error { return os.MkdirAll(dir, 0o755) }
