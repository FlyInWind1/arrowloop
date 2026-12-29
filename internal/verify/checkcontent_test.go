package verify_test

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"reflect"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/verify"
)

func (f *fixture) content(t *testing.T) verify.Progress {
	t.Helper()
	at, err := verify.CheckContent(context.Background(), f.job, verify.Progress{}, func(verify.Progress) {})
	if err != nil {
		t.Fatalf("check: %v", err)
	}
	return at
}

func TestTheContentOfEveryFileIsCompared(t *testing.T) {
	f := newFixture(t)
	for _, name := range []string{"a.txt", "b/c.txt", "d.txt"} {
		write(t, f.left, name, "hello "+name)
	}
	run(t, f)
	record, err := os.ReadFile(f.job.State)
	if err != nil {
		t.Fatalf("read the record: %v", err)
	}

	if at := f.content(t); at.Compared != 3 || at.Unread != 0 || at.Found != 0 || at.Done != 3 || at.Total != 3 {
		t.Errorf("got %+v, want three files compared and nothing found", at)
	}

	write(t, f.right, "b/c.txt", "hallo b/c.txt")
	at := f.content(t)
	if at.Found != 1 || at.Findings[0].Code != "contentChanged" || at.Findings[0].Path != "b/c.txt" || at.Findings[0].Side != "right" {
		t.Errorf("got %+v, want the changed file on the right side", at)
	}
	if after, err := os.ReadFile(f.job.State); err != nil || string(after) != string(record) {
		t.Errorf("the check wrote to the record (%v)", err)
	}
}

func TestWhatTheNextRunPutsRightIsNoFinding(t *testing.T) {
	f := newFixture(t)
	for _, name := range []string{"edited.txt", "deleted.txt", "kept.txt"} {
		write(t, f.left, name, "hello")
	}
	run(t, f)
	write(t, f.left, "edited.txt", "hello again")
	write(t, f.left, "new.txt", "hello")
	write(t, f.left, "met.txt", "one")
	write(t, f.right, "met.txt", "two")
	if err := os.Remove(filepath.Join(f.right, "deleted.txt")); err != nil {
		t.Fatalf("remove: %v", err)
	}

	if at := f.content(t); at.Found != 0 || at.Compared != 1 || at.Unread != 0 || at.Done != at.Total {
		t.Errorf("got %+v, want only the untouched file compared", at)
	}
}

func TestAStoppedCheckGoesOnWhereItWas(t *testing.T) {
	f := newFixture(t)
	for _, name := range []string{"a.txt", "b.txt", "c.txt", "d.txt"} {
		write(t, f.left, name, "hello")
	}
	run(t, f)
	write(t, f.right, "a.txt", "hallo")
	write(t, f.right, "d.txt", "hallo")
	whole := f.content(t)

	ctx, stop := context.WithCancel(context.Background())
	at, err := verify.CheckContent(ctx, f.job, verify.Progress{}, func(p verify.Progress) {
		if p.Done == 2 {
			stop()
		}
	})
	if !errors.Is(err, context.Canceled) || at.After != "b.txt" || at.Compared != 2 || at.Found != 1 {
		t.Fatalf("got %+v (%v), want the check stopped after the second file", at, err)
	}
	var seen int
	at, err = verify.CheckContent(context.Background(), f.job, at, func(verify.Progress) { seen++ })
	if err != nil || seen != 2 {
		t.Errorf("the check went over %d files (%v), want the two it had left", seen, err)
	}
	if !reflect.DeepEqual(at, whole) {
		t.Errorf("got %+v, want what a check in one go finds: %+v", at, whole)
	}
}

func TestAFileThatMayNotBeReadIsNotTakenForABrokenDisk(t *testing.T) {
	if os.Getuid() <= 0 {
		t.Skip("file modes keep nobody out here")
	}
	f := newFixture(t)
	write(t, f.left, "a.txt", "hello")
	run(t, f)
	if err := os.Chmod(filepath.Join(f.right, "a.txt"), 0); err != nil {
		t.Fatalf("chmod: %v", err)
	}
	if at := f.content(t); at.Found != 0 || at.Unread != 1 {
		t.Errorf("got %+v, want the file counted as not read", at)
	}
}
