package watch_test

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/filter"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/watch"
)

// harness starts a watcher over a temporary tree and counts what it reports.
func harness(t *testing.T, opt watch.Options) (root string, fired *atomic.Int64) {
	t.Helper()
	root = t.TempDir()
	opt.Roots = []string{root}
	if opt.Settle == 0 {
		opt.Settle = 60 * time.Millisecond
	}
	if opt.Cooldown == 0 {
		opt.Cooldown = 60 * time.Millisecond
	}

	fired = &atomic.Int64{}
	w, err := watch.New(opt, func() { fired.Add(1) })
	if err != nil {
		t.Fatalf("watch: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(func() {
		cancel()
		w.Close()
	})
	go w.Run(ctx)
	// Give the watcher a moment to be listening before the test writes.
	time.Sleep(50 * time.Millisecond)
	return root, fired
}

func write(t *testing.T, path, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
}

func waitFor(t *testing.T, fired *atomic.Int64, want int64, why string) {
	t.Helper()
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if fired.Load() >= want {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("%s: the watcher reported %d times, wanted %d", why, fired.Load(), want)
}

func TestManyFilesAreOneChange(t *testing.T) {
	const settle = 150 * time.Millisecond
	root, fired := harness(t, watch.Options{Settle: settle})

	// A loaded runner can stall a single write past the settle window, and
	// each such pause rightly ends one report, so those are allowed for.
	var stalls int64
	last := time.Now()
	for i := range 40 {
		write(t, filepath.Join(root, "batch", "f"+string(rune('a'+i%26))+string(rune('a'+i/26))+".txt"), "x")
		now := time.Now()
		if now.Sub(last) > settle {
			stalls++
		}
		last = now
		time.Sleep(2 * time.Millisecond)
	}
	waitFor(t, fired, 1, "a batch of files")

	time.Sleep(400 * time.Millisecond)
	if n := fired.Load(); n > 2+stalls {
		t.Errorf("forty files produced %d reports with %d stalls; the settle window is not collecting them", n, stalls)
	}
}

// The kernel reports on a directory's own entries, not on its subtree.
func TestANewFolderIsWatchedToo(t *testing.T) {
	root, fired := harness(t, watch.Options{})

	deep := filepath.Join(root, "new", "deeper")
	if err := os.MkdirAll(deep, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	waitFor(t, fired, 1, "creating a folder")

	before := fired.Load()
	time.Sleep(200 * time.Millisecond)
	write(t, filepath.Join(deep, "buried.txt"), "hello")
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if fired.Load() > before {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("a file written inside a newly created folder was never noticed")
}

// Replacing a folder with a fresh copy deletes it and creates it again under
// the same name.
func TestAFolderDeletedAndCreatedAgainIsStillWatched(t *testing.T) {
	root, fired := harness(t, watch.Options{})

	report := filepath.Join(root, "Report")
	write(t, filepath.Join(report, "a.txt"), "first")
	waitFor(t, fired, 1, "the first copy of the folder")

	if err := os.RemoveAll(report); err != nil {
		t.Fatalf("remove: %v", err)
	}
	if err := os.Mkdir(report, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	waitFor(t, fired, 2, "replacing the folder")

	before := fired.Load()
	time.Sleep(200 * time.Millisecond)
	// On a busy machine the new folder's watch can come later than the report
	// above, and kqueue says nothing about a file that was there before it.
	deadline := time.Now().Add(5 * time.Second)
	for i := 0; time.Now().Before(deadline); i++ {
		write(t, filepath.Join(report, fmt.Sprintf("b%d.txt", i)), "second")
		time.Sleep(200 * time.Millisecond)
		if fired.Load() > before {
			return
		}
	}
	t.Fatal("a file written inside a folder that was deleted and created again was never noticed")
}

// A deletion moves the file into the trash inside the tree, which must not
// wake the job again.
func TestTheToolsOwnFolderIsIgnored(t *testing.T) {
	root, fired := harness(t, watch.Options{})

	write(t, filepath.Join(root, filepath.FromSlash(scan.TrashDir), "run", "gone.txt"), "trashed")
	time.Sleep(400 * time.Millisecond)
	if n := fired.Load(); n != 0 {
		t.Fatalf("writing into the tool's own trash woke the job %d times", n)
	}

	// A real file still wakes it, so the watcher is not simply asleep.
	write(t, filepath.Join(root, "real.txt"), "user data")
	waitFor(t, fired, 1, "a real file after the trash")
}

func TestExcludedPathsDoNotWake(t *testing.T) {
	excl, err := filter.New([]string{"*.tmp", "cache"})
	if err != nil {
		t.Fatalf("filter: %v", err)
	}
	root, fired := harness(t, watch.Options{Exclude: excl})

	write(t, filepath.Join(root, "scratch.tmp"), "noise")
	write(t, filepath.Join(root, "cache", "thing.bin"), "noise")
	time.Sleep(400 * time.Millisecond)
	if n := fired.Load(); n != 0 {
		t.Fatalf("excluded paths woke the job %d times", n)
	}

	write(t, filepath.Join(root, "real.txt"), "user data")
	waitFor(t, fired, 1, "a real file after the excluded ones")
}

// A watcher rooted below the sync root filters its events against the sync
// root the patterns are written on: /DCIM/** names the sync root's DCIM, so a
// file inside the watched folder must wake the job although its path relative
// to the watched root matches no include pattern.
func TestAWatcherBelowTheSyncRootFiltersAgainstIt(t *testing.T) {
	excl, err := filter.New([]string{"/DCIM/raw/"})
	if err != nil {
		t.Fatalf("filter: %v", err)
	}
	excl, err = excl.Only([]string{"DCIM/**"})
	if err != nil {
		t.Fatalf("filter: %v", err)
	}
	root := t.TempDir()
	side := filepath.Join(root, "DCIM")
	// Exists before the watcher starts, so the walk finds and skips it.
	write(t, filepath.Join(side, "raw", "cache.bin"), "x")

	fired := &atomic.Int64{}
	w, err := watch.New(watch.Options{
		Roots:    []string{side},
		Base:     []string{root},
		Exclude:  excl,
		Settle:   60 * time.Millisecond,
		Cooldown: 60 * time.Millisecond,
	}, func() { fired.Add(1) })
	if err != nil {
		t.Fatalf("watch: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(func() {
		cancel()
		w.Close()
	})
	go w.Run(ctx)
	time.Sleep(50 * time.Millisecond)

	write(t, filepath.Join(side, "photo.jpg"), "x")
	waitFor(t, fired, 1, "a file under the watched folder")

	deep := filepath.Join(side, "sub")
	if err := os.MkdirAll(deep, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	waitFor(t, fired, 2, "creating a folder under the watched folder")

	before := fired.Load()
	time.Sleep(200 * time.Millisecond)
	write(t, filepath.Join(deep, "buried.txt"), "hello")
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if fired.Load() > before {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	if fired.Load() == before {
		t.Fatal("a file inside a newly created folder was never noticed")
	}

	before = fired.Load()
	time.Sleep(200 * time.Millisecond)
	write(t, filepath.Join(side, "raw", "more.bin"), "x")
	time.Sleep(400 * time.Millisecond)
	if n := fired.Load(); n != before {
		t.Fatalf("a file under the excluded folder woke the job %d times", n-before)
	}
}

// held starts a watcher whose report runs report: a stand-in for a run of the
// job, which holds the watcher while it goes.
func held(t *testing.T, cooldown time.Duration, report func(w *watch.Watcher)) (root string, w *watch.Watcher, fired *atomic.Int64) {
	t.Helper()
	root = t.TempDir()
	fired = &atomic.Int64{}
	w, err := watch.New(watch.Options{
		Roots:    []string{root},
		Settle:   50 * time.Millisecond,
		Cooldown: cooldown,
	}, func() {
		fired.Add(1)
		report(w)
	})
	if err != nil {
		t.Fatalf("watch: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(func() {
		cancel()
		w.Close()
	})
	go w.Run(ctx)
	time.Sleep(50 * time.Millisecond)
	return root, w, fired
}

// A change that comes while a run holds the watcher may be somebody's, so it
// is reported once the run and the cooldown after it are over.
func TestAChangeDuringAHoldIsReportedAfterIt(t *testing.T) {
	root, w, fired := held(t, 300*time.Millisecond, func(*watch.Watcher) {})

	w.Hold()
	write(t, filepath.Join(root, "saved-during-a-run.txt"), "x")
	time.Sleep(400 * time.Millisecond)
	if n := fired.Load(); n != 0 {
		t.Fatalf("a held watcher reported %d times", n)
	}
	w.Release()
	time.Sleep(100 * time.Millisecond)
	if n := fired.Load(); n != 0 {
		t.Fatalf("the watcher reported %d times within the cooldown", n)
	}
	waitFor(t, fired, 1, "after the cooldown")
}

// The run that such a change starts writes files of its own, and those do not
// start yet another run.
func TestTheEngineDoesNotAnswerItself(t *testing.T) {
	var root string
	root, w, fired := held(t, 300*time.Millisecond, func(w *watch.Watcher) {
		w.Hold()
		defer w.Release()
		write(t, filepath.Join(root, "copied-by-the-engine.txt"), "x")
	})

	w.Hold()
	write(t, filepath.Join(root, "saved-during-a-run.txt"), "x")
	w.Release()
	waitFor(t, fired, 1, "the change made during the hold")
	time.Sleep(time.Second)
	if n := fired.Load(); n != 1 {
		t.Fatalf("the engine's own writes were reported: %d reports, want 1", n)
	}

	write(t, filepath.Join(root, "written-by-a-person.txt"), "x")
	waitFor(t, fired, 2, "a change after the cooldown")
}

// Only the writes of the run that answered such a change are its own. A file
// saved during a later run is somebody's again.
func TestAChangeDuringALaterRunIsReported(t *testing.T) {
	var root string
	root, w, fired := held(t, 300*time.Millisecond, func(w *watch.Watcher) {
		w.Hold()
		defer w.Release()
		write(t, filepath.Join(root, "copied-by-the-engine.txt"), "x")
	})

	w.Hold()
	write(t, filepath.Join(root, "saved-during-a-run.txt"), "x")
	w.Release()
	waitFor(t, fired, 1, "the change made during the first run")
	time.Sleep(time.Second)

	w.Hold()
	write(t, filepath.Join(root, "saved-during-the-next-run.txt"), "x")
	w.Release()
	waitFor(t, fired, 2, "the change made during the next run")
}

func TestNothingLocalIsRefused(t *testing.T) {
	_, err := watch.New(watch.Options{Roots: nil}, func() {})
	if err == nil {
		t.Fatal("a watcher over no local side was created anyway")
	}
}

// A watcher started again once a drive is back has to see a file put there
// straight away, not only once its reading has got going.
func TestAChangeMadeAsSoonAsTheWatcherIsBuiltIsReported(t *testing.T) {
	root := t.TempDir()
	var fired atomic.Int64
	w, err := watch.New(watch.Options{Roots: []string{root}, Settle: 60 * time.Millisecond}, func() { fired.Add(1) })
	if err != nil {
		t.Fatalf("watch: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(func() {
		cancel()
		w.Close()
	})

	write(t, filepath.Join(root, "new.txt"), "x")
	go w.Run(ctx)
	waitFor(t, &fired, 1, "a file written right after the watcher was built")
}

// Include patterns name files, so the folders that hold them are watched
// whatever they are called.
func TestAJobForSomeFilesWatchesEveryFolder(t *testing.T) {
	excl, err := filter.New(nil)
	if err == nil {
		excl, err = excl.Only([]string{"*.jpg"})
	}
	if err != nil {
		t.Fatalf("filter: %v", err)
	}
	root, fired := harness(t, watch.Options{Exclude: excl})

	write(t, filepath.Join(root, "notes.txt"), "not a photo")
	time.Sleep(400 * time.Millisecond)
	if n := fired.Load(); n != 0 {
		t.Fatalf("a file the job leaves out woke it %d times", n)
	}

	album := filepath.Join(root, "DCIM", "Camera")
	if err := os.MkdirAll(album, 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	time.Sleep(200 * time.Millisecond)
	before := fired.Load()
	write(t, filepath.Join(album, "IMG_1.jpg"), "a photo")
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		if fired.Load() > before {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal("a photo in a new folder was never noticed")
}

// A job tied to a folder by its include patterns has nothing to hear outside
// that folder, so the watcher leaves the rest of the tree unwatched: a
// directory the phone refuses to open there never shows up as noise, and the
// folders the job does take still wake it.
func TestIncludedFoldersTrimTheWatchedTree(t *testing.T) {
	excl, err := filter.New(nil)
	if err == nil {
		excl, err = excl.Only([]string{"/DCIM/**"})
	}
	if err != nil {
		t.Fatalf("filter: %v", err)
	}
	root := t.TempDir()
	for _, folder := range []string{"DCIM/Camera", "Android/data/db"} {
		if err := os.MkdirAll(filepath.Join(root, folder), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
	}

	opt := watch.Options{Roots: []string{root}, Exclude: excl}
	opt.Settle, opt.Cooldown = 60*time.Millisecond, 60*time.Millisecond
	fired := &atomic.Int64{}
	w, err := watch.New(opt, func() { fired.Add(1) })
	if err != nil {
		t.Fatalf("watch: %v", err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(func() {
		cancel()
		w.Close()
	})
	go w.Run(ctx)
	time.Sleep(100 * time.Millisecond)

	// The sync root, DCIM and Camera are watched; the Android subtree, which
	// no include pattern can reach, is not.
	if n := w.Watching(); n != 3 {
		t.Fatalf("watched %d folders, want the root, DCIM and Camera only", n)
	}
	want := []string{
		filepath.ToSlash(root),
		filepath.ToSlash(filepath.Join(root, "DCIM")),
		filepath.ToSlash(filepath.Join(root, "DCIM", "Camera")),
	}
	if got := w.Watched(); !slices.Equal(got, want) {
		t.Fatalf("watched %v, want %v", got, want)
	}

	write(t, filepath.Join(root, "Android", "data", "db", "store.bin"), "outside")
	write(t, filepath.Join(root, "notes.txt"), "not a photo")
	time.Sleep(200 * time.Millisecond)
	if n := fired.Load(); n != 0 {
		t.Fatalf("a folder the include patterns cannot reach woke it %d times", n)
	}

	write(t, filepath.Join(root, "DCIM", "Camera", "IMG_1.jpg"), "a photo")
	waitFor(t, fired, 1, "a photo under the included folder")
}
