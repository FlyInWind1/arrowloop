package main

import (
	"context"
	"fmt"
	"io"
	"path/filepath"

	"github.com/rclone/rclone/fs/config"

	"github.com/junkerderprovinz/arrowloop/internal/cli"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// isCommand reports whether the program was started with one of the engine's
// commands first, which it runs instead of opening the window. Flags of its
// own, such as --tray, still open the window.
func isCommand(args []string) bool {
	return len(args) > 0 && cli.IsCommand(args[0])
}

// command runs one of the engine's commands on the window's own
// configuration, so `ArrowLoop run Fotos` needs no -config. It touches nothing
// the window owns: no window, no tray icon, no single-instance lock that would
// bring a running copy forward. A job that copy is running is left to it (see
// package joblock).
func command(args []string, stdout, stderr io.Writer) int {
	path, err := configLocation("")
	if err != nil {
		fmt.Fprintln(stderr, "error:", err)
		return 1
	}
	return cli.Main(args, cli.Options{
		Config:   path,
		Remotes:  useRcloneConfig,
		KeyStore: keyStoreFor,
		Wifi:     systemWifi,
		Hold:     holdFor,
		Stdout:   stdout,
		Stderr:   stderr,
	})
}

// holdFor holds a command's automatic runs like the window's own. It reads the
// settings on each call, since the window can change them while a command such
// as daemon keeps running.
func holdFor(configPath string) daemon.Condition {
	return func(ctx context.Context, j job.Job) error {
		window := deskset.Open(configPath)
		return pausable(window, powerCondition(window))(ctx, j)
	}
}

func keyStoreFor(configPath string) security.KeyStore {
	return systemKeyStore{folder: filepath.Dir(configPath)}
}

// useRcloneConfig points rclone at the configuration rcloneConfig names for
// the engine's configuration at configPath.
func useRcloneConfig(configPath string) error {
	if path := rcloneConfig(configPath); path != "" {
		return config.SetConfigPath(path)
	}
	return nil
}
