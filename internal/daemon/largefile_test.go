package daemon_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
)

func TestASingleLargeFileMovesTheShareWhileItIsSent(t *testing.T) {
	ctx := context.Background()
	if err := engine.StartAccounting(ctx, ""); err != nil {
		t.Fatalf("start accounting: %v", err)
	}
	cfg, hist, left, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"film","left":":local,no_clone=true:%s","right":":local,no_clone=true:%s","state":"%s","quietPeriod":"0s"}]}`,
			filepath.ToSlash(left), filepath.ToSlash(right), jsonPath(filepath.Join(dir, "film.db")))
	})
	if err := os.WriteFile(filepath.Join(left, "film.mp4"), make([]byte, 1536<<10), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if err := engine.ApplyBwLimit(ctx, "512k"); err != nil {
		t.Fatalf("limit: %v", err)
	}
	t.Cleanup(func() { _ = engine.ApplyBwLimit(ctx, "off") })

	r := daemon.New(cfg, hist, nil)
	events, stop := r.Subscribe()
	defer stop()
	ran := make(chan error, 1)
	go func() {
		_, err := r.Run(ctx, "film")
		ran <- err
	}()

	var last float64
	between := map[float64]bool{}
	for ev := range events {
		if ev.Phase == "finished" {
			break
		}
		if ev.Share < last || ev.Share > 1 {
			t.Errorf("the share went from %v to %v", last, ev.Share)
		}
		last = ev.Share
		if ev.Share > 0 && ev.Share < 1 {
			between[ev.Share] = true
		}
	}
	if err := <-ran; err != nil {
		t.Fatalf("run: %v", err)
	}
	if len(between) < 2 {
		t.Errorf("the share stood at %v while the file was sent, want it to climb", between)
	}
	if last != 1 {
		t.Errorf("the run ended at %v, want 1", last)
	}
}
