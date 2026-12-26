package daemon

import (
	"math"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

func TestTheShareCountsTheBytesOfFilesInTransfer(t *testing.T) {
	half := engine.Moving{Path: "film.mp4", Bytes: 50, Size: 100}
	for _, c := range []struct {
		name        string
		done, total int
		moving      []engine.Moving
		want        float64
	}{
		{"one large file halfway across", 0, 1, []engine.Moving{half}, 0.5},
		{"files done beside one in transfer", 2, 4, []engine.Moving{half}, 0.625},
		{"several files in transfer", 0, 4, []engine.Moving{half, {Path: "b.mp4", Bytes: 25, Size: 100}}, 0.1875},
		{"nothing in transfer", 1, 4, nil, 0.25},
		{"a file of unknown size", 1, 4, []engine.Moving{{Path: "notes.gdoc", Bytes: 900, Size: -1}}, 0.25},
		{"a file across that still has to be checked", 0, 1, []engine.Moving{{Path: "film.mp4", Bytes: 100, Size: 100}}, 0.99},
		{"a file that grew while it was read", 0, 1, []engine.Moving{{Path: "log.txt", Bytes: 300, Size: 100}}, 0.99},
		{"the copy a conflict sets aside", 0, 1, []engine.Moving{{Path: "plan.conflict-left-20270301-120000.txt", Bytes: 50, Size: 100}}, 0},
		{"a file sent once its step is counted", 1, 1, []engine.Moving{half}, 1},
		{"a job still reading its sides", 0, 0, nil, 0},
	} {
		if got := shareDone(c.done, c.total, c.moving); math.Abs(got-c.want) > 1e-9 {
			t.Errorf("%s: %v, want %v", c.name, got, c.want)
		}
	}
}

// shares publishes one event after the other and returns the share a screen
// hears with each.
func shares(t *testing.T, events ...Event) []float64 {
	t.Helper()
	r := &Runner{cfg: &job.Config{}}
	heard, stop := r.Subscribe()
	defer stop()
	r.publish(Event{Job: "Fotos", Phase: "started"})
	<-heard
	var out []float64
	for _, ev := range events {
		ev.Job = "Fotos"
		r.publish(ev)
		got := (<-heard).Share
		if working := r.Working()[0].Share; working != got {
			t.Errorf("the stream says %v and the list of work %v", got, working)
		}
		out = append(out, got)
	}
	return out
}

func same(a, b []float64) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if math.Abs(a[i]-b[i]) > 1e-9 {
			return false
		}
	}
	return true
}

func TestTheShareNeverFallsWithinARun(t *testing.T) {
	got := shares(t,
		Event{Phase: "progress", Total: 2},
		Event{Phase: "moving", Share: 0.4},
		Event{Phase: "moving", Share: 0.1},
		Event{Phase: "moving"},
		Event{Phase: "progress", Kind: "copy", Done: 1, Total: 2},
		Event{Phase: "moving", Share: 0.5},
		Event{Phase: "progress", Kind: "conflict", Done: 1, Total: 2},
		Event{Phase: "progress", Kind: "copy", Done: 2, Total: 2},
	)
	if want := []float64{0, 0.4, 0.4, 0.4, 0.5, 0.5, 0.5, 1}; !same(got, want) {
		t.Errorf("the share went %v, want %v", got, want)
	}
}

// The check after a run may carry a second plan.
func TestAnotherPlanInTheSameRunStartsItsOwnShare(t *testing.T) {
	got := shares(t,
		Event{Phase: "progress", Total: 1},
		Event{Phase: "progress", Kind: "copy", Done: 1, Total: 1},
		Event{Phase: "progress", Stage: "list", Side: "left", Done: 10, Total: 20},
		Event{Phase: "moving", Share: 1},
		Event{Phase: "progress", Total: 4},
		Event{Phase: "moving", Share: 0.1},
	)
	if want := []float64{0, 1, 0, 0, 0, 0.1}; !same(got, want) {
		t.Errorf("the share went %v, want %v", got, want)
	}
}
