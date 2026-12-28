package web_test

import (
	"bytes"
	"encoding/json"
	"net/http"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/remotes"
)

type restoreAnswer struct {
	importPlan
	Replaced, Kept []struct {
		Name     string
		Type     string
		Settings map[string]string
	}
	Plain bool
}

func checkedRestore(t *testing.T, h keyHarness, file, password string) (restoreAnswer, string) {
	t.Helper()
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/import/check", asJSON(t, map[string]string{"file": file, "password": password}))
	if status != http.StatusOK {
		t.Fatalf("the check = %d %s", status, body)
	}
	var p restoreAnswer
	if err := json.Unmarshal([]byte(body), &p); err != nil {
		t.Fatal(err)
	}
	return p, body
}

func TestCheckingABackupListsItsJobsAndSavesNothing(t *testing.T) {
	h, _ := boxServer(t, false)
	withRcloneConfig(t)
	before, err := os.ReadFile(h.configPath)
	if err != nil {
		t.Fatal(err)
	}
	p, _ := checkedRestore(t, h, `{"jobs":[
		{"name":"Notes","left":"/data/notes","right":"nas:/notes","state":"notes.db"},
		{"name":"Camera","left":"/data/dcim","right":"nas:/dcim","state":"camera.db","direction":"leftToRight","mode":"mirror"}]}`, "")
	if len(p.Jobs) != 2 || p.Source != "ArrowLoop" {
		t.Fatalf("the plan reads %+v", p)
	}
	for i, want := range []map[string]any{
		{"name": "Camera", "left": "/data/dcim", "right": "nas:/dcim", "direction": "leftToRight", "mode": "mirror"},
		{"name": "Notes", "left": "/data/notes", "right": "nas:/notes", "direction": "both", "mode": ""},
	} {
		for key, value := range want {
			if p.Jobs[i][key] != value {
				t.Errorf("job %d has the %s %v, want %v", i, key, p.Jobs[i][key], value)
			}
		}
	}
	if after, _ := os.ReadFile(h.configPath); !bytes.Equal(before, after) {
		t.Error("the check changed the configuration")
	}
}

func TestCheckingABackupTellsWhatHappensToEachTarget(t *testing.T) {
	h, _ := boxServer(t, false)
	withRcloneConfig(t)
	for name, host := range map[string]string{"nas": "nas.lan", "box": "box.lan", "same": "same.lan"} {
		if err := remotes.Save(name, "sftp", map[string]string{"host": host}); err != nil {
			t.Fatal(err)
		}
	}
	same, err := json.Marshal(remotes.Sections()["same"])
	if err != nil {
		t.Fatal(err)
	}
	p, _ := checkedRestore(t, h, `{"jobs":[],"targets":{"plain":{
		"nas":{"type":"sftp","host":"other.lan"},
		"same":`+string(same)+`,
		"new":{"type":"crypt","remote":"nas:/safe","label":"Safe"}}}}`, "")
	if len(p.Targets) != 1 || p.Targets[0].Name != "Safe" || p.Targets[0].Settings["remote"] != "nas:/safe" {
		t.Errorf("the new targets are %+v", p.Targets)
	}
	if len(p.Replaced) != 1 || p.Replaced[0].Name != "nas" || p.Replaced[0].Settings["host"] != "other.lan" {
		t.Errorf("the replaced targets are %+v", p.Replaced)
	}
	if len(p.Kept) != 2 || p.Kept[0].Name != "box" || p.Kept[1].Name != "same" {
		t.Errorf("the kept targets are %+v", p.Kept)
	}
	if got := remotes.Sections()["nas"]["host"]; got != "nas.lan" {
		t.Errorf("the check moved nas to %s", got)
	}
}

func TestCheckingABackupShowsServersButNoPassword(t *testing.T) {
	h, _ := boxServer(t, false)
	withRcloneConfig(t)
	p, body := checkedRestore(t, h, `{"jobs":[
		{"name":"String","left":"/data/a","right":":sftp,host=files.lan,pass=hidden1:/a","state":"string.db"},
		{"name":"Address","left":"/data/b","right":":webdav,url='https://anna:hidden2@dav.lan/x':/b","state":"address.db"},
		{"name":"Target","left":"/data/c","right":"cloud,pass=hidden3:/c","state":"target.db"}],
		"targets":{"plain":{"cloud":{"type":"webdav","label":"My cloud","url":"https://anna:hidden4@cloud.lan/dav","pass":"hidden5"}}}}`, "")
	if strings.Contains(body, "hidden") {
		t.Errorf("a password is in %s", body)
	}
	var rights []string
	for _, j := range p.Jobs {
		rights = append(rights, j["right"].(string))
	}
	want := []string{":webdav:/b (https://anna:***@dav.lan/x)", ":sftp:/a (files.lan)", "My cloud:/c"}
	if !slices.Equal(rights, want) {
		t.Errorf("the sides read %q, want %q", rights, want)
	}
	if len(p.Targets) != 1 || !strings.Contains(p.Targets[0].Settings["url"], "@cloud.lan/dav") {
		t.Errorf("the targets are %+v", p.Targets)
	}
}

func TestCheckingALockedBackupTakesItsPassword(t *testing.T) {
	h, box := boxServer(t, false)
	savedNAS(t)
	if err := box.ChangeAppPassword("", "open sesame"); err != nil {
		t.Fatal(err)
	}
	box.Wait()
	doc, err := h.runner.BackupFile()
	if err != nil {
		t.Fatal(err)
	}
	for password, code := range map[string]string{"": "backup-locked", "wrong": "backup-password"} {
		status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/import/check", asJSON(t, map[string]string{"file": string(doc), "password": password}))
		if status != http.StatusBadRequest || !strings.Contains(body, code) {
			t.Errorf("the check with %q = %d %s", password, status, body)
		}
	}
	p, _ := checkedRestore(t, h, string(doc), "open sesame")
	if len(p.Jobs) != 1 || p.Jobs[0]["name"] != "photos" || len(p.Kept) != 1 || p.Plain {
		t.Errorf("the plan reads %+v", p)
	}
}

func TestABackupInClearIsNamedOnlyWhereThereIsAPassword(t *testing.T) {
	h, box := boxServer(t, false)
	withRcloneConfig(t)
	if p, _ := checkedRestore(t, h, `{"jobs":[]}`, ""); p.Plain {
		t.Error("a file in clear stands out although no password is set")
	}
	if err := box.ChangeAppPassword("", "open sesame"); err != nil {
		t.Fatal(err)
	}
	box.Wait()
	if p, _ := checkedRestore(t, h, `{"jobs":[]}`, ""); !p.Plain {
		t.Error("a file in clear passes for an encrypted one")
	}
}

func TestCheckingABackupThatCannotBeRestoredSaysWhy(t *testing.T) {
	h, _ := boxServer(t, false)
	withRcloneConfig(t)
	doc := `{"jobs":[{"name":"Half","left":"/data/a"}]}`
	status, body := sendKey(t, sameSite(), h.srv, http.MethodPost, "/api/import/check", asJSON(t, map[string]string{"file": doc}))
	if status != http.StatusBadRequest || !strings.Contains(body, "both a left and a right side") {
		t.Errorf("the check = %d %s", status, body)
	}
}
