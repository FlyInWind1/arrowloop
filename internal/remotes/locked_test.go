package remotes

import (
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

func TestALockedConfigurationWithoutItsPasswordIsRefusedWithAReason(t *testing.T) {
	path := lockedConf(t, "open sesame")
	t.Setenv("RCLONE_CONFIG_PASS", "")
	err := Readable()
	if err == nil {
		t.Fatal("a locked configuration was taken without its password")
	}
	for _, want := range []string{path, "password", "RCLONE_CONFIG_PASS"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("the reason %q does not name %s", err, want)
		}
	}
}

func TestALockedConfigurationOpensWithThePasswordInTheEnvironment(t *testing.T) {
	lockedConf(t, "open sesame")
	t.Setenv("RCLONE_CONFIG_PASS", "open sesame")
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
		if err := Readable(); err != nil {
			t.Errorf("%s: %v", path, err)
		}
	}
}
