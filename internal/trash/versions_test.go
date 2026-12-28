package trash

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	_ "github.com/rclone/rclone/backend/ftp"
	rclonefs "github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/ftptest"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// Kept versions take space inside the tree, so nothing is kept until asked.
func TestKeepingVersionsIsOffUntilSomebodyAsks(t *testing.T) {
	for _, keep := range []int{0, -1} {
		s := newSide(t)
		s.put(t, "docs/notes.txt", "the version about to be replaced", time.Time{})

		if err := KeepVersion(context.Background(), s.fs, "docs/notes.txt", "20260907-101500", keep); err != nil {
			t.Fatalf("keep %d: %v", keep, err)
		}
		if body, _ := s.read(t, "docs/notes.txt"); body != "the version about to be replaced" {
			t.Errorf("keep %d moved the live file: %q", keep, body)
		}
		entries, err := List(context.Background(), s.fs, Versions)
		if err != nil {
			t.Fatalf("list: %v", err)
		}
		if len(entries) != 0 {
			t.Errorf("keep %d wrote %d versions, and nobody asked for any", keep, len(entries))
		}
	}
}

// A version kept anywhere else in the tree would be synced to the other side.
func TestAKeptVersionGoesWhereTheScannerWillNotLook(t *testing.T) {
	s := newSide(t)
	s.put(t, "docs/notes.txt", "the version about to be replaced", time.Time{})

	if err := KeepVersion(context.Background(), s.fs, "docs/notes.txt", "20260907-101500", 3); err != nil {
		t.Fatalf("keep: %v", err)
	}
	if s.exists(t, "docs/notes.txt") {
		t.Error("the old file is still at the live path, so the copy that follows would not have been an overwrite at all")
	}

	entries, err := List(context.Background(), s.fs, Versions)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(entries) != 1 {
		t.Fatalf("one file was set aside and %d versions were listed: %+v", len(entries), entries)
	}
	e := entries[0]
	if !scan.IsReserved(e.Remote) {
		t.Errorf("the version was put at %q, which the scanner would sync to the other side", e.Remote)
	}
	if e.Path != "docs/notes.txt" {
		t.Errorf("the version says it came from %q, so restoring it would put it there", e.Path)
	}
	if e.RunID != "20260907-101500" {
		t.Errorf("the version is filed under the run %q", e.RunID)
	}
	if !strings.HasSuffix(e.Remote, ".txt") {
		t.Errorf("the version is stored as %q, and a file manager cannot open it as what it is", e.Remote)
	}
	if body, ok := s.read(t, e.Remote); !ok || body != "the version about to be replaced" {
		t.Errorf("the kept version holds %q", body)
	}
}

// A failure here would turn every new file into a skipped copy.
func TestNothingToOverwriteIsNotAFailure(t *testing.T) {
	s := newSide(t)
	if err := KeepVersion(context.Background(), s.fs, "docs/notes.txt", "20260907-101500", 3); err != nil {
		t.Fatalf("keeping a version of a file that is not there failed: %v", err)
	}
	entries, err := List(context.Background(), s.fs, Versions)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(entries) != 0 {
		t.Errorf("a file that was not there produced %d versions", len(entries))
	}
}

func TestTheHistoryIsPrunedToTheNumberAsked(t *testing.T) {
	s := newSide(t)
	ctx := context.Background()
	runs := []string{"20260901-000000", "20260902-000000", "20260903-000000", "20260904-000000", "20260905-000000"}
	for _, run := range runs {
		s.put(t, "docs/notes.txt", "the text as of "+run, time.Time{})
		if err := KeepVersion(ctx, s.fs, "docs/notes.txt", run, 3); err != nil {
			t.Fatalf("keep %s: %v", run, err)
		}
	}

	entries, err := List(ctx, s.fs, Versions)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(entries) != 3 {
		t.Fatalf("three versions were asked for and %d are kept: %+v", len(entries), entries)
	}
	// The listing is newest first.
	want := []string{"20260905-000000", "20260904-000000", "20260903-000000"}
	for i, run := range want {
		if entries[i].RunID != run {
			t.Errorf("version %d is from run %q and the newest three are %v", i, entries[i].RunID, want)
		}
	}
	for _, gone := range []string{"20260901-000000", "20260902-000000"} {
		for _, e := range entries {
			if e.RunID == gone {
				t.Errorf("the version from %s should have been pruned", gone)
			}
		}
	}
}

