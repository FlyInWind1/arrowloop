package shadow

import (
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"golang.org/x/sys/windows"
)

func TestOnlyTheAdministratorsMayChangeAProgramOfWindows(t *testing.T) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		t.Fatal(err)
	}
	if err := AdminsOnly(filepath.Join(system, "cmd.exe")); err != nil {
		t.Error(err)
	}
}

func TestAProgramInAUsersFolderIsNotTheAdministratorsAlone(t *testing.T) {
	program := filepath.Join(t.TempDir(), "app.exe")
	if err := os.WriteFile(program, nil, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := AdminsOnly(program); err == nil {
		t.Error("took a program in the user's folder for one only the administrators may change")
	}
}

func TestAProgramBehindALinkIsNotTheAdministratorsAlone(t *testing.T) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		t.Fatal(err)
	}
	link := filepath.Join(t.TempDir(), "apps")
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", link, system).CombinedOutput(); err != nil {
		t.Fatalf("make a junction: %v: %s", err, out)
	}
	if err := AdminsOnly(filepath.Join(link, "cmd.exe")); err == nil {
		t.Error("took a program behind a junction for one only the administrators may change")
	}
}

func TestWhoMayReplaceOrChangeAFolder(t *testing.T) {
	const locked = "(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;0x1200a9;;;BU)"
	for name, c := range map[string]struct {
		sddl            string
		replace, change bool
	}{
		"locked by the installer":          {"O:BAD:P" + locked, false, false},
		"no access list":                   {"O:BAD:NO_ACCESS_CONTROL", true, true},
		"owned by a user":                  {"O:S-1-5-21-1-2-3-1001D:P" + locked, true, true},
		"users add folders beside it":      {"O:BAD:P(A;;LC;;;AU)(A;OICIIO;SDGXGWGR;;;AU)" + locked, false, true},
		"signed-in users may rename it":    {"O:SYD:P(A;OICI;0x1301bf;;;AU)" + locked, true, true},
		"one user may write into it":       {"O:BAD:P(A;OICI;0x1201bf;;;S-1-5-21-1-2-3-1001)" + locked, false, true},
		"one user may change the rights":   {"O:BAD:P(A;;WD;;;S-1-5-21-1-2-3-1001)" + locked, true, true},
		"users may delete what is in it":   {"O:BAD:P(A;;DT;;;BU)" + locked, true, true},
		"owned by the Windows installer":   {"O:" + trustedInstaller + "D:P" + locked, false, false},
		"whoever makes a file may keep it": {"O:BAD:P(A;OICIIO;GA;;;CO)" + locked, false, false},
	} {
		sd, err := windows.SecurityDescriptorFromString(c.sddl)
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if err := openToOthers(sd, replaceRights); (err != nil) != c.replace {
			t.Errorf("%s: replacing it is %v", name, err)
		}
		if err := openToOthers(sd, changeRights); (err != nil) != c.change {
			t.Errorf("%s: changing it is %v", name, err)
		}
	}
}
