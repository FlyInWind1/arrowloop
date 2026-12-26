package history

import (
	"context"
	"encoding/json"
	"path/filepath"
	"testing"
	"time"
)

func TestARunGoingCountsTheConflictsNobodyDecided(t *testing.T) {
	ctx := context.Background()
	db := openAt(t, filepath.Join(t.TempDir(), "history.db"))
	defer db.Close()

	live := db.Begin(Run{Job: "photos", Started: time.Now()})
	for _, note := range []string{"keep both", "keep left", "keep right"} {
		live.Add(Entry{Kind: "conflict", Path: "a.txt", Note: note})
	}
	going, err := db.Following(ctx, "", ShowAll, time.Time{}, time.Time{}, 10)
	if err != nil || len(going) != 1 {
		t.Fatalf("following: %v, %v", going, err)
	}
	if going[0].Conflicts != 3 || going[0].Undecided != 1 {
		t.Errorf("%d conflicts with %d undecided, want 3 with 1", going[0].Conflicts, going[0].Undecided)
	}
}

func TestEveryListingSaysHowManyConflictsStayedUndecided(t *testing.T) {
	ctx := context.Background()
	db := openAt(t, filepath.Join(t.TempDir(), "history.db"))
	defer db.Close()

	at := time.Date(2027, 3, 1, 12, 0, 0, 0, time.UTC)
	if err := db.Record(ctx, Run{Job: "photos", Started: at, Finished: at, Conflicts: 3, Undecided: 2}, nil); err != nil {
		t.Fatalf("record: %v", err)
	}
	recent, err := db.Recent(ctx, "photos", ShowAll, 10)
	if err != nil || len(recent) != 1 {
		t.Fatalf("recent: %v, %v", recent, err)
	}
	after, err := db.After(ctx, 0, 10)
	if err != nil || len(after) != 1 {
		t.Fatalf("after: %v, %v", after, err)
	}
	latest, err := db.Latest(ctx, at)
	if err != nil || len(latest) != 1 {
		t.Fatalf("latest: %v, %v", latest, err)
	}
	for listing, r := range map[string]Run{"Recent": recent[0], "After": after[0], "Latest": latest[0].Run} {
		if r.Undecided != 2 {
			t.Errorf("%s says %d undecided, want 2", listing, r.Undecided)
		}
	}

	raw, err := json.Marshal(recent[0])
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	var sent struct{ Undecided int }
	if err := json.Unmarshal(raw, &sent); err != nil || sent.Undecided != 2 {
		t.Errorf("the interface is told %s", raw)
	}
}

func TestAnOlderLogLearnsWhichConflictsStayedUndecided(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "history.db")
	db := openAt(t, path)
	at := time.Date(2027, 3, 1, 12, 0, 0, 0, time.UTC)
	for i, was := range []struct {
		conflicts int
		notes     []string
	}{
		{2, []string{"keep left", "keep right"}},
		{2, []string{"keep left", "keep both"}},
		// Keeping both from the Conflicts page is a decision, so that run met no conflict.
		{0, []string{"keep both"}},
	} {
		var entries []Entry
		for _, note := range was.notes {
			entries = append(entries, Entry{Kind: "conflict", Path: "a.txt", Note: note})
		}
		start := at.Add(time.Duration(i) * time.Hour)
		if err := db.Record(ctx, Run{Job: "photos", Started: start, Finished: start, Conflicts: was.conflicts}, entries); err != nil {
			t.Fatalf("record: %v", err)
		}
	}
	if _, err := db.sql.ExecContext(ctx, `ALTER TABLE runs DROP COLUMN undecided`); err != nil {
		t.Fatalf("take the column away again: %v", err)
	}
	db.Close()

	db = openAt(t, path)
	defer db.Close()
	runs, err := db.Recent(ctx, "photos", ShowAll, 10)
	if err != nil || len(runs) != 3 {
		t.Fatalf("recent: %v, %v", runs, err)
	}
	for i, want := range []int{0, 1, 0} {
		if runs[i].Undecided != want {
			t.Errorf("the run at %s has %d undecided, want %d", runs[i].Started, runs[i].Undecided, want)
		}
	}
}

func TestARunLeftBehindKeepsItsUndecidedConflicts(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "history.db")
	first := openAt(t, path)
	start := time.Now().Add(-10 * time.Minute)
	live := first.Begin(Run{Job: "photos", Started: start})
	live.Add(Entry{Kind: "conflict", Path: "a.txt", Note: "keep both"})
	live.Add(Entry{Kind: "conflict", Path: "b.txt", Note: "keep left"})
	if err := first.checkpoint(ctx, start.Add(time.Minute)); err != nil {
		t.Fatal(err)
	}
	kill(first)

	again := openAt(t, path)
	defer again.Close()
	runs, err := again.Recent(ctx, "photos", ShowAll, 10)
	if err != nil || len(runs) != 1 {
		t.Fatalf("recent: %v, %v", runs, err)
	}
	if runs[0].Undecided != 1 {
		t.Errorf("the run left behind has %d undecided, want 1", runs[0].Undecided)
	}
}
