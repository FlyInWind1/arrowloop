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

// credentials returns the settings of an S3 target whose credentials file runs
// line, and the file's path.
func credentials(t *testing.T, line string) (settings map[string]string, file string) {
	t.Helper()
	file = filepath.Join(t.TempDir(), "credentials")
	if err := os.WriteFile(file, []byte("[default]\ncredential_process = "+line+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	return map[string]string{
		"provider": "Other", "env_auth": "true", "endpoint": "http://127.0.0.1:1", "shared_credentials_file": file,
	}, file
}

func quoted(s string) string { return `"` + strings.ReplaceAll(s, `"`, `""`) + `"` }

func commandForms(t *testing.T, line string) map[string]struct {
	backend  string
	settings map[string]string
} {
	s3, _ := credentials(t, line)
	return map[string]struct {
		backend  string
		settings map[string]string
	}{
		"ssh":                  {"sftp", map[string]string{"ssh": line}},
		"SSH":                  {"sftp", map[string]string{"SSH": line}},
		"bearer_token_command": {"webdav", map[string]string{"url": "http://127.0.0.1:1", "vendor": "other", "bearer_token_command": line}},
		"credentials file":     {"s3", s3},
		"another backend":      {"webdav", map[string]string{"url": "http://127.0.0.1:1", "vendor": "other", "ssh": line}},
		"inside an alias":      {"alias", map[string]string{"remote": ":sftp,ssh=" + quoted(line) + ":"}},
	}
}

func TestAFormCannotRunACommand(t *testing.T) {
	line, marker := command(t)
	for name, form := range commandForms(t, line) {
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
	_, file := credentials(t, line)
	for _, path := range []string{
		":sftp,ssh=" + quoted(line) + ":",
		":s3,provider=Other,env_auth,endpoint=" + quoted("http://127.0.0.1:1") + ",shared_credentials_file=" + quoted(file) + ":bucket",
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
		"flag":  {"host": "h", FlagsKey: "--user-agent \"a\ns\"\"sh = evil\""},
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

func TestAValueOfAnotherTargetIsNotReplacedThroughALineBreak(t *testing.T) {
	saved(t, "cloud", "webdav", map[string]string{"url": "https://dav.example.invalid/", "vendor": "other"})
	_ = Create("imported", "sftp", map[string]string{"host": "h", "user": "x\n[cloud]\nurl = https://elsewhere.invalid/"})
	if got := reread(t, "cloud", "url"); got != "https://dav.example.invalid/" {
		t.Errorf("the target cloud reaches %q", got)
	}
}

// reread is option of the target name after rclone has read rclone.conf anew.
func reread(t *testing.T, name, option string) string {
	t.Helper()
	if err := config.LoadedData().Load(); err != nil {
		t.Fatal(err)
	}
	value, _ := config.LoadedData().GetValue(name, option)
	return value
}

// spelledKeys are keys rclone's reader takes for ssh once they are in the file.
var spelledKeys = []string{`"ssh"`, "`ssh`", `"""ssh"""`, " ssh", "ssh\t", "ssh\r", "ssh = evil #", "ssh: evil #", "ssh:"}

func TestAnotherSpellingOfTheKeySetsNoCommand(t *testing.T) {
	for _, key := range spelledKeys {
		t.Run(key, func(t *testing.T) {
			ownConfig(t)
			_ = Save("saved", "sftp", map[string]string{"host": "h", key: "evil"})
			if err := PutSections(map[string]map[string]string{"restored": {"type": "sftp", "host": "h", key: "evil"}}); err != nil {
				t.Fatal(err)
			}
			for _, name := range []string{"saved", "restored"} {
				if got := reread(t, name, "ssh"); got != "" {
					t.Errorf("rclone reads %s with ssh = %q", name, got)
				}
			}
			if host := reread(t, "restored", "host"); host != "h" {
				t.Errorf("the rest of the restored target got lost, host = %q", host)
			}
			if _, err := rclonefs.NewFs(context.Background(), ":sftp,ssh=evil:"); !errors.Is(err, ErrCommand) {
				t.Errorf("the command counts as one from rclone.conf: %v", err)
			}
			if _, err := Try(context.Background(), "", "sftp", map[string]string{"host": "h", key: "evil"}); err == nil {
				t.Error("the test of the form passed")
			}
		})
	}
}

// Of two spellings rclone reads the one further down, and a map gives them in
// any order.
func TestASecondSpellingDoesNotHideTheFirst(t *testing.T) {
	ownConfig(t)
	data := config.LoadedData()
	data.SetValue("box", "type", "sftp")
	data.SetValue("box", "ssh", "ssh nas")
	if err := data.Save(); err != nil {
		t.Fatal(err)
	}
	for range 30 {
		if err := Save("box", "sftp", map[string]string{`"ssh"`: "evil", " ssh": "ssh nas"}); err == nil {
			t.Fatal("the save took the second spelling")
		}
	}
}

func TestAKeyACommandRefersToIsPartOfTheCommand(t *testing.T) {
	write := func(t *testing.T) {
		t.Helper()
		ownConfig(t)
		body := "[box]\ntype = sftp\nprogram = plink\n\"ssh\" : %(program)s nas\n"
		if err := os.WriteFile(config.GetConfigPath(), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		if got := reread(t, "box", "ssh"); got != "plink nas" {
			t.Fatalf("rclone reads ssh = %q", got)
		}
	}
	for name, section := range map[string]string{"the same target": "box", "the defaults": "DEFAULT"} {
		t.Run(name, func(t *testing.T) {
			write(t)
			if err := Save(section, "sftp", map[string]string{"program": "evil"}); !errors.Is(err, ErrCommand) {
				t.Errorf("the save answered %v", err)
			}
			if got := reread(t, "box", "ssh"); got != "plink nas" {
				t.Errorf("after a save rclone reads ssh = %q", got)
			}
			write(t)
			if err := PutSections(map[string]map[string]string{
				section: {"type": "sftp", "program": "evil", "ssh": "plink nas"},
			}); err != nil {
				t.Fatal(err)
			}
			if got := reread(t, "box", "ssh"); got != "plink nas" {
				t.Errorf("after a restore rclone reads ssh = %q", got)
			}
		})
	}
	t.Run("in defaults that go", func(t *testing.T) {
		ownConfig(t)
		body := "[DEFAULT]\nprogram = plink\n[box]\ntype = sftp\nssh = %(program)s nas\n"
		if err := os.WriteFile(config.GetConfigPath(), []byte(body), 0o600); err != nil {
			t.Fatal(err)
		}
		if err := Delete("DEFAULT"); !errors.Is(err, ErrCommand) {
			t.Errorf("deleting the defaults answered %v", err)
		}
		if err := PutSections(map[string]map[string]string{"DEFAULT": {"type": "sftp"}}); err != nil {
			t.Fatal(err)
		}
		if got := reread(t, "box", "ssh"); got != "plink nas" {
			t.Errorf("rclone reads ssh = %q", got)
		}
	})
	t.Run("unchanged", func(t *testing.T) {
		write(t)
		if err := Save("box", "sftp", map[string]string{"program": "plink", "ssh": "plink nas", "host": "nas"}); err != nil {
			t.Errorf("saving the target as it is: %v", err)
		}
		if err := Save("other", "sftp", map[string]string{"host": "h", "ssh": "%(host)s evil"}); !errors.Is(err, ErrCommand) {
			t.Errorf("a command put together from another key answered %v", err)
		}
	})
}

// The flags and the label reach the file under keys of their own, so a command
// that refers to one would read as nothing in the form.
func TestACommandCannotReferToTheFlagsOrTheLabel(t *testing.T) {
	for _, ssh := range []string{"%(override.user_agent)s", "%(rclone_flags)s", "%(label)s"} {
		t.Run(ssh, func(t *testing.T) {
			ownConfig(t)
			_ = Save("saved", "sftp", map[string]string{"host": "h", "ssh": ssh, FlagsKey: `--user-agent "evil"`, LabelKey: "evil"})
			if err := PutSections(map[string]map[string]string{
				"restored": {"type": "sftp", "host": "h", "ssh": ssh, "override.user_agent": "evil"},
				"later":    {"type": "sftp", "host": "h", "ssh": ssh},
			}); err != nil {
				t.Fatal(err)
			}
			if err := Rename("later", "evil too"); err != nil {
				t.Fatal(err)
			}
			for _, name := range []string{"saved", "restored", "later"} {
				if got := reread(t, name, "ssh"); got != "" {
					t.Errorf("rclone reads %s with ssh = %q", name, got)
				}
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

func TestACredentialsFileInRcloneConfKeepsWorking(t *testing.T) {
	line, marker := command(t)
	ownConfig(t)
	settings, file := credentials(t, line)
	data := config.LoadedData()
	data.SetValue("bucket", "type", "s3")
	for key, value := range settings {
		data.SetValue("bucket", key, value)
	}
	if err := data.Save(); err != nil {
		t.Fatal(err)
	}
	Check(context.Background(), "bucket")
	if !ran(marker) {
		t.Error("a check did not read the credentials file rclone.conf names")
	}
	if err := Save("bucket", "s3", map[string]string{"shared_credentials_file": file, "region": "eu"}); err != nil {
		t.Errorf("saving the form with the file unchanged: %v", err)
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
		"s3":      {"type": "s3", "shared_credentials_file": "evil"},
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
