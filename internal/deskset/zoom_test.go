package deskset

import (
	"math"
	"os"
	"path/filepath"
	"testing"
)

func TestAFreshInstallShowsTheInterfaceAtItsOwnSize(t *testing.T) {
	if got := Open(filepath.Join(t.TempDir(), "arrowloop.json")).Zoom(); got != 1 {
		t.Errorf("a fresh install starts at %v", got)
	}
}

func TestTheInterfaceSizeSurvivesARestart(t *testing.T) {
	dir := t.TempDir()
	config := filepath.Join(dir, "arrowloop.json")

	fresh := Open(config)
	if err := fresh.SetZoom(1.5); err != nil {
		t.Fatalf("set zoom: %v", err)
	}
	// A settings change rewrites the file and must not drop the size.
	if err := fresh.Set(Settings{Tray: true, CloseToTray: true}); err != nil {
		t.Fatalf("set: %v", err)
	}

	again := Open(config)
	if got := again.Zoom(); got != 1.5 {
		t.Errorf("the size came back as %v", got)
	}
	if !again.Get().CloseToTray {
		t.Errorf("the size cost the settings: %+v", again.Get())
	}
}

func TestAnInterfaceSizeLandsOnTheNearestStep(t *testing.T) {
	for _, c := range []struct{ asked, want float64 }{
		{0.52, 0.5},
		{0.1, 0.5},
		{1.3, 1.25},
		{7, 3},
		{0, 1},
		{-2, 1},
		{math.NaN(), 1},
		{math.Inf(1), 1},
	} {
		if got := NearestZoom(c.asked); got != c.want {
			t.Errorf("%v lands on %v, want %v", c.asked, got, c.want)
		}
	}
}

func TestASizeEditedIntoTheFileStillLandsOnAStep(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "window.json"), []byte(`{"tray": true, "zoom": 40}`), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if got := Open(filepath.Join(dir, "arrowloop.json")).Zoom(); got != 3 {
		t.Errorf("the size reads as %v", got)
	}
}

func TestTheSizeStepsLikeABrowserAndStopsAtTheEnds(t *testing.T) {
	for _, c := range []struct {
		from float64
		by   int
		want float64
	}{
		{1, 1, 1.1},
		{1, -1, 0.9},
		{0.9, -1, 0.8},
		{1.25, 1, 1.5},
		{3, 1, 3},
		{0.5, -1, 0.5},
		{1.3, 1, 1.5},
	} {
		if got := StepZoom(c.from, c.by); got != c.want {
			t.Errorf("%v by %d gives %v, want %v", c.from, c.by, got, c.want)
		}
	}
}

func TestAWatcherHearsTheInterfaceSize(t *testing.T) {
	s := Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	var seen []float64
	s.Watch(func() { seen = append(seen, s.Zoom()) })
	if err := s.SetZoom(0.8); err != nil {
		t.Fatalf("set zoom: %v", err)
	}
	if len(seen) != 1 || seen[0] != 0.8 {
		t.Errorf("the watcher heard %v", seen)
	}
}
