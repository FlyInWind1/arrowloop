package remotes

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configfile"
	"golang.org/x/term"
)

// Readable reports why rclone's configuration cannot be read. rclone itself
// ends the process over that on the first look at a target, and without a
// terminal nobody can answer when it asks for the password.
func Readable() error {
	ci := fs.GetConfig(context.Background())
	ask := ci.AskPassword
	ci.AskPassword = ask && term.IsTerminal(int(os.Stdin.Fd()))
	// Asking again beats going on with the targets read earlier: the next save
	// would write them unlocked over a file locked in the meantime.
	defer func() { ci.AskPassword = ask }()

	err := (&configfile.Storage{}).Load()
	if err == nil || errors.Is(err, config.ErrorConfigFileNotFound) {
		return nil
	}
	path := config.GetConfigPath()
	if raw, readErr := os.ReadFile(path); readErr == nil && bytes.Contains(raw, []byte("RCLONE_ENCRYPT_V0:")) && os.Getenv("RCLONE_CONFIG_PASS") == "" {
		return fmt.Errorf("the rclone configuration %s is locked with a password. Set the environment variable RCLONE_CONFIG_PASS to that password, or remove the password with \"rclone config\"", path)
	}
	return fmt.Errorf("read the rclone configuration %s: %w", path, err)
}
