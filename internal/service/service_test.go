package service_test

import (
	"encoding/xml"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/service"
)

const (
	exe    = "/opt/arrow loop/arrowloop"
	config = "/home/anna/Sync & 100%/arrowloop.json"
)

func TestTheLinuxUnitPassesEachPathAsOneWord(t *testing.T) {
	d, err := service.For("linux", exe, config)
	if err != nil {
		t.Fatal(err)
	}
	want := `ExecStart="/opt/arrow loop/arrowloop" daemon -config "/home/anna/Sync & 100%%/arrowloop.json"`
	if !strings.Contains(d.Content, want+"\n") {
		t.Errorf("the unit lacks\n%s\n%s", want, d.Content)
	}
}

func TestTheMacAgentIsValidXMLWithThePathsAsTheyAre(t *testing.T) {
	d, err := service.For("darwin", exe, config)
	if err != nil {
		t.Fatal(err)
	}
	var plist struct {
		Strings []string `xml:"dict>array>string"`
	}
	if err := xml.Unmarshal([]byte(d.Content), &plist); err != nil {
		t.Fatalf("the plist is no valid XML: %v\n%s", err, d.Content)
	}
	want := []string{exe, "daemon", "-config", config}
	if strings.Join(plist.Strings, "|") != strings.Join(want, "|") {
		t.Errorf("ProgramArguments = %q, want %q", plist.Strings, want)
	}
}

func TestTheMacAgentLogsInTheUsersOwnFolder(t *testing.T) {
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	d, err := service.For("darwin", exe, config)
	if err != nil {
		t.Fatal(err)
	}
	var plist struct {
		Strings []string `xml:"dict>string"`
	}
	if err := xml.Unmarshal([]byte(d.Content), &plist); err != nil {
		t.Fatal(err)
	}
	// The label, then standard output and standard error.
	log := home + "/Library/Logs/arrowloop.log"
	if len(plist.Strings) != 3 || plist.Strings[1] != log || plist.Strings[2] != log {
		t.Errorf("the agent has %q, want both logs at %s", plist.Strings, log)
	}
}