func TestOneFilesHistoryDoesNotPruneAnother(t *testing.T) {
	s := newSide(t)
	ctx := context.Background()
	for _, run := range []string{"20260901-000000", "20260902-000000"} {
		for _, name := range []string{"docs/one.txt", "docs/two.txt"} {
			s.put(t, name, "the text as of "+run, time.Time{})
			if err := KeepVersion(ctx, s.fs, name, run, 1); err != nil {
				t.Fatalf("keep %s at %s: %v", name, run, err)
			}
		}
	}

	entries, err := List(ctx, s.fs, Versions)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(entries) != 2 {
		t.Fatalf("two files each keeping one version produced %d versions: %+v", len(entries), entries)
	}
	seen := map[string]bool{}
	for _, e := range entries {
		seen[e.Path] = true
		if e.RunID != "20260902-000000" {
			t.Errorf("%s kept the version from %q rather than the newest", e.Path, e.RunID)
		}
	}
	for _, name := range []string{"docs/one.txt", "docs/two.txt"} {
		if !seen[name] {
			t.Errorf("%s has no history left, so pruning one file reached into another", name)
		}
	}
}

// A plain file where the versions directory has to go makes keeping fail; the
// error has to reach the caller so the overwrite does not happen.
func TestAFailureToKeepAVersionReachesTheCaller(t *testing.T) {
	s := newSide(t)
	s.put(t, "docs/notes.txt", "the version about to be replaced", time.Time{})
	s.put(t, ".arrowloop/versions/docs/notes.txt", "a plain file where a folder has to go", time.Time{})

	err := KeepVersion(context.Background(), s.fs, "docs/notes.txt", "20260907-101500", 3)
	if err == nil {
		t.Fatal("a version that could not be kept was reported as kept, so the overwrite would go ahead")
	}
	if body, _ := s.read(t, "docs/notes.txt"); body != "the version about to be replaced" {
		t.Errorf("the live file was moved by a keep that failed: %q", body)
	}
}

func TestRestoringAVersionKeepsWhatItReplaces(t *testing.T) {
	s := newSide(t)
	ctx := context.Background()
	s.put(t, ".arrowloop/versions/docs/notes.txt/20260901-000000.txt", "yesterday", time.Time{})
	s.put(t, "docs/notes.txt", "today, which nobody has another copy of", time.Time{})

	now := time.Date(2026, 9, 7, 10, 15, 0, 0, time.UTC)
	if err := RestoreVersion(ctx, s.fs, "docs/notes.txt", "20260901-000000", now); err != nil {
		t.Fatalf("restore a version: %v", err)
	}
	if body, _ := s.read(t, "docs/notes.txt"); body != "yesterday" {
		t.Errorf("the live file holds %q after restoring yesterday's version", body)
	}
	if body, ok := s.read(t, ".arrowloop/versions/docs/notes.txt/20260907-101500.txt"); !ok || body != "today, which nobody has another copy of" {
		t.Errorf("the file that was replaced was not kept: %q", body)
	}
	// The restored version stays in the history.
	if body, ok := s.read(t, ".arrowloop/versions/docs/notes.txt/20260901-000000.txt"); !ok || body != "yesterday" {
		t.Errorf("the restored version left the history: %q", body)
	}
}

// The second restore sets aside what the first restored, and must not take the
// name the first gave to the only copy of the file that was live before.
func TestTwoRestoresInOneSecondKeepWhatEachReplaced(t *testing.T) {
	s := newSide(t)
	ctx := context.Background()
	s.put(t, ".arrowloop/versions/docs/notes.txt/20260901-000000.txt", "first", time.Time{})
	s.put(t, ".arrowloop/versions/docs/notes.txt/20260902-000000.txt", "second", time.Time{})
	s.put(t, "docs/notes.txt", "today, which nobody has another copy of", time.Time{})

	now := time.Date(2026, 9, 7, 10, 15, 0, 0, time.UTC)
	for _, run := range []string{"20260901-000000", "20260902-000000"} {
		if err := RestoreVersion(ctx, s.fs, "docs/notes.txt", run, now); err != nil {
			t.Fatalf("restore %s: %v", run, err)
		}
	}

	entries, err := List(ctx, s.fs, Versions)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	kept := map[string]bool{}
	for _, e := range entries {
		body, _ := s.read(t, e.Remote)
		kept[body] = true
	}
	for _, body := range []string{"today, which nobody has another copy of", "first", "second"} {
		if !kept[body] {
			t.Errorf("%q is no longer in the history: %v", body, kept)
		}
	}
}

