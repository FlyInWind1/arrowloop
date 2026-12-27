package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

// besideJunk is set in the process TestSystemLibrariesComeFromWindows starts
// in a folder that holds files under the names of system libraries.
const besideJunk = "ARROWLOOP_TEST_BESIDE_JUNK"

func TestSystemLibrariesComeFromWindows(t *testing.T) {
	if os.Getenv(besideJunk) != "" {
		if _, err := meteredish(); err != nil {
			t.Error(err)
		}
		if _, err := onBattery(); err != nil {
			t.Error(err)
		}
		loadedFromWindows(t, "uxtheme.dll")
		loadedFromWindows(t, "wininet.dll")
		return
	}
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	exe := filepath.Join(dir, "arrowloop.exe")
	if err := os.Link(self, exe); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"uxtheme.dll", "wininet.dll"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("junk"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	cmd := exec.Command(exe, "-test.run=^TestSystemLibrariesComeFromWindows$")
	cmd.Env = append(os.Environ(), besideJunk+"=1")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Errorf("%v\n%s", err, out)
	}
}

func loadedFromWindows(t *testing.T, name string) {
	t.Helper()
	var h windows.Handle
	if err := windows.GetModuleHandleEx(windows.GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, windows.StringToUTF16Ptr(name), &h); err != nil {
		t.Errorf("%s is not loaded: %v", name, err)
		return
	}
	buf := make([]uint16, windows.MAX_PATH)
	if _, err := windows.GetModuleFileName(h, &buf[0], uint32(len(buf))); err != nil {
		t.Fatal(err)
	}
	system, err := windows.GetSystemDirectory()
	if err != nil {
		t.Fatal(err)
	}
	if got := windows.UTF16ToString(buf); !strings.EqualFold(filepath.Dir(got), system) {
		t.Errorf("%s comes from %s, want %s", name, got, system)
	}
}
