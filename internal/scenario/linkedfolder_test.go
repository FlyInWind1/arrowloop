package scenario

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
)

// linkFolder makes a link to a folder, on Windows a junction, which anyone may
// create there.
func linkFolder(t *testing.T, at, target string) {
	t.Helper()
	if runtime.GOOS != "windows" {
		if err := os.Symlink(target, at); err != nil {
			t.Fatal(err)
		}
		return
	}
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", at, target).CombinedOutput(); err != nil {
		t.Fatalf("make a junction: %v: %s", err, out)
	}
}

func TestAFolderReplacedByALinkIsLeftAloneOnBothSides(t *testing.T) {
	j := newJob(t, quick())
	write(t, j.left, "docs/a.txt", "first")
	write(t, j.left, "beside.txt", "beside")
	j.sync(t)
	outside := t.TempDir()
	if err := os.RemoveAll(filepath.Join(j.left, "docs")); err != nil {
		t.Fatal(err)
	}
	linkFolder(t, filepath.Join(j.left, "docs"), outside)
	write(t, j.right, "docs/a.txt", "changed on the right")
	write(t, j.right, "docs/new.txt", "new on the right")

	p, _ := j.sync(t)
	if len(p.Actions) != 0 {
		t.Errorf("the run planned %+v", p.Actions)
	}
	if held, err := os.ReadDir(outside); err != nil || len(held) != 0 {
		t.Errorf("the folder the link leads to holds %v (%v)", held, err)
	}
	for _, name := range []string{"docs/a.txt", "docs/new.txt"} {
		if _, err := os.Stat(filepath.Join(j.right, name)); err != nil {
			t.Errorf("%s is gone from the right side: %v", name, err)
		}
	}

	if err := os.Remove(filepath.Join(j.left, "docs")); err != nil {
		t.Fatal(err)
	}
	write(t, j.left, "docs/a.txt", "first")
	j.sync(t)
	if body, err := os.ReadFile(filepath.Join(j.left, "docs", "new.txt")); err != nil || string(body) != "new on the right" {
		t.Errorf("with the folder back, docs/new.txt holds %q on the left (%v)", body, err)
	}
}
