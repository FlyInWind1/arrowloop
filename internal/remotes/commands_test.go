package remotes

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	_ "github.com/rclone/rclone/backend/alias"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
)

// markerEnv makes TestMain write the file it names and end, so the test binary
// can stand in for a command on every system.
const markerEnv = "ARROWLOOP_TEST_MARKER"

// command returns a command line that leaves a file behind when it runs, and
// the file's path.
func command(t *testing.T) (line, marker string) {
	t.Helper()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	marker = filepath.Join(t.TempDir(), "ran")
	t.Setenv(markerEnv, marker)
	return `"` + self + `"`, marker
}

func ran(marker string) bool {
	_, err := os.Stat(marker)
	return err == nil
}

func quoted(s string) string { return `"` + strings.ReplaceAll(s, `"`, `""`) + `"` }

func commandForms(line string) map[string]struct {
	backend  string
	settings map[string]string
} {
	return map[string]struct {
		backend  string
		settings map[string]string
	}{
		"ssh":                  {"sftp", map[string]string{"ssh": line}},
		"SSH":                  {"sftp", map[string]string{"SSH": line}},
		"bearer_token_command": {"webdav", map[string]string{"url": "http://127.0.0.1:1", "vendor": "other", "bearer_token_command": line}},
		"another backend":      {"webdav", map[string]string{"url": "http://127.0.0.1:1", "vendor": "other", "ssh": line}},
		"inside an alias":      {"alias", map[string]string{"remote": ":sftp,ssh=" + quoted(line) + ":"}},
	}
}

func TestAFormCannotRunACommand(t *testing.T) {
	line, marker := command(t)
	for name, form := range commandForms(line) {
		t.Run(name, func(t *testing.T) {
			ownConfig(t)
			_, tryErr := Try(context.Background(), "", form.backend, form.settings)
			saveErr := Save("box", form.backend, form.settings)
			if saveErr == nil {
				Check(context.Background(), "box")
			}
			if ran(marker) {
				os.Remove(marker)
				t.Errorf("the command ran (try: %v, save: %v)", tryErr, saveErr)
			}
		})
	}
}

func TestAPathCannotRunACommand(t *testing.T) {
	line, marker := command(t)
	ownConfig(t)
	if err := Save("box", "sftp", map[string]string{"host": "127.0.0.1", "port": "1", "user": "x"}); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{
		":sftp,ssh=" + quoted(line) + ":",
		"box,host=,port=,user=,ssh=" + quoted(line) + ":",
		":alias,remote=" + quoted(":sftp,ssh="+quoted(line)+":") + ":",
	} {
		_, err := rclonefs.NewFs(context.Background(), path)
		if ran(marker) {
			os.Remove(marker)
			t.Errorf("%s ran the command", path)
		}
		if !errors.Is(err, ErrCommand) {
			t.Errorf("%s answered %v", path, err)
		}
	}
}

func TestATargetCannotSetTheProcessesCommands(t *testing.T) {
	ownConfig(t)
	for _, key := range []string{"metadata_mapper", "password_command", "name_transform"} {
		for _, prefix := range []string{"global.", "override."} {
			dir := filepath.ToSlash(t.TempDir())
			if _, err := rclonefs.NewFs(context.Background(), ":alias,remote="+quoted(dir)+","+prefix+key+"=all:"); err != nil {
				t.Fatal(err)
			}
		}
	}
	ci := rclonefs.GetConfig(context.Background())
	if len(ci.MetadataMapper) != 0 || len(ci.PasswordCommand) != 0 || len(ci.NameTransform) != 0 {
		t.Errorf("a path set metadata_mapper %q, password_command %q, name_transform %q", ci.MetadataMapper, ci.PasswordCommand, ci.NameTransform)
	}
}

// A line break in a value would otherwise start a line of its own in
// rclone.conf.
func TestAValueCannotAddALineToTheConfiguration(t *testing.T) {
	for name, settings := range map[string]map[string]string{
		"value": {"host": "h\nssh = evil"},
		"key":   {"host": "h", "x = 1\nssh": "evil"},
		"cr":    {"host": "h\rssh = evil"},
	} {
		t.Run(name, func(t *testing.T) {
			ownConfig(t)
			if err := Save("box", "sftp", settings); err != nil {
				return
			}
			if err := config.LoadedData().Load(); err != nil {
				t.Fatal(err)
			}
			if got, ok := config.LoadedData().GetValue("box", "ssh"); ok {
				t.Errorf("rclone.conf reads back ssh = %q", got)
			}
		})
	}
}

