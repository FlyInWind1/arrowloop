package main

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/job"
)

func TestOnlyACommandFirstSkipsTheWindow(t *testing.T) {
	for _, args := range [][]string{
		{"jobs"},
		{"run", "Fotos"},
		{"run-due"},
		{"history", "-job", "Fotos"},
		{"version"},
	} {
		if !isCommand(args) {
			t.Errorf("%q opens the window", args)
		}
	}
	for _, args := range [][]string{
		nil,
		{"--tray"},
		{"-tray"},
		{"-config", "other.json"},
		{"-config", "other.json", "jobs"},
		{"-update"},
		{"Fotos"},
	} {
		if isCommand(args) {
			t.Errorf("%q is taken for a command", args)
		}
	}
}

func TestACommandReadsTheAppsOwnConfiguration(t *testing.T) {
	home := t.TempDir()
	t.Setenv("APPDATA", home)
	t.Setenv("XDG_CONFIG_HOME", home)
	t.Setenv("HOME", home)
	dir := home
	if runtime.GOOS == "darwin" {
		dir = filepath.Join(home, "Library", "Application Support")
	}
	path := filepath.Join(dir, product, "arrowloop.json")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	body := `{"jobs":[{"name":"Fotos","left":"/a","right":"/b","state":"fotos.db"}]}`
	if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}

	var out, errs bytes.Buffer
	if code := command([]string{"jobs"}, &out, &errs); code != 0 {
		t.Fatalf("exit %d: %s", code, &errs)
	}
	if !strings.Contains(out.String(), "Fotos") {
		t.Errorf("jobs printed %q, want the job from %s", &out, path)
	}
}

func TestRunDueWaitsWhileSyncIsPaused(t *testing.T) {
	_, store, right := sandbox(t)
	path := filepath.Join(filepath.Dir(right), "arrowloop.json")
	hold := holdFor(path)
	if err := hold(t.Context(), job.Job{}); err != nil {
		t.Errorf("held without a pause: %v", err)
	}
	if err := store.SetPaused(true); err != nil {
		t.Fatal(err)
	}
	if err := hold(t.Context(), job.Job{}); !errors.Is(err, errPaused) {
		t.Errorf("got %v, want the pause set after the command started", err)
	}
}
