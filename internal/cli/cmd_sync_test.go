package cli

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// syncOnce runs `arrowloop sync` over two folders and returns what it printed.
func syncOnce(t *testing.T, o Options, left, right, state string) string {
	t.Helper()
	var out bytes.Buffer
	o.Stdout, o.Stderr = &out, &out
	Main([]string{"sync", "-left", left, "-right", right, "-state", state, "-quiet-period", "0"}, o)
	return out.String()
}

func put(t *testing.T, path, text string, modified time.Time) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(text), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Chtimes(path, modified, modified); err != nil {
		t.Fatal(err)
	}
}

func text(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestASyncLeavesTheConfigurationAsItIs(t *testing.T) {
	left, right := t.TempDir(), t.TempDir()
	state := filepath.Join(t.TempDir(), "pair.db")
	config := filepath.Join(left, "appdata", "arrowloop.json")
	other := filepath.Join(right, "appdata", "arrowloop.json")
	o := Options{Config: config}

	hourAgo := time.Now().Add(-time.Hour)
	put(t, config, `{"jobs": []}`, hourAgo)
	put(t, filepath.Join(left, "notes.txt"), "old", hourAgo)
	syncOnce(t, o, left, right, state)

	put(t, other, `{"jobs": [], "bwLimit": "1M"}`, time.Now())
	put(t, filepath.Join(right, "notes.txt"), "newer", time.Now())
	out := syncOnce(t, o, left, right, state)

	if got := text(t, config); got != `{"jobs": []}` {
		t.Errorf("the configuration now reads %s\n%s", got, out)
	}
	if got := text(t, filepath.Join(left, "notes.txt")); got != "newer" {
		t.Errorf("notes.txt reads %q, want the newer version\n%s", got, out)
	}
}

func TestASyncInAFolderWithoutAConfigurationWritesThere(t *testing.T) {
	left, right := t.TempDir(), t.TempDir()
	put(t, filepath.Join(right, "notes.txt"), "here", time.Now().Add(-time.Hour))
	out := syncOnce(t, Options{Config: filepath.Join(left, "arrowloop.json")}, left, right, filepath.Join(t.TempDir(), "pair.db"))
	if got := text(t, filepath.Join(left, "notes.txt")); got != "here" {
		t.Errorf("notes.txt reads %q\n%s", got, out)
	}
}

func TestThePlanShowsControlCharactersInANameAsText(t *testing.T) {
	var out bytes.Buffer
	report(&out, &plan.Plan{
		Actions: []plan.Action{{Kind: plan.Delete, Path: "a\x1b[2K\rb\nc\x9b.txt"}},
		Skipped: []plan.Skip{{Path: "Größe 📷\u202etxt"}},
	})
	if got := strings.Count(out.String(), "\n"); got != 2 {
		t.Errorf("two files take %d lines:\n%q", got, out.String())
	}
	for _, want := range []string{`a\x1b[2K\rb\nc\x9b.txt`, `Größe 📷\u202etxt`} {
		if !strings.Contains(out.String(), want) {
			t.Errorf("the plan lacks %s:\n%q", want, out.String())
		}
	}
}