func TestACommandInTheFileKeepsRunning(t *testing.T) {
	line, marker := command(t)
	ownConfig(t)
	data := config.LoadedData()
	data.SetValue("box", "type", "sftp")
	data.SetValue("box", "ssh", line)
	if err := data.Save(); err != nil {
		t.Fatal(err)
	}

	Check(context.Background(), "box")
	if !ran(marker) {
		t.Error("a check did not run the command rclone.conf holds")
	}
	os.Remove(marker)

	if _, err := Try(context.Background(), "box", "sftp", map[string]string{"ssh": line}); errors.Is(err, ErrCommand) || !ran(marker) {
		t.Errorf("a test of the unchanged form was refused: %v", err)
	}
	if err := Save("box", "sftp", map[string]string{"ssh": line, "shell_type": "unix"}); err != nil {
		t.Errorf("saving the form with the command unchanged: %v", err)
	}
	if err := Save("box", "sftp", map[string]string{"ssh": line + " -v"}); !errors.Is(err, ErrCommand) {
		t.Errorf("changing the command answered %v", err)
	}
	if err := Save("other", "sftp", map[string]string{"ssh": line}); !errors.Is(err, ErrCommand) {
		t.Errorf("giving another target the command answered %v", err)
	}
	if err := Save("box", "sftp", map[string]string{"ssh": "", "host": "nas.lan"}); err != nil {
		t.Errorf("clearing the command: %v", err)
	}
}

func TestACommandInTheEnvironmentRuns(t *testing.T) {
	line, marker := command(t)
	ownConfig(t)
	t.Setenv("RCLONE_SFTP_SSH", line)
	if _, err := rclonefs.NewFs(context.Background(), ":sftp:"); errors.Is(err, ErrCommand) || !ran(marker) {
		t.Errorf("the command from the environment was refused: %v", err)
	}
}

func TestABackupBringsNoCommand(t *testing.T) {
	ownConfig(t)
	data := config.LoadedData()
	data.SetValue("kept", "type", "sftp")
	data.SetValue("kept", "ssh", "ssh nas")
	if err := PutSections(map[string]map[string]string{
		"kept":    {"type": "sftp", "ssh": "ssh nas"},
		"changed": {"type": "sftp", "host": "nas.lan", "SSH": "evil"},
		"webdav":  {"type": "webdav", "bearer_token_command": "evil"},
	}); err != nil {
		t.Fatal(err)
	}
	if got, _ := data.GetValue("kept", "ssh"); got != "ssh nas" {
		t.Errorf("the command that was in the file already is %q", got)
	}
	for name, section := range Sections() {
		for key, value := range section {
			if value == "evil" {
				t.Errorf("%s.%s = %q came in with the backup", name, key, value)
			}
		}
	}
	if got, _ := data.GetValue("changed", "host"); got != "nas.lan" {
		t.Errorf("the rest of the target got lost, host = %q", got)
	}
}

func TestTheFormOffersNoCommand(t *testing.T) {
	for _, b := range Backends() {
		for _, o := range b.Options {
			if isCommand(o.Name) {
				t.Errorf("the form for %s offers %s", b.Name, o.Name)
			}
		}
	}
}

// A new rclone may bring another option of this kind.
func TestNoOtherOptionNamesAProgram(t *testing.T) {
	// These run on the server at the other end.
	remote := []string{"server_command", "md5sum_command", "sha1sum_command", "crc32sum_command",
		"sha256sum_command", "blake3sum_command", "xxh3sum_command", "xxh128sum_command"}
	for _, info := range rclonefs.Registry {
		for _, o := range info.Options {
			if strings.Contains(o.Name, "command") && !isCommand(o.Name) && !slices.Contains(remote, o.Name) {
				t.Errorf("%s has the option %s: %s", info.Name, o.Name, firstLine(o.Help))
			}
		}
	}
}
