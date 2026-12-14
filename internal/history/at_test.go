package history_test

import (
	"context"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/history"
)

func TestALineCarriesTheTimeItWasWritten(t *testing.T) {
	db := openTemp(t)
	ctx := context.Background()
	start := time.Now()
	live := db.Begin(history.Run{Job: "photos", Started: start})
	before := time.Now()
	live.Add(history.Entry{Kind: "copy", Side: "right", Path: "a.jpg"})
	after := time.Now()

	going, err := db.Entries(ctx, -1)
	if err != nil {
		t.Fatalf("entries: %v", err)
	}
	if len(going) != 1 || going[0].At.Before(before.Truncate(0)) || going[0].At.After(after) {
		t.Fatalf("the running line reads %+v, want a time between %v and %v", going, before, after)
	}

	if err := live.Record(ctx, history.Run{Job: "photos", Started: start, Finished: after}); err != nil {
		t.Fatalf("record: %v", err)
	}
	runs, err := db.Recent(ctx, "photos", history.ShowAll, 1)
	if err != nil || len(runs) != 1 {
		t.Fatalf("recent: %v, %+v", err, runs)
	}
	stored, err := db.Entries(ctx, runs[0].ID)
	if err != nil {
		t.Fatalf("entries: %v", err)
	}
	if len(stored) != 1 || !stored[0].At.Equal(going[0].At) {
		t.Errorf("the stored line reads %+v, want the time it had while the run went, %v", stored, going[0].At)
	}
}

func TestALineKeepsATimeItWasGiven(t *testing.T) {
	db := openTemp(t)
	ctx := context.Background()
	at := time.Date(2027, 3, 1, 12, 0, 5, 0, time.UTC)
	live := db.Begin(history.Run{Job: "photos", Started: at.Add(-5 * time.Second)})
	live.Add(history.Entry{Kind: "copy", Path: "a.jpg", At: at})

	got, err := db.Entries(ctx, -1)
	if err != nil {
		t.Fatalf("entries: %v", err)
	}
	if len(got) != 1 || !got[0].At.Equal(at) {
		t.Errorf("the line reads %+v, want it at %v", got, at)
	}
}

func TestALineRecordedWithoutATimeHasNone(t *testing.T) {
	db := openTemp(t)
	ctx := context.Background()
	start := time.Date(2027, 3, 1, 12, 0, 0, 0, time.UTC)
	if err := db.Record(ctx, history.Run{Job: "photos", Started: start, Finished: start}, []history.Entry{{Kind: "copy", Path: "a.jpg"}}); err != nil {
		t.Fatalf("record: %v", err)
	}
	runs, err := db.Recent(ctx, "photos", history.ShowAll, 1)
	if err != nil || len(runs) != 1 {
		t.Fatalf("recent: %v, %+v", err, runs)
	}
	got, err := db.Entries(ctx, runs[0].ID)
	if err != nil {
		t.Fatalf("entries: %v", err)
	}
	if len(got) != 1 || !got[0].At.IsZero() {
		t.Errorf("the line reads %+v, want no time", got)
	}
}
