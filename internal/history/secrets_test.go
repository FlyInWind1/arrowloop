package history_test

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/history"
)

const quoted = `Get "https://files.example.org/list?folder=a&key=letmein": EOF`

func TestARunsLogHoldsNoSecretAnErrorQuoted(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "history.db")
	db, err := history.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	entry := history.Entry{Kind: "skip", Path: "a.jpg", Note: quoted, Code: "failed", Vars: map[string]string{"error": quoted}}

	live := db.Begin(history.Run{Job: "photos", Started: time.Now()})
	live.Add(entry)
	going, err := db.Log(ctx, history.Filter{})
	if err != nil {
		t.Fatal(err)
	}
	if err := live.Record(ctx, history.Run{Job: "photos", Started: time.Now(), Finished: time.Now(), Err: quoted}); err != nil {
		t.Fatal(err)
	}
	if entry.Vars["error"] != quoted {
		t.Error("the log changed the entry it was handed")
	}
	stored, err := db.Log(ctx, history.Filter{})
	if err != nil {
		t.Fatal(err)
	}
	runs, err := db.Recent(ctx, "", history.ShowAll, 10)
	if err != nil {
		t.Fatal(err)
	}

	for when, got := range map[string][]history.Touch{"while the run goes": going, "once it is recorded": stored} {
		if len(got) != 1 || strings.Contains(got[0].Note+got[0].Vars["error"], "letmein") || !strings.Contains(got[0].Note, "files.example.org") {
			t.Errorf("%s the log reads %+v", when, got)
		}
	}
	if len(runs) != 1 || strings.Contains(runs[0].Err, "letmein") || !strings.Contains(runs[0].Err, "files.example.org") {
		t.Errorf("the run reads %+v", runs)
	}
}