func TestRestoringAVersionOntoNothingKeepsNothing(t *testing.T) {
	s := newSide(t)
	s.put(t, ".arrowloop/versions/docs/notes.txt/20260901-000000.txt", "yesterday", time.Time{})

	now := time.Date(2026, 9, 7, 10, 15, 0, 0, time.UTC)
	if err := RestoreVersion(context.Background(), s.fs, "docs/notes.txt", "20260901-000000", now); err != nil {
		t.Fatalf("restore a version: %v", err)
	}
	if body, _ := s.read(t, "docs/notes.txt"); body != "yesterday" {
		t.Errorf("the live file holds %q", body)
	}
	entries, err := List(context.Background(), s.fs, Versions)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(entries) != 1 {
		t.Errorf("restoring onto an empty name kept %d versions", len(entries))
	}
}

func TestRestoringAVersionRefusesAnythingThatIsNotAPlainRelativePath(t *testing.T) {
	cases := []struct {
		path  string
		runID string
	}{
		{"../../evil.txt", "20260901-000000"},
		{`..\..\evil.txt`, "20260901-000000"},
		{"/etc/passwd", "20260901-000000"},
		{".arrowloop/anything.txt", "20260901-000000"},
		{"docs/notes.txt", "../.."},
		{"docs/notes.txt", ""},
	}
	now := time.Now()
	for _, c := range cases {
		s := newSide(t)
		err := RestoreVersion(context.Background(), s.fs, c.path, c.runID, now)
		if !errors.Is(err, ErrNotAName) {
			t.Errorf("%q with run %q was accepted: %v", c.path, c.runID, err)
		}
	}
}

func TestAMissingVersionIsSaidPlainly(t *testing.T) {
	s := newSide(t)
	s.put(t, "docs/notes.txt", "today", time.Time{})

	err := RestoreVersion(context.Background(), s.fs, "docs/notes.txt", "20200101-000000", time.Now())
	if !errors.Is(err, rclonefs.ErrorObjectNotFound) {
		t.Fatalf("asking for a version that was never kept answered %v", err)
	}
	if body, _ := s.read(t, "docs/notes.txt"); body != "today" {
		t.Errorf("the live file was changed by a restore that found nothing: %q", body)
	}
	entries, err := List(context.Background(), s.fs, Versions)
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(entries) != 0 {
		t.Errorf("a request that could never succeed wrote %d versions on its way to failing: %+v", len(entries), entries)
	}
}

// A file somebody put into a history by hand, or one a link shows there, is not
// a version this program kept.
func TestPruningAHistoryLeavesFilesItDidNotKeep(t *testing.T) {
	s := newSide(t)
	s.put(t, "photos/a.jpg", "live", time.Time{})
	s.put(t, ".arrowloop/versions/photos/a.jpg/readme.jpg", "somebody's own", time.Time{})
	s.put(t, ".arrowloop/versions/photos/a.jpg/20260901-101500.txt", "somebody's own", time.Time{})
	s.put(t, ".arrowloop/versions/photos/a.jpg/20260901-101500.jpg", "first", time.Time{})
	s.put(t, ".arrowloop/versions/photos/a.jpg/20260902-101500.jpg", "second", time.Time{})

	if err := KeepVersion(context.Background(), s.fs, "photos/a.jpg", "20260903-101500", 1); err != nil {
		t.Fatalf("keep: %v", err)
	}
	for name, want := range map[string]bool{
		"readme.jpg": true, "20260901-101500.txt": true, "20260903-101500.jpg": true,
		"20260901-101500.jpg": false, "20260902-101500.jpg": false,
	} {
		if got := s.exists(t, ".arrowloop/versions/photos/a.jpg/"+name); got != want {
			t.Errorf("%s: there = %v, want %v", name, got, want)
		}
	}
}

