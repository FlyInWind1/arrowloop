package cli

import (
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/sys/windows"
)

func accessList(t *testing.T, path string) string {
	t.Helper()
	sd, err := windows.GetNamedSecurityInfo(path, windows.SE_FILE_OBJECT, windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	return sd.String()
}

func TestAFolderMadeForTheConfigurationIsClosedToOtherAccounts(t *testing.T) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	config := filepath.Join(t.TempDir(), "above", "arrowloop", "arrowloop.json")
	if err := writeStarterConfig(config); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{filepath.Dir(config), config} {
		got := accessList(t, path)
		if strings.Count(got, "(") != 3 {
			t.Errorf("%s allows %s, want the system, the administrators and %s", path, got, user.User.Sid)
		}
		for _, who := range []string{";SY)", ";BA)", ";" + user.User.Sid.String() + ")"} {
			// Windows writes some accounts, such as the first administrator,
			// by a short name.
			if !strings.Contains(got, who) && !strings.HasPrefix(who, ";S-1-5-21-") {
				t.Errorf("%s allows %s, want %s in it", path, got, who)
			}
		}
	}
}

func TestAFolderThatIsThereKeepsItsRights(t *testing.T) {
	dir := t.TempDir()
	before := accessList(t, dir)
	if err := writeStarterConfig(filepath.Join(dir, "arrowloop.json")); err != nil {
		t.Fatal(err)
	}
	if after := accessList(t, dir); after != before {
		t.Errorf("the folder's rights went from %s to %s", before, after)
	}
}
