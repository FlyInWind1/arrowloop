package shadow

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

// Only an administrator may give a directory or a pipe to the
// administrators, and the helper is one.
func needsAdmin(t *testing.T) {
	t.Helper()
	if !windows.GetCurrentProcessToken().IsElevated() {
		t.Skip("this needs the administrator rights the helper has")
	}
}

func dacl(t *testing.T, dir string) string {
	t.Helper()
	sd, err := windows.GetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	// Windows marks a DACL it set through SetSecurityInfo as inherited
	// automatically, which changes nothing about who may do what.
	return strings.Replace(sd.String(), "D:PAI", "D:P", 1)
}

func setOwner(t *testing.T, dir string, owner *windows.SID) {
	t.Helper()
	if err := windows.SetNamedSecurityInfo(dir, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION, owner, nil, nil, nil); err != nil {
		t.Fatal(err)
	}
}

const closed = "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FR;;;OW)"

func TestAPrivateDirectoryIsClosedToEveryoneButTheAdministrators(t *testing.T) {
	needsAdmin(t)
	dir := filepath.Join(t.TempDir(), "private")
	if err := PrivateDir(dir); err != nil {
		t.Fatal(err)
	}
	if got := dacl(t, dir); got != closed {
		t.Errorf("the directory allows %s, want %s", got, closed)
	}
}

func TestAPrivateDirectoryLeftOpenIsClosedAgain(t *testing.T) {
	needsAdmin(t)
	dir := filepath.Join(t.TempDir(), "private")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	admins, err := windows.CreateWellKnownSid(windows.WinBuiltinAdministratorsSid)
	if err != nil {
		t.Fatal(err)
	}
	setOwner(t, dir, admins)
	if err := PrivateDir(dir); err != nil {
		t.Fatal(err)
	}
	if got := dacl(t, dir); got != closed {
		t.Errorf("the directory allows %s, want %s", got, closed)
	}
}

func TestAJunctionIsNeverTakenForAPrivateDirectory(t *testing.T) {
	needsAdmin(t)
	target := t.TempDir()
	before := dacl(t, target)
	dir := filepath.Join(t.TempDir(), "private")
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", dir, target).CombinedOutput(); err != nil {
		t.Fatalf("make a junction: %v: %s", err, out)
	}
	if err := PrivateDir(dir); err == nil {
		t.Error("took a junction for the private directory")
	}
	if after := dacl(t, target); after != before {
		t.Errorf("the junction's target went from %s to %s", before, after)
	}
}

func TestADirectoryAUserOwnsIsNeverTakenForAPrivateDirectory(t *testing.T) {
	needsAdmin(t)
	dir := filepath.Join(t.TempDir(), "private")
	if err := os.Mkdir(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	setOwner(t, dir, user.User.Sid)
	if err := PrivateDir(dir); err == nil || !strings.Contains(err.Error(), "owner") {
		t.Errorf("got %v, want the directory refused for its owner", err)
	}
}

func TestTheAdministratorsOwnWhatWindowsMadeForEveryone(t *testing.T) {
	dir, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		t.Fatal(err)
	}
	if err := AdminsOwn(dir); err != nil {
		t.Error(err)
	}
}

func TestTheAdministratorsOwnNoJunctionAndNoMissingFolder(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "data")
	if err := AdminsOwn(dir); err == nil {
		t.Error("took a missing folder for one of the administrators'")
	}
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", dir, os.Getenv("ProgramData")).CombinedOutput(); err != nil {
		t.Fatalf("make a junction: %v: %s", err, out)
	}
	if err := AdminsOwn(dir); err == nil {
		t.Error("took a junction for a folder of the administrators")
	}
}

// Every user may add folders where the helper keeps its own, and one planted
// there must not keep it from working.
func TestAPlantedFolderSendsTheHelperToTheNextPlace(t *testing.T) {
	needsAdmin(t)
	first, second := t.TempDir(), t.TempDir()
	planted := filepath.Join(first, "helper")
	if err := os.Mkdir(planted, 0o755); err != nil {
		t.Fatal(err)
	}
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	setOwner(t, planted, user.User.Sid)
	dir, err := PrivateDirIn("helper", first, second)
	if err != nil {
		t.Fatal(err)
	}
	if want := filepath.Join(second, "helper"); dir != want {
		t.Errorf("the helper keeps its files in %s, want %s", dir, want)
	}
	if got := dacl(t, dir); got != closed {
		t.Errorf("the directory allows %s, want %s", got, closed)
	}
}

func TestTheHelperKeepsToTheFirstPlaceThatIsSafe(t *testing.T) {
	needsAdmin(t)
	first, second := t.TempDir(), t.TempDir()
	for range 2 {
		dir, err := PrivateDirIn("helper", first, second)
		if want := filepath.Join(first, "helper"); err != nil || dir != want {
			t.Errorf("got %s, %v, want %s", dir, err, want)
		}
	}
}
