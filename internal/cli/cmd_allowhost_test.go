package cli

import (
	"bytes"
	"os"
	"slices"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

func TestAllowHostAddsTheNameToTheConfiguration(t *testing.T) {
	o, _ := setup(t)
	for _, typed := range []string{"Files.Example.com", "https://files.example.com/", "sync.example.com"} {
		if code := Main([]string{"allow-host", typed}, o); code != 0 {
			t.Fatalf("allow-host %s: exit %d, %s", typed, code, o.Stderr)
		}
	}
	names, err := job.HostsIn(o.Config)
	if err != nil || !slices.Equal(names, []string{"files.example.com", "sync.example.com"}) {
		t.Errorf("allowed = %v, %v", names, err)
	}
}

func TestAllowHostWritesNothingForANameThatWorksOrIsNone(t *testing.T) {
	o, _ := setup(t)
	before, err := os.ReadFile(o.Config)
	if err != nil {
		t.Fatal(err)
	}
	for args, want := range map[string]int{"tower.local": 0, "192.168.1.5": 0, "*.example.com": 1, "": 1} {
		if code := Main([]string{"allow-host", args}, o); code != want {
			t.Errorf("allow-host %q: exit %d, want %d", args, code, want)
		}
	}
	if after, _ := os.ReadFile(o.Config); !bytes.Equal(before, after) {
		t.Errorf("the configuration changed to %s", after)
	}
}

func TestAllowHostLeavesASealedConfigurationSealed(t *testing.T) {
	o, _ := sealedInstall(t, `{"jobs":[]}`)
	if err := o.cmdAllowHost([]string{"files.example.com"}); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(o.Config)
	if err != nil {
		t.Fatal(err)
	}
	if !security.IsSealed(raw) {
		t.Error("the file on disk is in clear")
	}
	if names, err := job.HostsIn(o.Config); err != nil || !slices.Equal(names, []string{"files.example.com"}) {
		t.Errorf("allowed = %v, %v", names, err)
	}
}
