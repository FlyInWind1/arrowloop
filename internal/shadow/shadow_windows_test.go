package shadow

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

// A real shadow copy, so it needs the rights the service has. GitHub's Windows
// runners have them.
func TestAShadowCopyShowsAFileAsItWasAndIsRemovedAgain(t *testing.T) {
	if !windows.GetCurrentProcessToken().IsElevated() {
		t.Skip("taking a shadow copy needs administrator rights")
	}
	ctx := context.Background()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("before"), 0o644); err != nil {
		t.Fatal(err)
	}

	s := New(filepath.Join(t.TempDir(), "shadow-copies.json"))
	frozen, err := s.Root(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "notes.txt"), []byte("after"), 0o644); err != nil {
		t.Fatal(err)
	}
	got, err := os.ReadFile(filepath.Join(frozen, "notes.txt"))
	if err != nil {
		t.Fatalf("read through the shadow copy: %v", err)
	}
	if string(got) != "before" {
		t.Errorf("the shadow copy shows %q, want the file as it was when the copy was taken", got)
	}

	id := s.copies[filepath.VolumeName(dir)].id
	if err := s.Close(ctx); err != nil {
		t.Fatal(err)
	}
	left, err := powershell(ctx, `(Get-CimInstance Win32_ShadowCopy -Filter "ID='`+id+`'" | Measure-Object).Count`)
	if err != nil {
		t.Fatal(err)
	}
	if left != "0" {
		t.Errorf("the shadow copy %s is still there after Close", id)
	}
}

func TestWithoutAdministratorRightsNoCopyIsTried(t *testing.T) {
	if windows.GetCurrentProcessToken().IsElevated() {
		t.Skip("this process has administrator rights")
	}
	_, err := New(filepath.Join(t.TempDir(), "shadow-copies.json")).Root(context.Background(), t.TempDir())
	if !errors.Is(err, ErrNeedsAdmin) {
		t.Errorf("got %v, want ErrNeedsAdmin", err)
	}
}

func TestOnlyAShadowCopyIDReachesPowerShell(t *testing.T) {
	for _, id := range []string{
		"$(Start-Process cmd)",
		"{11111111-2222-3333-4444-555555555555}' OR ID LIKE '%",
		"{11111111-2222-3333-4444-555555555555}\"; Start-Process cmd; \"",
		"11111111-2222-3333-4444-555555555555",
		"",
	} {
		if err := dropCopy(context.Background(), id); !errors.Is(err, errNotAnID) {
			t.Errorf("removing %q got %v, want errNotAnID", id, err)
		}
	}
}

func TestPowerShellReadsAValueAsDataNotCode(t *testing.T) {
	const value = `$(exit 3); 'quoted' "double"`
	got, err := powershell(context.Background(), `$env:ARROWLOOP_VALUE`, "ARROWLOOP_VALUE="+value)
	if err != nil {
		t.Fatal(err)
	}
	if got != value {
		t.Errorf("PowerShell printed %q, want %q as it was given", got, value)
	}
}

// decoy puts another program into a folder of its own under the name of a
// system program, and that folder first on the search path.
func decoy(t *testing.T, name string) {
	t.Helper()
	system, err := windows.GetSystemDirectory()
	if err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(filepath.Join(system, "hostname.exe"))
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, name), body, 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
}

func TestPowerShellIsTheOneWindowsCameWith(t *testing.T) {
	decoy(t, "powershell.exe")
	got, err := powershell(context.Background(), `'here'`)
	if err != nil || got != "here" {
		t.Errorf("got %q, %v from the program the search path names first", got, err)
	}
}

func TestPowerShellGetsNoneOfTheUsersVariables(t *testing.T) {
	t.Setenv("ARROWLOOP_STRAY", "stray")
	t.Setenv("PSModulePath", t.TempDir())
	got, err := powershell(context.Background(), `$env:ARROWLOOP_STRAY; $env:PSModulePath`)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(got, "stray") || strings.Contains(got, os.Getenv("PSModulePath")) {
		t.Errorf("PowerShell sees %q", got)
	}
}

func TestPowerShellFindsTheCmdletsAShadowCopyNeeds(t *testing.T) {
	got, err := powershell(context.Background(), `(Get-Command Invoke-CimMethod, Get-CimInstance, Remove-CimInstance).Count`)
	if err != nil || got != "3" {
		t.Errorf("got %q, %v, want all three", got, err)
	}
}
