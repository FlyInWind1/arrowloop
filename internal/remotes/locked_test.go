package remotes

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rclone/rclone/fs/config"
)

// lockedConf points rclone at a configuration locked with password.
func lockedConf(t *testing.T, password string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "rclone.conf")
	file, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	if err := config.SetConfigPassword(password); err != nil {
		t.Fatal(err)
	}
	if err := config.Encrypt(strings.NewReader("[mine]\ntype = webdav\n"), file); err != nil {
		t.Fatal(err)
	}
	if err := file.Close(); err != nil {
		t.Fatal(err)
	}
	config.ClearConfigPassword()
	t.Cleanup(config.ClearConfigPassword)
	t.Cleanup(keepConfigPath(t))
	if err := config.SetConfigPath(path); err != nil {
		t.Fatal(err)
	}
	return path
}

// passwordIn keeps the targets' password in dir, sealed with a key of its own.
func passwordIn(dir string, key byte) Password {
	return PasswordBeside(filepath.Join(dir, "arrowloop.json"), bytes.Repeat([]byte{key}, 32))
}

// restart forgets the password in force, as the next start does.
func restart() { config.ClearConfigPassword() }

func TestALockedConfigurationWaitsForItsPasswordOnce(t *testing.T) {
	lockedConf(t, "open sesame")
	t.Setenv("RCLONE_CONFIG_PASS", "")
	p := passwordIn(t.TempDir(), 1)
	if !p.Waiting() {
		t.Fatal("a locked configuration does not wait for its password")
	}
	for _, wrong := range []string{"open barley", " "} {
		if err := p.Open(wrong); !errors.Is(err, ErrWrongPassword) {
			t.Errorf("the password %q = %v, want ErrWrongPassword", wrong, err)
		}
	}
	if !p.Waiting() {
		t.Fatal("a wrong password ended the wait")
	}
	if err := p.Open("open sesame"); err != nil {
		t.Fatal(err)
	}
	if backend, _ := config.LoadedData().GetValue("mine", "type"); backend != "webdav" {
		t.Errorf("the target reads as %q, want webdav", backend)
	}
	kept, err := os.ReadFile(p.Path)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(kept), "sesame") {
		t.Error("the password is kept in the clear")
	}

	restart()
	if p.Waiting() {
		t.Error("the next start asks for the password again")
	}
	if err := Readable(); err != nil {
		t.Error(err)
	}
}

func TestAKeptPasswordThatOpensNothingIsAskedForAgain(t *testing.T) {
	path := lockedConf(t, "open sesame")
	t.Setenv("RCLONE_CONFIG_PASS", "")
	dir := t.TempDir()
	if err := passwordIn(dir, 1).Open("open sesame"); err != nil {
		t.Fatal(err)
	}
	restart()
	if !passwordIn(dir, 2).Waiting() {
		t.Error("a password sealed with another key opened the targets")
	}

	changed, err := os.ReadFile(lockedConf(t, "open barley"))
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, changed, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := config.SetConfigPath(path); err != nil {
		t.Fatal(err)
	}
	if !passwordIn(dir, 1).Waiting() {
		t.Error("a password changed in rclone is not asked for")
	}
}

func TestAPasswordThatCannotBeKeptLeavesTheTargetsClosed(t *testing.T) {
	lockedConf(t, "open sesame")
	t.Setenv("RCLONE_CONFIG_PASS", "")
	p := passwordIn(filepath.Join(t.TempDir(), "missing"), 1)
	if err := p.Open("open sesame"); err == nil || errors.Is(err, ErrWrongPassword) {
		t.Fatalf("a password that could not be kept = %v", err)
	}
	if !p.Waiting() {
		t.Error("the targets are open")
	}
}

func TestALockedConfigurationOpensWithThePasswordInTheEnvironment(t *testing.T) {
	lockedConf(t, "open sesame")
	t.Setenv("RCLONE_CONFIG_PASS", "open sesame")
	if passwordIn(t.TempDir(), 1).Waiting() {
		t.Error("waiting for a password the environment gives")
	}
	if err := Readable(); err != nil {
		t.Fatal(err)
	}
	if backend, _ := config.LoadedData().GetValue("mine", "type"); backend != "webdav" {
		t.Errorf("the target reads as %q, want webdav", backend)
	}
}

func TestAWrongPasswordInTheEnvironmentIsNamed(t *testing.T) {
	lockedConf(t, "open sesame")
	t.Setenv("RCLONE_CONFIG_PASS", "open barley")
	if err := Readable(); err == nil || !strings.Contains(err.Error(), "RCLONE_CONFIG_PASS") {
		t.Errorf("a wrong password = %v, want it named", err)
	}
}

func TestAPlainOrMissingConfigurationIsReadable(t *testing.T) {
	t.Cleanup(keepConfigPath(t))
	dir := t.TempDir()
	plain := filepath.Join(dir, "plain.conf")
	if err := os.WriteFile(plain, []byte("[mine]\ntype = webdav\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{plain, filepath.Join(dir, "missing.conf")} {
		if err := config.SetConfigPath(path); err != nil {
			t.Fatal(err)
		}
		if passwordIn(dir, 1).Waiting() {
			t.Errorf("%s waits for a password", path)
		}
		if err := Readable(); err != nil {
			t.Errorf("%s: %v", path, err)
		}
	}
}

func TestTheTargetsAreLockedWithTheInstallsKey(t *testing.T) {
	t.Setenv("RCLONE_CONFIG", "")
	t.Setenv("RCLONE_CONFIG_PASS", "")
	t.Cleanup(keepConfigPath(t))
	t.Cleanup(restart)
	dir := t.TempDir()
	path, beside := filepath.Join(dir, "rclone.conf"), filepath.Join(dir, "arrowloop.json")
	key := bytes.Repeat([]byte{1}, 32)
	if err := os.WriteFile(path, []byte("[mine]\ntype = webdav\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := config.SetConfigPath(path); err != nil {
		t.Fatal(err)
	}
	read := func() string {
		body, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		return string(body)
	}

	if err := Seal(beside, key, true); err != nil {
		t.Fatal(err)
	}
	if strings.Contains(read(), "webdav") {
		t.Fatalf("the targets are readable:\n%s", read())
	}
	restart()
	if passwordIn(dir, 1).Waiting() {
		t.Fatal("the next start asks for a password nobody set")
	}
	if backend, _ := config.LoadedData().GetValue("mine", "type"); backend != "webdav" {
		t.Errorf("the target reads as %q, want webdav", backend)
	}
	if err := Seal(beside, key, false); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(read(), "webdav") {
		t.Errorf("the targets stayed locked:\n%s", read())
	}
}

func TestAPasswordSetInRcloneIsLeftAlone(t *testing.T) {
	t.Setenv("RCLONE_CONFIG", "")
	t.Setenv("RCLONE_CONFIG_PASS", "")
	path := lockedConf(t, "open sesame")
	beside := filepath.Join(filepath.Dir(path), "arrowloop.json")
	p := PasswordBeside(beside, bytes.Repeat([]byte{1}, 32))
	if err := p.Open("open sesame"); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(path)
	for _, on := range []bool{true, false} {
		if err := Seal(beside, p.Key, on); err != nil {
			t.Fatal(err)
		}
	}
	if after, _ := os.ReadFile(path); !bytes.Equal(before, after) {
		t.Error("the file with a password of its own was written")
	}
}
