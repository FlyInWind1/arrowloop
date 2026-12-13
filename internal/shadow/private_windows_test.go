package shadow

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

// Only an administrator may give a directory to the administrators, and the
// helper that calls PrivateDir is one.
func needsAdmin(t *testing.T) {
	t.Helper()
	if !windows.GetCurrentProcessToken().IsElevated() {
		t.Skip("a private directory needs administrator rights")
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
