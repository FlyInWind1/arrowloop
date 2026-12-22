package history_test

import (
	"context"
	"reflect"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/history"
)

func TestLeftLastTimeNamesWhatTheJobsNewestRunLeftForLater(t *testing.T) {
	db := openTemp(t)
	ctx := context.Background()
	now := time.Date(2027, 3, 1, 12, 0, 0, 0, time.UTC)
	record := func(job string, at time.Time, entries ...history.Entry) {
		t.Helper()
		if err := db.Record(ctx, history.Run{Job: job, Started: at, Finished: at}, entries); err != nil {
			t.Fatalf("record: %v", err)
		}
	}
	record("x", now.Add(-2*time.Hour), history.Entry{Kind: "skip", Path: "old.txt"})
	record("x", now.Add(-time.Hour),
		history.Entry{Kind: "skip", Path: "a.txt"},
		history.Entry{Kind: "copy", Path: "copied.txt"},
		history.Entry{Kind: "skip", Path: "b.txt"},
	)
	record("y", now, history.Entry{Kind: "skip", Path: "other.txt"})

	got, err := db.LeftLastTime(ctx, "x")
	if err != nil {
		t.Fatalf("left last time: %v", err)
	}
	if want := map[string]bool{"a.txt": true, "b.txt": true}; !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v, want %v", got, want)
	}
}

func TestLeftLastTimeIsEmptyForAJobThatNeverRan(t *testing.T) {
	got, err := openTemp(t).LeftLastTime(context.Background(), "x")
	if err != nil || len(got) != 0 {
		t.Fatalf("got %v, %v, want nothing", got, err)
	}
}

func TestLeftSinceNamesOnlyWhatEveryRunFromThenOnLeftForLater(t *testing.T) {
	db := openTemp(t)
	ctx := context.Background()
	now := time.Date(2027, 3, 1, 12, 0, 0, 0, time.UTC)
	record := func(ago time.Duration, paths ...string) {
		t.Helper()
		var entries []history.Entry
		for _, p := range paths {
			entries = append(entries, history.Entry{Kind: "skip", Path: p})
		}
		at := now.Add(-ago)
		if err := db.Record(ctx, history.Run{Job: "x", Started: at, Finished: at}, entries); err != nil {
			t.Fatalf("record: %v", err)
		}
	}
	record(3*time.Hour, "always.log", "early.txt")
	record(2*time.Hour, "always.log", "gap.txt")
	record(30*time.Minute, "always.log", "late.txt")
	record(10*time.Minute, "always.log", "late.txt", "gap.txt")

	for ago, want := range map[time.Duration]map[string]bool{
		time.Hour:        {"always.log": true},
		20 * time.Minute: {"always.log": true, "late.txt": true},
		5 * time.Hour:    {},
	} {
		got, err := db.LeftSince(ctx, "x", now.Add(-ago))
		if err != nil {
			t.Fatalf("left since %s ago: %v", ago, err)
		}
		if !reflect.DeepEqual(got, want) {
			t.Errorf("left since %s ago: got %v, want %v", ago, got, want)
		}
	}
}