func TestRestoringAVersionReplacesALiveFileOfTheSameSizeAndTime(t *testing.T) {
	s := newSide(t)
	stamp := time.Date(2026, 9, 1, 10, 0, 0, 0, time.UTC)
	s.put(t, "notes.txt", "bad!", stamp)
	s.put(t, ".arrowloop/versions/notes.txt/20260901-101500.txt", "good", stamp)

	if err := RestoreVersion(context.Background(), s.fs, "notes.txt", "20260901-101500", stamp.Add(time.Hour)); err != nil {
		t.Fatalf("restore: %v", err)
	}
	if body, _ := s.read(t, "notes.txt"); body != "good" {
		t.Errorf("the live file holds %q after the restore, want the version", body)
	}
}

// takenNames answers that every version of a file exists.
type takenNames struct {
	rclonefs.Fs
	asked  int
	answer func()
}

func (f *takenNames) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	if f.asked++; f.answer != nil {
		f.answer()
	}
	return f.Fs.NewObject(ctx, "docs/notes.txt")
}

func TestTheSearchForAFreeNameEnds(t *testing.T) {
	s := newSide(t)
	s.put(t, "docs/notes.txt", "the live text", time.Time{})

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	full := &takenNames{Fs: s.fs}
	if _, err := freeAside(ctx, full, "docs/notes.txt", time.Now()); err == nil || ctx.Err() != nil {
		t.Errorf("with every name taken the search gave %v after %d looks", err, full.asked)
	}

	stopped, stop := context.WithCancel(context.Background())
	full = &takenNames{Fs: s.fs, answer: stop}
	if _, err := freeAside(stopped, full, "docs/notes.txt", time.Now()); !errors.Is(err, context.Canceled) || full.asked != 1 {
		t.Errorf("a stopped search gave %v after %d looks", err, full.asked)
	}
}

// stuck never answers a look at a file until it is let go.
type stuck struct {
	rclonefs.Fs
	asked, release chan struct{}
}

func (f *stuck) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	f.asked <- struct{}{}
	<-f.release
	return nil, errors.New("the server went away")
}

func TestARestoreDoesNotWaitForOneOnAnotherSide(t *testing.T) {
	slow := &stuck{Fs: newSide(t).fs, asked: make(chan struct{}, 1), release: make(chan struct{})}
	ended := make(chan struct{})
	go func() {
		_ = RestoreVersion(context.Background(), slow, "docs/notes.txt", "20260907-101500", time.Now())
		close(ended)
	}()
	<-slow.asked
	defer func() { close(slow.release); <-ended }()

	s := newSide(t)
	s.put(t, ".arrowloop/versions/docs/notes.txt/20260907-101500.txt", "the old text", time.Time{})
	done := make(chan error, 1)
	go func() {
		done <- RestoreVersion(context.Background(), s.fs, "docs/notes.txt", "20260907-101500", time.Now())
	}()
	select {
	case err := <-done:
		if err != nil {
			t.Error(err)
		}
	case <-time.After(10 * time.Second):
		t.Error("the restore waited for the other side")
	}
}

func TestAVersionComesBackOverASingleFTPConnection(t *testing.T) {
	s := newSide(t)
	s.put(t, ".arrowloop/versions/docs/notes.txt/20260907-101500.txt", "the old text", time.Time{})
	s.put(t, "docs/notes.txt", "the live text", time.Time{})
	remote := strings.TrimSuffix(ftptest.Start(t, s.root, 1).Remote(t), ":") + ",concurrency=1:"
	f, err := rclonefs.NewFs(context.Background(), remote)
	if err != nil {
		t.Fatal(err)
	}

	now := time.Date(2026, 9, 8, 7, 6, 5, 0, time.UTC)
	done := make(chan error, 1)
	go func() {
		done <- RestoreVersion(context.Background(), f, "docs/notes.txt", "20260907-101500", now)
	}()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("the restore never ended")
	}
	if body, _ := s.read(t, "docs/notes.txt"); body != "the old text" {
		t.Errorf("the live file holds %q", body)
	}
	if body, _ := s.read(t, ".arrowloop/versions/docs/notes.txt/20260908-070605.txt"); body != "the live text" {
		t.Errorf("the replaced file was kept as %q", body)
	}
	if left, _ := filepath.Glob(filepath.Join(os.TempDir(), "arrowloop-restore-*")); len(left) != 0 {
		t.Errorf("the way between left %v behind", left)
	}
}
