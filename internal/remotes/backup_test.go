package remotes

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configfile"

	"github.com/junkerderprovinz/arrowloop/internal/security"
)

func useConfigFile(t *testing.T, content string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "rclone.conf")
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := config.SetConfigPath(path); err != nil {
		t.Fatal(err)
	}
	configfile.Install()
	return path
}

func TestSectionsHandOutEveryTargetAsRcloneKeepsIt(t *testing.T) {
	useConfigFile(t, "[nas]\ntype = sftp\nhost = nas.lan\npass = OBSCURED\n\n[box]\ntype = alias\nremote = /data\n")

	got := Sections()
	if len(got) != 2 || got["nas"]["pass"] != "OBSCURED" || got["nas"]["host"] != "nas.lan" || got["box"]["type"] != "alias" {
		t.Errorf("the targets came out as %v", got)
	}
}

func TestPutSectionsReplacesATargetOfTheSameNameAndKeepsTheOthers(t *testing.T) {
	path := useConfigFile(t, "[nas]\ntype = sftp\nhost = old.lan\nport = 2222\n\n[box]\ntype = alias\nremote = /data\n")

	err := PutSections(map[string]map[string]string{
		"nas": {"type": "sftp", "host": "nas.lan", "pass": "OBSCURED"},
	})
	if err != nil {
		t.Fatal(err)
	}
	got := Sections()
	if got["nas"]["host"] != "nas.lan" || got["nas"]["port"] != "" || got["nas"]["pass"] != "OBSCURED" {
		t.Errorf("the restored target reads %v", got["nas"])
	}
	if got["box"]["remote"] != "/data" {
		t.Errorf("a target the backup does not name changed: %v", got["box"])
	}
	if raw, _ := os.ReadFile(path); !strings.Contains(string(raw), "nas.lan") {
		t.Errorf("the file was not written:\n%s", raw)
	}
}

func TestTargetsLinkedOnEachStartStayOutOfABackup(t *testing.T) {
	useConfigFile(t, "[Apps]\ntype = sftp\nhost = 127.0.0.1\nport = 40001\ndescription = "+SharedFoldersMarker+"\n\n[nas]\ntype = sftp\nhost = nas.lan\n")

	if got := Sections(); len(got) != 1 || got["nas"] == nil {
		t.Errorf("the backup takes %v", got)
	}
}

func TestRestoringABackupLeavesTheTargetsLinkedOnThisStart(t *testing.T) {
	useConfigFile(t, "[Android]\ntype = sftp\nhost = 127.0.0.1\nport = 40001\npass = NOW\ndescription = "+AndroidDataMarker+"\n")

	targets, err := json.Marshal(map[string]map[string]string{
		"Android": {"type": "sftp", "host": "127.0.0.1", "port": "39999", "pass": "THEN", "description": AndroidDataMarker},
		"Root":    {"type": "sftp", "host": "127.0.0.1", "port": "39998", "description": RootMarker},
		"nas":     {"type": "sftp", "host": "nas.lan"},
	})
	if err != nil {
		t.Fatal(err)
	}
	doc, err := security.AddBackupTargets([]byte(`{"jobs":[]}`), targets, "")
	if err != nil {
		t.Fatal(err)
	}
	_, sections, err := TakeFromBackup(doc, "")
	if err != nil {
		t.Fatal(err)
	}
	if err := PutSections(sections); err != nil {
		t.Fatal(err)
	}
	got := config.LoadedData()
	if port, _ := got.GetValue("Android", "port"); port != "40001" {
		t.Errorf("the Android target this start linked points at port %s", port)
	}
	if got.HasSection("Root") || !got.HasSection("nas") {
		t.Errorf("the restore wrote %v", got.GetSectionList())
	}
}

func TestABackupWithATargetWithoutATypeIsRefusedWhenOpened(t *testing.T) {
	doc, err := security.AddBackupTargets([]byte(`{"jobs":[]}`), []byte(`{"nas":{"host":"nas.lan"}}`), "")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := TakeFromBackup(doc, ""); err == nil {
		t.Error("a backup with a target without a type opened")
	}
}

func TestPutSectionsRestoresATargetWhoseNameHasASpace(t *testing.T) {
	useConfigFile(t, "[My Drive]\ntype = alias\nremote = /data\n")
	doc, err := AddToBackup([]byte(`{"jobs":[]}`), "")
	if err != nil {
		t.Fatal(err)
	}
	useConfigFile(t, "")
	_, sections, err := TakeFromBackup(doc, "")
	if err != nil {
		t.Fatal(err)
	}

	if err := PutSections(sections); err != nil {
		t.Fatal(err)
	}
	if got := Sections()["My Drive"]["remote"]; got != "/data" {
		t.Errorf("the restored target reads %v", Sections())
	}
}

func TestABackupRestoresANameTheAppAcceptsThoughRcloneWouldNot(t *testing.T) {
	useConfigFile(t, "")
	sections := map[string]map[string]string{}
	for _, name := range []string{"Büro(alt)", "nas#1", "nas-", "-nas"} {
		sections[name] = map[string]string{"type": "alias", "remote": "/data"}
	}
	_, opened, err := TakeFromBackup(backupOf(t, sections), "")
	if err != nil {
		t.Fatal(err)
	}

	if err := PutSections(opened); err != nil {
		t.Fatal(err)
	}
	if got := Sections(); len(got) != len(sections) {
		t.Errorf("the restored targets read %v", got)
	}
}

func TestABackupWithANameRcloneCannotReadIsRefusedWhenOpened(t *testing.T) {
	doc := backupOf(t, map[string]map[string]string{"nas:/x": {"type": "sftp"}})

	if _, _, err := TakeFromBackup(doc, ""); err == nil {
		t.Error("a backup with a target with a colon in its name opened")
	}
}

// backupOf is a backup in clear that holds sections as its targets.
func backupOf(t *testing.T, sections map[string]map[string]string) []byte {
	t.Helper()
	targets, err := json.Marshal(sections)
	if err != nil {
		t.Fatal(err)
	}
	doc, err := security.AddBackupTargets([]byte(`{"jobs":[]}`), targets, "")
	if err != nil {
		t.Fatal(err)
	}
	return doc
}
