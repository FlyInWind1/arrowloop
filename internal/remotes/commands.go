package remotes

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"strings"

	_ "github.com/rclone/rclone/backend/s3"
	_ "github.com/rclone/rclone/backend/sftp"
	_ "github.com/rclone/rclone/backend/webdav"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
	"github.com/unknwon/goconfig"
)

// commandOptions are the backend options that make rclone start a program on
// this computer.
var commandOptions = map[string]string{
	"sftp":   "ssh",
	"webdav": "bearer_token_command",
	// The AWS SDK runs the credential_process this file may name.
	"s3": "shared_credentials_file",
}

// processCommands are the options that do so for the whole process, which
// rclone reads from any target or path as global. and override. keys.
var processCommands = []string{"metadata_mapper", "name_transform", "password_command"}

// ErrCommand is the refusal of a command that neither rclone.conf nor the
// environment holds. Whoever reaches the interface could otherwise run
// anything with the rights of this process.
var ErrCommand = errors.New("this option can start a program on this computer, so it can only be set in rclone.conf itself")

func init() {
	for backend, option := range commandOptions {
		wrap(backend, func(next newFs) newFs {
			return func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
				if line, _ := m.Get(option); line != "" && !ownCommand(option, line) {
					return nil, fmt.Errorf("%s: %w", option, ErrCommand)
				}
				return next(ctx, name, root, m)
			}
		})
	}
	rclonefs.ConfigOptionsInfo = slices.DeleteFunc(slices.Clone(rclonefs.ConfigOptionsInfo), func(o rclonefs.Option) bool {
		return slices.Contains(processCommands, o.Name)
	})
}

// ownCommand reports whether a target in rclone.conf or a variable of this
// process sets option to line.
func ownCommand(option, line string) bool {
	data := config.LoadedData()
	for _, name := range data.GetSectionList() {
		if saved, _ := data.GetValue(name, option); saved == line {
			return true
		}
	}
	suffix := "_" + strings.ToUpper(option)
	return slices.ContainsFunc(os.Environ(), func(v string) bool {
		key, value, _ := strings.Cut(v, "=")
		return value == line && strings.HasPrefix(key, "RCLONE_") && strings.HasSuffix(key, suffix)
	})
}

// isCommand reports whether key names a command option of any backend, since
// a target can change its type later.
func isCommand(key string) bool {
	for _, option := range commandOptions {
		if strings.EqualFold(key, option) {
			return true
		}
	}
	return false
}

// checkCommands refuses settings that would give the target called name, or
// any other, a command it does not have already.
func checkCommands(name string, settings map[string]string) error {
	if name == "" {
		// No target can be called this, so the form changes none.
		name = ":form"
	}
	set := func(conf *goconfig.ConfigFile, key, value string) {
		switch value {
		case Placeholder:
		case "":
			conf.DeleteKey(name, key)
		default:
			conf.SetValue(name, key, value)
		}
	}
	// Each one by itself first: of two spellings of a key rclone reads only
	// the later, and the order here is not the one of the save.
	for key, value := range settings {
		if err := checkEdit(func(conf *goconfig.ConfigFile) { set(conf, key, value) }); err != nil {
			return err
		}
	}
	return checkEdit(func(conf *goconfig.ConfigFile) {
		for key, value := range settings {
			set(conf, key, value)
		}
	})
}

// checkEdit refuses an edit of rclone.conf that gives a target a command it
// does not have already. It compares what rclone reads from the file before
// and after, since rclone takes a quoted key for the option it names and puts
// a command together from the keys it refers to.
func checkEdit(edit func(*goconfig.ConfigFile)) error {
	text, err := config.LoadedData().Serialize()
	if err != nil {
		return err
	}
	had, err := goconfig.LoadFromReader(strings.NewReader(text))
	if err != nil {
		return fmt.Errorf("read rclone's configuration: %w", err)
	}
	edited, err := goconfig.LoadFromReader(strings.NewReader(text))
	if err != nil {
		return fmt.Errorf("read rclone's configuration: %w", err)
	}
	edit(edited)
	var written bytes.Buffer
	if err := goconfig.SaveConfigData(edited, &written); err != nil {
		return err
	}
	has, err := goconfig.LoadFromReader(&written)
	if err != nil {
		return errors.New("rclone could not read its configuration with these settings in it")
	}
	for _, name := range has.GetSectionList() {
		for _, key := range has.GetKeyList(name) {
			if !isCommand(key) {
				continue
			}
			line, _ := has.GetValue(name, key)
			if saved, _ := had.GetValue(name, key); line != "" && line != saved {
				return fmt.Errorf("%s: %w", key, ErrCommand)
			}
		}
	}
	return nil
}
