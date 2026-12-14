package daemon

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"golang.org/x/sys/windows"

	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/shadow"
)

// declining stands in for the desktop app's helper when the person at the
// computer says no to the prompt.
type declining struct{ asked, done int }

func (d *declining) Take(context.Context, string) (string, string, error) {
	d.asked++
	return "", "", shadow.ErrDeclined
}

func (d *declining) Drop(context.Context, string) error { return nil }

func (d *declining) Done() { d.done++ }

func TestARunTakesItsShadowCopiesThroughTheTakerItIsGiven(t *testing.T) {
	root := t.TempDir()
	left, right := filepath.Join(root, "left"), filepath.Join(root, "right")
	for _, d := range []string{left, right} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"one.txt", "two.txt"} {
		if err := os.WriteFile(filepath.Join(left, name), []byte("open in an editor"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for _, name := range []string{"one.txt", "two.txt"} {
		p, err := windows.UTF16PtrFromString(filepath.Join(left, name))
		if err != nil {
			t.Fatal(err)
		}
		h, err := windows.CreateFile(p, windows.GENERIC_READ, 0, nil, windows.OPEN_EXISTING, windows.FILE_ATTRIBUTE_NORMAL, 0)
		if err != nil {
			t.Fatalf("could not lock %s, so this test would prove nothing: %v", name, err)
		}
		defer windows.CloseHandle(h)
	}
	hist, err := history.Open(context.Background(), filepath.Join(root, "history.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer hist.Close()
	cfg := &job.Config{Jobs: []job.Job{{Name: "test", Left: left, Right: right, State: filepath.Join(root, "state.db"), QuietPeriod: "0s"}}, ParallelJobs: 1}
	r := New(cfg, hist, func(string, ...any) {})
	taker := &declining{}
	r.TakeShadowsThrough(func() shadow.Taker { return taker })

	run, err := r.Run(context.Background(), "test")
	if err != nil {
		t.Fatal(err)
	}
	if run.Skipped != 2 {
		t.Errorf("left %d files alone, want both held ones", run.Skipped)
	}
	if taker.asked != 1 || taker.done != 1 {
		t.Errorf("asked the taker %d times and told it the run was over %d times, want once each", taker.asked, taker.done)
	}
}
