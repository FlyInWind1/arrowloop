package job_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/job"
)

func TestAllowedHostsAreReadAsABrowserSendsThem(t *testing.T) {
	cfg := write(t, `{"jobs":[],"allowedHosts":["Files.Example.com.","files.example.com:443","sync.example.com"]}`)
	if want := []string{"files.example.com", "sync.example.com"}; !slices.Equal(cfg.AllowedHosts, want) {
		t.Errorf("allowed = %v, want %v", cfg.AllowedHosts, want)
	}
}

func TestAnAllowedHostThatIsNoNameIsRefused(t *testing.T) {
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	if err := os.WriteFile(path, []byte(`{"jobs":[],"allowedHosts":["*.example.com"]}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := job.Load(path); err == nil {
		t.Error("a pattern was taken for a host name")
	}
}

func TestAllowingAHostKeepsTheRestOfTheFile(t *testing.T) {
	cfg := write(t, `{"jobs":[],"bwlimit":"1M"}`)
	for _, host := range []string{"files.example.com", "files.example.com", "sync.example.com"} {
		next, err := cfg.AllowHost(host)
		if err != nil {
			t.Fatal(err)
		}
		// Each edit starts from the file, so the older configuration will do.
		if !slices.Contains(next.AllowedHosts, host) {
			t.Fatalf("allowed = %v after allowing %s", next.AllowedHosts, host)
		}
	}
	next, err := cfg.DropHost("files.example.com")
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(next.AllowedHosts, []string{"sync.example.com"}) || next.BwLimit != "1M" {
		t.Errorf("the file keeps %v and the limit %q", next.AllowedHosts, next.BwLimit)
	}
	if next, err = next.DropHost("sync.example.com"); err != nil {
		t.Fatal(err)
	}
	var doc map[string]any
	if err := json.Unmarshal(next.Raw(), &doc); err != nil {
		t.Fatal(err)
	}
	if _, left := doc["allowedHosts"]; left {
		t.Errorf("an empty list stays in the file: %s", next.Raw())
	}
}
