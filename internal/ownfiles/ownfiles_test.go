package ownfiles_test

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/junkerderprovinz/parleyport/kit/hostpath"
	"github.com/rclone/rclone/fs/config"

	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
)

// installed makes a configuration and an rclone.conf in folders of their own
// and guards them.
func installed(t *testing.T) (configPath, rcloneConf string) {
	t.Helper()
	dir := t.TempDir()
	configPath = touch(t, filepath.Join(dir, "config", "arrowloop.json"))
	rcloneConf = touch(t, filepath.Join(dir, "rclone", "rclone.conf"))
	was := config.GetConfigPath()
	if err := config.SetConfigPath(rcloneConf); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := config.SetConfigPath(was); err != nil {
			t.Error(err)
		}
	})
	keep(t, configPath)
	return configPath, rcloneConf
}

func keep(t *testing.T, configPath string) {
	t.Helper()
	if err := ownfiles.Keep(configPath); err != nil {
		t.Fatal(err)
	}
}

func touch(t *testing.T, path string) string {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func refused(t *testing.T, path string) {
	t.Helper()
	if err := ownfiles.Check(path); !errors.Is(err, ownfiles.ErrOwn) {
		t.Errorf("%s answered %v", path, err)
	}
}

func allowed(t *testing.T, path string) {
	t.Helper()
	if err := ownfiles.Check(path); err != nil {
		t.Errorf("%s was refused: %v", path, err)
	}
}

func TestTheConfigurationFolderIsGuardedWithAllBelowIt(t *testing.T) {
	configPath, rcloneConf := installed(t)
	own := filepath.Dir(configPath)
	refused(t, own)
	refused(t, configPath)
	refused(t, filepath.Join(own, "scripts", "stop.sh"))
	refused(t, rcloneConf)
	refused(t, rcloneConf+".7f3a.partial")
	allowed(t, filepath.Join(filepath.Dir(rcloneConf), "notes.txt"))
	allowed(t, filepath.Dir(own))
	allowed(t, own+"-old")
}

func TestAnRcloneConfThatIsNotThereYetIsGuarded(t *testing.T) {
	_, rcloneConf := installed(t)
	if err := os.RemoveAll(filepath.Dir(rcloneConf)); err != nil {
		t.Fatal(err)
	}
	refused(t, rcloneConf)
}

func TestALinkDoesNotLeadAroundTheGuard(t *testing.T) {
	configPath, rcloneConf := installed(t)
	outside := t.TempDir()
	link := filepath.Join(outside, "link")
	if err := os.Symlink(filepath.Dir(configPath), link); err != nil {
		t.Skipf("no links here: %v", err)
	}
	refused(t, filepath.Join(link, "arrowloop.json"))
	refused(t, filepath.Join(link, "new", "file"))

	file := filepath.Join(outside, "conf")
	if err := os.Symlink(rcloneConf, file); err != nil {
		t.Fatal(err)
	}
	refused(t, file)
}

func TestAHardLinkToRcloneConfIsGuarded(t *testing.T) {
	_, rcloneConf := installed(t)
	other := filepath.Join(t.TempDir(), "other")
	if err := os.Link(rcloneConf, other); err != nil {
		t.Skipf("no hard links here: %v", err)
	}
	refused(t, other)
}

func TestAConfigurationInTheHomeFolderLeavesTheRestOfItFree(t *testing.T) {
	configPath, _ := installed(t)
	home := filepath.Dir(configPath)
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	keep(t, configPath)
	allowed(t, filepath.Join(home, "Documents", "a.txt"))
	refused(t, configPath)
	refused(t, configPath+".writing")
}

func TestACopyOfTheConfigurationFolderStaysWritable(t *testing.T) {
	configPath, rcloneConf := installed(t)
	backup := filepath.Join(t.TempDir(), "appdata", "arrowloop")
	for _, own := range []string{configPath, rcloneConf} {
		allowed(t, touch(t, filepath.Join(backup, filepath.Base(own))))
	}
	allowed(t, filepath.Join(backup, "history.db"))
	allowed(t, backup)
	if ownfiles.In(filepath.Dir(backup)) {
		t.Error("a copy counts as the configuration")
	}
}

func TestAFolderAboveHoldsTheConfiguration(t *testing.T) {
	configPath, rcloneConf := installed(t)
	for _, dir := range []string{filepath.Dir(configPath), filepath.Dir(rcloneConf), filepath.Dir(filepath.Dir(configPath))} {
		if !ownfiles.In(dir) {
			t.Errorf("%s holds a configuration", dir)
		}
	}
	if dir := t.TempDir(); ownfiles.In(dir) {
		t.Errorf("%s holds nothing", dir)
	}
}

func TestAFolderMountedFarAboveTheConfigurationHoldsIt(t *testing.T) {
	configPath, _ := installed(t)
	// A mount table lists real paths, which a temporary folder's is not on
	// every system.
	own, share := ownfiles.RealPath(filepath.Dir(configPath)), ownfiles.RealPath(t.TempDir())
	deep := filepath.Join(share, "tower", "docker", "appdata", "apps", "arrowloop")
	if err := os.MkdirAll(filepath.Dir(deep), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := link(own, deep); err != nil {
		t.Skipf("no links here: %v", err)
	}
	config := hostpath.Mount{Root: "/docker/appdata/apps/arrowloop", Point: filepath.ToSlash(own), FSType: "fuse.shfs", Device: "0:46"}
	ownfiles.MountedAs(t, config, hostpath.Mount{Root: "/", Point: filepath.ToSlash(filepath.Join(share, "tower")), FSType: "fuse.shfs", Device: "0:46"})
	for _, dir := range []string{share, filepath.Join(share, "tower"), filepath.Join(share, "tower", "docker")} {
		if !ownfiles.In(dir) {
			t.Errorf("%s holds the configuration, seen through a second mount", dir)
		}
	}
	if dir := filepath.Join(share, "tower", "docker", "appdata", "other"); ownfiles.In(dir) {
		t.Errorf("%s holds nothing", dir)
	}
}

// link makes a symlink, or on Windows without the right to one, a junction.
func link(target, at string) error {
	err := os.Symlink(target, at)
	if err != nil && runtime.GOOS == "windows" {
		err = exec.Command("cmd", "/c", "mklink", "/J", at, target).Run()
	}
	return err
}

func BenchmarkCheck(b *testing.B) {
	dir := b.TempDir()
	if err := ownfiles.Keep(filepath.Join(dir, "config", "arrowloop.json")); err != nil {
		b.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(dir, "config"), 0o755); err != nil {
		b.Fatal(err)
	}
	deep := filepath.Join(dir, "a", "b", "c", "d")
	if err := os.MkdirAll(deep, 0o755); err != nil {
		b.Fatal(err)
	}
	for b.Loop() {
		if err := ownfiles.Check(filepath.Join(deep, "file.txt")); err != nil {
			b.Fatal(err)
		}
	}
}
