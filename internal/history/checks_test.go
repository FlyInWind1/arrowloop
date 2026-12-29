package history

import (
	"context"
	"path/filepath"
	"slices"
	"testing"
	"time"
)

var began = time.Date(2026, 12, 1, 3, 0, 0, 0, time.UTC)

func checks(t *testing.T) *DB {
	t.Helper()
	d, err := Open(context.Background(), filepath.Join(t.TempDir(), "history.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	t.Cleanup(func() { d.Close() })
	return d
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func checked(t *testing.T, d *DB, key string) Checked {
	t.Helper()
	c, _, err := d.Checked(context.Background(), key)
	must(t, err)
	return c
}

func TestACheckIsKeptWhileItGoesAndOnceItIsDone(t *testing.T) {
	ctx := context.Background()
	d := checks(t)
	if _, ok, err := d.Checked(ctx, "photos"); ok || err != nil {
		t.Fatalf("a job nobody has seen is known (%v)", err)
	}
	must(t, d.AwaitCheck(ctx, "photos", "a to b", began.Add(-time.Hour)))

	first := Check{Began: began, After: "b.txt", Tries: 1, Done: 2, Total: 5, Compared: 1, Unread: 1, Found: 1, Findings: []byte(`[{"path":"a.txt"}]`)}
	must(t, d.SaveCheck(ctx, "photos", first))
	got := checked(t, d, "photos")
	if got.Last != nil || got.Going == nil || got.Going.After != "b.txt" || got.Going.Tries != 1 || got.Going.Done != 2 || string(got.Going.Findings) != string(first.Findings) {
		t.Fatalf("the check going came back as %+v", got.Going)
	}
	if !got.Seen.Equal(began.Add(-time.Hour)) {
		t.Errorf("first seen at %v", got.Seen)
	}

	first.Finished = began.Add(time.Hour)
	must(t, d.SaveCheck(ctx, "photos", first))
	second := Check{Began: began.AddDate(0, 1, 0), Total: 5}
	must(t, d.SaveCheck(ctx, "photos", second))
	got = checked(t, d, "photos")
	if got.Last == nil || !got.Last.Finished.Equal(first.Finished) || got.Last.Found != 1 {
		t.Errorf("the finished check came back as %+v", got.Last)
	}
	if got.Going == nil || !got.Going.Began.Equal(second.Began) {
		t.Errorf("the next check came back as %+v", got.Going)
	}

	all, err := d.AllChecked(ctx)
	must(t, err)
	if c := all["photos"]; c.Last == nil || c.Last.Found != 1 || c.Last.Findings != nil || c.Going == nil {
		t.Errorf("the overview got %+v, want the counts without the findings", c)
	}
}

func TestAForgottenCheckIsNotWrittenBack(t *testing.T) {
	ctx := context.Background()
	d := checks(t)
	must(t, d.AwaitCheck(ctx, "photos", "a to b", began))
	must(t, d.SaveCheck(ctx, "photos", Check{Began: began, After: "a.txt"}))
	must(t, d.ForgetChecks(ctx, "photos"))

	must(t, d.SaveCheck(ctx, "photos", Check{Began: began, After: "b.txt"}))
	if _, ok, _ := d.Checked(ctx, "photos"); ok {
		t.Error("the job is known again")
	}
	must(t, d.AwaitCheck(ctx, "photos", "a to b", began))
	if got := checked(t, d, "photos"); got.Going != nil {
		t.Errorf("the forgotten check came back: %+v", got.Going)
	}
}

func TestChecksGoWithTheirJobAndItsFolders(t *testing.T) {
	ctx := context.Background()
	d := checks(t)
	for _, key := range []string{"kept", "moved", "removed"} {
		must(t, d.AwaitCheck(ctx, key, key+" sides", began))
		must(t, d.SaveCheck(ctx, key, Check{Began: began}))
	}
	gone, err := d.KeepChecks(ctx, map[string]string{"kept": "kept sides", "moved": "other sides"})
	must(t, err)
	slices.Sort(gone)
	if !slices.Equal(gone, []string{"moved", "removed"}) {
		t.Errorf("forgot %v", gone)
	}

	all, err := d.AllChecked(ctx)
	must(t, err)
	if _, ok := all["kept"]; len(all) != 1 || !ok || all["kept"].Going == nil {
		t.Errorf("left with %+v, want the job that is as it was", all)
	}
}
