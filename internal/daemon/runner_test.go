package daemon_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/notify"
	_ "github.com/rclone/rclone/backend/local"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/jobid"
	alnotify "github.com/junkerderprovinz/arrowloop/internal/notify"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
)

// fixture builds a working configuration over two real temporary folders.
func fixture(t *testing.T, body func(dir, left, right string) string) (*job.Config, *history.DB, string, string) {
	t.Helper()
	dir := t.TempDir()
	left := filepath.Join(dir, "left")
	right := filepath.Join(dir, "right")
	for _, d := range []string{left, right} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
	}
	path := filepath.Join(dir, "arrowloop.json")
	if err := os.WriteFile(path, []byte(body(dir, left, right)), 0o644); err != nil {
		t.Fatalf("write config: %v", err)
	}
	cfg, err := job.Load(path)
	if err != nil {
		t.Fatalf("load config: %v", err)
	}
	hist, err := history.Open(context.Background(), cfg.History)
	if err != nil {
		t.Fatalf("open history: %v", err)
	}
	t.Cleanup(func() { hist.Close() })
	return cfg, hist, left, right
}

func jsonPath(p string) string { return strings.ReplaceAll(p, `\`, `\\`) }

func TestRunSyncsAndRecords(t *testing.T) {
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"photos","left":"%s","right":"%s","state":"%s","quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "photos.db")))
	})

	if err := os.WriteFile(filepath.Join(left, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	r := daemon.New(cfg, hist, nil)
	rec, err := r.Run(context.Background(), "photos")
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if rec.Copied != 1 {
		t.Fatalf("expected one file copied, got %d", rec.Copied)
	}
	if _, err := os.Stat(filepath.Join(right, "a.txt")); err != nil {
		t.Fatalf("the file did not arrive: %v", err)
	}

	runs, err := hist.Recent(context.Background(), jobid.Legacy("photos"), history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 1 || runs[0].Copied != 1 || runs[0].Failed() {
		t.Fatalf("the run was not recorded properly: %+v", runs)
	}
}

func TestAFailedRunIsStillRecorded(t *testing.T) {
	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		missing := filepath.Join(dir, "not-here", "at", "all")
		return fmt.Sprintf(`{"jobs":[{"name":"broken","left":"%s","right":"%s","state":"%s"}]}`,
			jsonPath(missing), jsonPath(right), jsonPath(filepath.Join(dir, "broken.db")))
	})

	r := daemon.New(cfg, hist, nil)
	if _, err := r.Run(context.Background(), "broken"); err == nil {
		t.Log("the run did not fail, which is fine as long as it was recorded")
	}

	runs, err := hist.Recent(context.Background(), jobid.Legacy("broken"), history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 1 {
		t.Fatalf("a failing run left no record at all: %+v", runs)
	}
	if when, ok, err := hist.LastSuccess(context.Background(), jobid.Legacy("broken")); err != nil {
		t.Fatalf("last success: %v", err)
	} else if ok {
		t.Errorf("a job that never worked reports a last success of %s", when)
	}
}

func TestAJobDoesNotOverlapItself(t *testing.T) {
	cfg, hist, left, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"slow","left":"%s","right":"%s","state":"%s","quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "slow.db")))
	})
	// Enough files that the first run is still going when the second starts.
	for i := range 400 {
		if err := os.WriteFile(filepath.Join(left, fmt.Sprintf("f%03d.txt", i)), []byte(strings.Repeat("x", 4096)), 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
	}

	r := daemon.New(cfg, hist, nil)
	var wg sync.WaitGroup
	var mu sync.Mutex
	var refused, ran int

	for range 6 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, err := r.Run(context.Background(), "slow")
			mu.Lock()
			defer mu.Unlock()
			switch {
			case errors.Is(err, daemon.ErrAlreadyRunning):
				refused++
			case err == nil:
				ran++
			default:
				t.Errorf("unexpected failure: %v", err)
			}
		}()
	}
	wg.Wait()

	if refused == 0 {
		t.Fatal("six overlapping requests all started; a slow job would pile up on itself")
	}
	if ran == 0 {
		t.Fatal("none of the requests ran at all")
	}
}

func TestAnUnknownJobIsNamed(t *testing.T) {
	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"real","left":"%s","right":"%s","state":"%s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "real.db")))
	})
	r := daemon.New(cfg, hist, nil)
	_, err := r.Run(context.Background(), "typo")
	if err == nil || !strings.Contains(err.Error(), "typo") {
		t.Fatalf("the error does not name the job that was asked for: %v", err)
	}
}

func TestPruneDropsOldRuns(t *testing.T) {
	ctx := context.Background()
	dir := t.TempDir()
	hist, err := history.Open(ctx, filepath.Join(dir, "history.db"))
	if err != nil {
		t.Fatalf("open: %v", err)
	}
	defer hist.Close()

	now := time.Date(2027, 3, 1, 12, 0, 0, 0, time.UTC)
	for i, age := range []time.Duration{time.Hour, 48 * time.Hour, 200 * 24 * time.Hour} {
		if err := hist.Record(ctx, history.Run{
			Job: "x", Started: now.Add(-age), Finished: now.Add(-age).Add(time.Second), Copied: i,
		}, nil); err != nil {
			t.Fatalf("record: %v", err)
		}
	}

	n, err := hist.Prune(ctx, 90*24*time.Hour, now)
	if err != nil {
		t.Fatalf("prune: %v", err)
	}
	if n != 1 {
		t.Fatalf("pruned %d runs, want the single one older than 90 days", n)
	}
	runs, err := hist.Recent(ctx, "x", history.ShowAll, 10)
	if err != nil {
		t.Fatalf("recent: %v", err)
	}
	if len(runs) != 2 {
		t.Fatalf("%d runs left, want 2", len(runs))
	}
	// A keep of zero means for ever, not delete everything.
	if n, err := hist.Prune(ctx, 0, now); err != nil || n != 0 {
		t.Fatalf("a zero retention deleted %d runs (err %v); it must mean keep forever", n, err)
	}
}

func TestAnUnpluggedDriveKeepsACheckFromStarting(t *testing.T) {
	drive := t.TempDir()
	marker, err := volume.Mark(drive, "Backup drive")
	if err != nil {
		t.Fatalf("mark the drive: %v", err)
	}
	cfg, hist, left, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"onstick","left":"%s","right":"volume:%s/photos","state":"%s","quietPeriod":"0s"}]}`,
			jsonPath(left), marker.ID, jsonPath(filepath.Join(dir, "onstick.db")))
	})
	if err := os.WriteFile(filepath.Join(left, "holiday.jpg"), []byte("a photo"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	drives := []string{drive}
	realCandidates := volume.Candidates
	volume.Candidates = func() []string { return drives }
	t.Cleanup(func() { volume.Candidates = realCandidates })

	r := daemon.New(cfg, hist, nil)
	if _, err := r.Run(t.Context(), "onstick"); err != nil {
		t.Fatalf("run: %v", err)
	}
	now := time.Now()
	r.CheckDue(t.Context(), now)
	later := now.Add(48 * time.Hour)
	if r.CheckDue(t.Context(), later) == "" {
		t.Fatal("no check is due with the drive attached")
	}
	if err := os.Rename(drive, filepath.Join(t.TempDir(), "unplugged")); err != nil {
		t.Fatalf("unplug: %v", err)
	}
	drives = nil
	if key := r.CheckDue(t.Context(), later); key != "" {
		t.Errorf("%s is due for a check without its drive", key)
	}
}

// Syncing against whatever now holds the path would destroy data, and failing
// would train the owner to ignore notifications, so the job does not run.
func TestAnUnpluggedVolumeIsNotARun(t *testing.T) {
	drive := t.TempDir()
	marker, err := volume.Mark(drive, "Backup drive")
	if err != nil {
		t.Fatalf("mark the drive: %v", err)
	}

	cfg, hist, left, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"onstick","left":"%s","right":"volume:%s/photos","state":"%s","quietPeriod":"0s"}]}`,
			jsonPath(left), marker.ID, jsonPath(filepath.Join(dir, "onstick.db")))
	})
	if err := os.WriteFile(filepath.Join(left, "holiday.jpg"), []byte("a photo"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	attached := func(dirs ...string) {
		t.Helper()
		volume.Candidates = func() []string { return dirs }
	}
	realCandidates := volume.Candidates
	t.Cleanup(func() { volume.Candidates = realCandidates })

	attached(drive)
	r := daemon.New(cfg, hist, nil)
	if _, err := r.Run(t.Context(), "onstick"); err != nil {
		t.Fatalf("the run failed with the drive attached: %v", err)
	}
	if _, err := os.Stat(filepath.Join(drive, "photos", "holiday.jpg")); err != nil {
		t.Fatalf("the file did not reach the drive: %v", err)
	}

	before, err := hist.Recent(t.Context(), "", history.ShowAll, 100)
	if err != nil {
		t.Fatalf("history: %v", err)
	}

	unplugged := filepath.Join(t.TempDir(), "unplugged")
	if err := os.Rename(drive, unplugged); err != nil {
		t.Fatalf("unplug: %v", err)
	}
	attached()
	if err := os.WriteFile(filepath.Join(left, "second.jpg"), []byte("another"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	_, err = r.Run(t.Context(), "onstick")
	if !errors.Is(err, daemon.ErrVolumeMissing) {
		t.Fatalf("an unplugged drive reported %v, which the runner cannot tell apart from a real failure", err)
	}
	if !strings.Contains(err.Error(), "Backup drive") {
		t.Errorf("the message names no drive anybody could recognise: %v", err)
	}

	after, err := hist.Recent(t.Context(), "", history.ShowAll, 100)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(after) != len(before) {
		t.Fatalf("an unplugged drive left %d extra rows in the history", len(after)-len(before))
	}

	// An empty destination must not read as both files deleted there.
	for _, name := range []string{"holiday.jpg", "second.jpg"} {
		if _, err := os.Stat(filepath.Join(left, name)); err != nil {
			t.Errorf("%s was removed while the drive was unplugged: %v", name, err)
		}
	}

	// Back at a different mount point, which a drive letter cannot survive.
	moved := t.TempDir()
	if err := os.MkdirAll(filepath.Join(moved, ".arrowloop"), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	body, err := os.ReadFile(filepath.Join(unplugged, ".arrowloop", "volume.json"))
	if err != nil {
		t.Fatalf("read the marker: %v", err)
	}
	if err := os.Rename(filepath.Join(unplugged, "photos"), filepath.Join(moved, "photos")); err != nil {
		t.Fatalf("move the contents: %v", err)
	}
	if err := os.WriteFile(filepath.Join(moved, ".arrowloop", "volume.json"), body, 0o644); err != nil {
		t.Fatalf("write the marker: %v", err)
	}
	attached(moved)

	rec, err := r.Run(t.Context(), "onstick")
	if err != nil {
		t.Fatalf("the run failed after the drive came back elsewhere: %v", err)
	}
	if rec.Copied != 1 {
		t.Fatalf("expected the one new file to cross, %d did", rec.Copied)
	}
	if _, err := os.Stat(filepath.Join(moved, "photos", "second.jpg")); err != nil {
		t.Errorf("the new file did not reach the drive at its new mount point: %v", err)
	}
	// Only one copy and no deletion: the record survived the move.
	if rec.Trashed != 0 {
		t.Errorf("%d files were deleted after the drive moved", rec.Trashed)
	}
}

// stickJob is a job onto a marked drive whose before and after commands each
// leave a file behind, so a test can tell which of them ran. The drive counts
// as attached while plugged says so.
func stickJob(t *testing.T, plugged func(drive, ran string) bool) (r *daemon.Runner, beforeRan, afterRan string) {
	t.Helper()
	drive := t.TempDir()
	marker, err := volume.Mark(drive, "Backup drive")
	if err != nil {
		t.Fatalf("mark the drive: %v", err)
	}
	marks := t.TempDir()
	beforeRan = filepath.Join(marks, "before")
	afterRan = filepath.Join(marks, "after")
	leave := func(path, what string) string {
		if runtime.GOOS == "windows" {
			return `> "` + path + `" echo ` + what
		}
		return `echo ` + what + ` > "` + path + `"`
	}
	result := "$ARROWLOOP_RESULT"
	if runtime.GOOS == "windows" {
		result = "%ARROWLOOP_RESULT%"
	}
	quoted := func(s string) string {
		b, err := json.Marshal(s)
		if err != nil {
			t.Fatal(err)
		}
		return string(b)
	}

	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"onstick","left":"%s","right":"volume:%s/photos","state":"%s","quietPeriod":"0s","before":%s,"after":%s}]}`,
			jsonPath(left), marker.ID, jsonPath(filepath.Join(dir, "onstick.db")),
			quoted(leave(beforeRan, "ran")), quoted(leave(afterRan, result)))
	})

	realCandidates := volume.Candidates
	t.Cleanup(func() { volume.Candidates = realCandidates })
	volume.Candidates = func() []string {
		if plugged(drive, beforeRan) {
			return []string{drive}
		}
		return nil
	}
	return daemon.New(cfg, hist, nil), beforeRan, afterRan
}

// mountedByBefore attaches the drive once the before command has run, the way
// a mount command would.
func mountedByBefore(drive, ran string) bool {
	if _, err := os.Stat(ran); err != nil {
		return false
	}
	return os.MkdirAll(filepath.Join(drive, "photos"), 0o755) == nil
}

// Mounting the drive is one of the things a before command is for.
func TestABeforeCommandCanMountTheDrive(t *testing.T) {
	r, _, _ := stickJob(t, mountedByBefore)

	if _, err := r.Run(t.Context(), "onstick"); err != nil {
		t.Fatalf("the drive the before command attached was not used: %v", err)
	}
}

func TestABeforeCommandCanMountTheDriveForAScheduledRun(t *testing.T) {
	r, _, _ := stickJob(t, mountedByBefore)

	if _, err := r.RunAutomatically(t.Context(), "onstick"); err != nil {
		t.Fatalf("the drive the before command attached was not used: %v", err)
	}
}

func TestADriveTheBeforeCommandCouldNotMountStillGetsTheAfterCommand(t *testing.T) {
	r, beforeRan, afterRan := stickJob(t, func(string, string) bool { return false })

	if _, err := r.Run(t.Context(), "onstick"); !errors.Is(err, daemon.ErrVolumeMissing) {
		t.Fatalf("an unplugged drive reported %v", err)
	}
	if _, err := os.Stat(beforeRan); err != nil {
		t.Fatalf("the before command never got the chance to mount the drive: %v", err)
	}
	if _, err := os.Stat(afterRan); err != nil {
		t.Errorf("the after command did not run after the before command: %v", err)
	}
}

// A before command that stops a service relies on the after command to start
// it again, even when the drive went away in between.
func TestTheAfterCommandRunsWhenTheDriveGoesAwayAfterTheBeforeCommand(t *testing.T) {
	r, beforeRan, afterRan := stickJob(t, func(_, ran string) bool {
		_, err := os.Stat(ran)
		return err != nil
	})

	if _, err := r.Run(t.Context(), "onstick"); !errors.Is(err, daemon.ErrVolumeMissing) {
		t.Fatalf("a drive unplugged during the run reported %v", err)
	}
	if _, err := os.Stat(beforeRan); err != nil {
		t.Fatalf("the before command did not run, so this test proves nothing: %v", err)
	}
	got, err := os.ReadFile(afterRan)
	if err != nil {
		t.Fatalf("the after command never ran, so whatever the before command stopped stays stopped: %v", err)
	}
	if strings.TrimSpace(string(got)) != "failed" {
		t.Errorf("the after command was told %q, want failed", got)
	}
}

// A drive that is away is no failed run, so the check hears nothing of it,
// whether or not a before command tried to mount the drive first.
func TestADriveThatIsAwaySendsNoCheckPing(t *testing.T) {
	for _, withBefore := range []bool{false, true} {
		t.Run(fmt.Sprintf("before command %v", withBefore), func(t *testing.T) {
			r, _, _ := stickJob(t, func(string, string) bool { return false })
			var mu sync.Mutex
			var pings []string
			check := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
				mu.Lock()
				pings = append(pings, req.URL.Path)
				mu.Unlock()
			}))
			t.Cleanup(check.Close)

			cfg := *r.Config()
			cfg.Jobs = append([]job.Job(nil), cfg.Jobs...)
			if !withBefore {
				cfg.Jobs[0].Before = ""
			}
			cfg.Notify = job.Notify{Channels: alnotify.FromKit([]notify.Channel{{ID: "check", Kind: notify.KindHealthchecks, Enabled: true, Healthchecks: &notify.Healthchecks{URL: check.URL + "/check"}}})}
			r.Reload(&cfg)

			if _, err := r.Run(t.Context(), "onstick"); !errors.Is(err, daemon.ErrVolumeMissing) {
				t.Fatalf("an unplugged drive reported %v", err)
			}
			mu.Lock()
			defer mu.Unlock()
			if len(pings) != 0 {
				t.Errorf("the check was pinged for a drive that is away: %q", pings)
			}
		})
	}
}

// A job saved without its sides is refused with its own error rather than
// handing an empty path to a backend.
func TestAHalfWrittenJobIsRefusedByName(t *testing.T) {
	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"unfinished","left":"","right":"","state":"%s","disabled":true}]}`,
			jsonPath(filepath.Join(dir, "unfinished.db")))
	})

	r := daemon.New(cfg, hist, nil)
	if _, err := r.Run(t.Context(), "unfinished"); !errors.Is(err, daemon.ErrHalfWritten) {
		t.Fatalf("running a job with no sides reported %v", err)
	}
	if _, err := r.Preview(t.Context(), "unfinished"); !errors.Is(err, daemon.ErrHalfWritten) {
		t.Fatalf("previewing a job with no sides reported %v", err)
	}

	runs, err := hist.Recent(t.Context(), jobid.Legacy("unfinished"), history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 0 {
		t.Errorf("a job that was refused before it started left %d rows in the history", len(runs))
	}
}

// A job with both sides in one place loads with the others, so they keep
// running, and its own runs fail with the reason where the job's history
// shows it.
func TestASnakeJobFailsEveryRunAndTouchesNothing(t *testing.T) {
	var after string
	cfg, hist, left, _ := fixture(t, func(dir, left, right string) string {
		after = filepath.Join(dir, "after-ran")
		command, _ := json.Marshal(`echo ran > "` + after + `"`)
		return fmt.Sprintf(`{"jobs":[{"name":"snake","left":"%s","right":"%s","state":"%s","quietPeriod":"0s","before":"exit 1","after":%s}]}`,
			jsonPath(left), jsonPath(left), jsonPath(filepath.Join(dir, "snake.db")), command)
	})
	if err := os.WriteFile(filepath.Join(left, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	r := daemon.New(cfg, hist, nil)
	if _, err := r.Run(t.Context(), "snake"); err == nil || !strings.Contains(err.Error(), "snake eating its own tail") {
		t.Fatalf("running a job with one place on both sides reported %v", err)
	}
	if _, err := r.Preview(t.Context(), "snake"); err == nil || !strings.Contains(err.Error(), "snake eating its own tail") {
		t.Errorf("previewing a job with one place on both sides reported %v", err)
	}
	runs, err := hist.Recent(t.Context(), jobid.Legacy("snake"), history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 1 || !strings.Contains(runs[0].Err, "snake eating its own tail") {
		t.Errorf("the history does not say why the job did not run: %+v", runs)
	}
	if _, err := os.Stat(filepath.Join(left, ".arrowloop")); err == nil {
		t.Error("the refused job wrote into its folder")
	}
	if _, err := os.Stat(after); err == nil {
		t.Error("the after command ran for a job that never started")
	}
}

// Serve rebuilds its round on every configuration change, which happens every
// time a job is saved, and the start-up runs must not fire again then.
func TestRunAtStartFiresOnceAndNotOnReload(t *testing.T) {
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(
			`{"jobs":[{"name":"photos","left":"%s","right":"%s","state":"%s","quietPeriod":"0s","runAtStart":true}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "photos.db")))
	})
	if err := os.WriteFile(filepath.Join(left, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	r := daemon.New(cfg, hist, nil)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()

	served := make(chan error, 1)
	go func() { served <- r.Serve(ctx) }()

	// Wait for the record rather than the file: the file lands before the run
	// finishes and the record after.
	waitFor(t, func() bool {
		runs, err := hist.Recent(context.Background(), jobid.Legacy("photos"), history.ShowAll, 10)
		return err == nil && len(runs) >= 1
	}, "the start-up run never recorded anything")

	if _, err := os.Stat(filepath.Join(right, "a.txt")); err != nil {
		t.Fatalf("the start-up run recorded a run but did not copy the file: %v", err)
	}
	runs, err := hist.Recent(context.Background(), jobid.Legacy("photos"), history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 1 {
		t.Fatalf("expected exactly one run at start, got %d", len(runs))
	}

	r.Reload(cfg)

	// Long enough for a second start-up run to be recorded.
	time.Sleep(2 * time.Second)

	runs, err = hist.Recent(context.Background(), jobid.Legacy("photos"), history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 1 {
		t.Fatalf("a reload started the job again: %d runs, expected 1", len(runs))
	}

	stop()
	if err := <-served; err != nil {
		t.Fatalf("serve: %v", err)
	}
}

// Saving anything in the interface reloads the configuration, and a run that
// was already going must carry on through it.
func TestAReloadLeavesRunningJobsAlone(t *testing.T) {
	pause := "sleep 3"
	if runtime.GOOS == "windows" {
		pause = "ping -n 4 127.0.0.1 > nul"
	}
	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(
			`{"jobs":[`+
				`{"name":"first","left":"%s","right":"%s","state":"%s","quietPeriod":"0s","runAtStart":true,"before":"%s"},`+
				`{"name":"second","left":"%s","right":"%s","state":"%s","quietPeriod":"0s","runAtStart":true}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "first.db")), pause,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "second.db")))
	})

	r := daemon.New(cfg, hist, nil)
	events, unsubscribe := r.Subscribe()
	defer unsubscribe()
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	served := make(chan error, 1)
	go func() { served <- r.Serve(ctx) }()

	for ev := range events {
		if ev.Job == "first" && ev.Phase == "started" {
			break
		}
	}
	r.Reload(cfg)

	waitFor(t, func() bool {
		runs, err := hist.Recent(context.Background(), "", history.ShowAll, 10)
		return err == nil && len(runs) >= 2
	}, "the start-up runs did not both finish after a reload")

	runs, err := hist.Recent(context.Background(), "", history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	for _, run := range runs {
		if run.Failed() {
			t.Errorf("%s failed because the configuration was saved while it ran: %s", run.Job, run.Err)
		}
	}

	stop()
	if err := <-served; err != nil {
		t.Fatalf("serve: %v", err)
	}
}

func TestADisabledJobDoesNotRunAtStart(t *testing.T) {
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(
			`{"jobs":[{"name":"photos","left":"%s","right":"%s","state":"%s","quietPeriod":"0s","runAtStart":true,"disabled":true}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "photos.db")))
	})
	if err := os.WriteFile(filepath.Join(left, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	r := daemon.New(cfg, hist, nil)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()

	served := make(chan error, 1)
	go func() { served <- r.Serve(ctx) }()

	// Long enough that a start-up run would have happened.
	time.Sleep(2 * time.Second)

	if _, err := os.Stat(filepath.Join(right, "a.txt")); err == nil {
		t.Fatal("a disabled job synced at start")
	}
	runs, err := hist.Recent(context.Background(), jobid.Legacy("photos"), history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 0 {
		t.Fatalf("a disabled job recorded %d runs at start", len(runs))
	}

	stop()
	if err := <-served; err != nil {
		t.Fatalf("serve: %v", err)
	}
}

// waitFor polls for a condition for up to thirty seconds, which a slow CI
// runner needs for two first runs.
func waitFor(t *testing.T, ok func() bool, complaint string) {
	t.Helper()
	deadline := time.Now().Add(30 * time.Second)
	for time.Now().Before(deadline) {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatal(complaint)
}

// Jobs created in the interface get a state path of "state/<name>.db", and
// SQLite does not create a missing folder.
func TestAJobWhoseStateFolderDoesNotExistStillRuns(t *testing.T) {
	var stateDir string
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		stateDir = filepath.Join(dir, "state")
		return fmt.Sprintf(`{"jobs":[{"name":"photos","left":"%s","right":"%s","state":"state/photos.db","quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right))
	})
	if _, err := os.Stat(stateDir); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("the test needs the state folder to be missing, but Stat said: %v", err)
	}

	if err := os.WriteFile(filepath.Join(left, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	r := daemon.New(cfg, hist, nil)
	rec, err := r.Run(context.Background(), "photos")
	if err != nil {
		t.Fatalf("a job whose state folder does not exist yet could not run: %v", err)
	}
	if rec.Copied != 1 {
		t.Fatalf("expected one file copied, got %d", rec.Copied)
	}
	if _, err := os.Stat(filepath.Join(right, "a.txt")); err != nil {
		t.Fatalf("the file did not arrive: %v", err)
	}
	if _, err := os.Stat(filepath.Join(stateDir, "photos.db")); err != nil {
		t.Fatalf("the state database was not left where the job asked for it: %v", err)
	}
}

// The apply package's tests call discard directly; this checks that the job's
// setting actually reaches it.
func TestATrashlessJobDeletesOutrightAndLeavesNoReservedFolder(t *testing.T) {
	for _, tc := range []struct {
		name      string
		noTrash   string
		wantMeta  bool
		complaint string
	}{
		{"with a trash", "", true, "a job that kept its trash left no reserved folder, so the deletion did not go through the trash at all"},
		{"without one", `,"noTrash":true`, false, "a job configured for no trash created the reserved folder anyway"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
				return fmt.Sprintf(`{"jobs":[{"name":"photos","left":"%s","right":"%s","state":"%s","quietPeriod":"0s"%s}]}`,
					jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "photos.db")), tc.noTrash)
			})

			// Two files, so removing one does not leave an empty side, which
			// trips the brake for an unmounted volume.
			for _, name := range []string{"a.txt", "stays.txt"} {
				if err := os.WriteFile(filepath.Join(left, name), []byte("hello"), 0o644); err != nil {
					t.Fatalf("write: %v", err)
				}
			}

			r := daemon.New(cfg, hist, nil)
			// The first run's record makes the second one a deletion.
			if _, err := r.Run(context.Background(), "photos"); err != nil {
				t.Fatalf("first run: %v", err)
			}
			if _, err := os.Stat(filepath.Join(right, "a.txt")); err != nil {
				t.Fatalf("the file did not arrive: %v", err)
			}

			if err := os.Remove(filepath.Join(left, "a.txt")); err != nil {
				t.Fatalf("remove: %v", err)
			}
			rec, err := r.Run(context.Background(), "photos")
			if err != nil {
				t.Fatalf("second run: %v", err)
			}
			if rec.Trashed != 1 {
				t.Fatalf("expected the deletion to be counted once, got %d", rec.Trashed)
			}
			if _, err := os.Stat(filepath.Join(right, "a.txt")); !os.IsNotExist(err) {
				t.Fatalf("the file is still on the right: %v", err)
			}

			_, err = os.Stat(filepath.Join(right, ".arrowloop"))
			if tc.wantMeta && os.IsNotExist(err) {
				t.Fatal(tc.complaint)
			}
			if !tc.wantMeta && err == nil {
				t.Fatal(tc.complaint)
			}
		})
	}
}

// An automatic run checks for room first, and that check proves each side
// writable with a probe file.
func TestATrashlessJobRunAutomaticallyLeavesNoReservedFolder(t *testing.T) {
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"photos","left":"%s","right":"%s","state":"%s","quietPeriod":"0s","noTrash":true}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "photos.db")))
	})
	if err := os.WriteFile(filepath.Join(left, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	r := daemon.New(cfg, hist, nil)
	if _, err := r.RunAutomatically(context.Background(), "photos"); err != nil {
		t.Fatalf("run: %v", err)
	}
	if _, err := os.Stat(filepath.Join(right, "a.txt")); err != nil {
		t.Fatalf("the file did not reach the right: %v", err)
	}
	for _, side := range []string{left, right} {
		if _, err := os.Stat(filepath.Join(side, ".arrowloop")); err == nil {
			t.Errorf("a job configured for no trash left the reserved folder in %s", side)
		}
	}
}

// Both halves are asserted: a missing file alone could mean no run happened,
// and a recorded run alone could mean it copied everything.
func TestAReportOnlyJobPlansOnTheClockAndMovesNothing(t *testing.T) {
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"watchonly","left":"%s","right":"%s","state":"%s","quietPeriod":"0s","reportOnly":true}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "w.db")))
	})
	if err := os.WriteFile(filepath.Join(left, "a.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}

	r := daemon.New(cfg, hist, nil)
	if _, err := r.RunAutomatically(context.Background(), "watchonly"); err != nil {
		t.Fatalf("automatic run: %v", err)
	}
	if _, err := os.Stat(filepath.Join(right, "a.txt")); !os.IsNotExist(err) {
		t.Fatalf("a report-only job copied the file: %v", err)
	}
	runs, err := hist.Recent(context.Background(), jobid.Legacy("watchonly"), history.ShowAll, 10)
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	if len(runs) != 1 || runs[0].Failed() {
		t.Fatalf("expected one clean run to be recorded, got %+v", runs)
	}
	if runs[0].Copied != 0 {
		t.Fatalf("a report-only run counted %d copies", runs[0].Copied)
	}

	// Nothing was recorded as done, so the next turn finds the same work.
	if _, err := r.RunAutomatically(context.Background(), "watchonly"); err != nil {
		t.Fatalf("second automatic run: %v", err)
	}
	if _, err := os.Stat(filepath.Join(right, "a.txt")); !os.IsNotExist(err) {
		t.Fatal("the second automatic run copied the file")
	}

	// A run started by hand applies.
	if _, err := r.Run(context.Background(), "watchonly"); err != nil {
		t.Fatalf("hand-started run: %v", err)
	}
	if _, err := os.Stat(filepath.Join(right, "a.txt")); err != nil {
		t.Fatalf("a hand-started run on a report-only job did not copy: %v", err)
	}
}

// The file log leaves out the lines a run writes about its connection, by the
// kind the engine gives them.
func TestTheFileLogKnowsTheKindOfAConnectionLine(t *testing.T) {
	if apply.KindConnection != history.ConnectionKind {
		t.Errorf("the engine writes %q and the file log leaves out %q", apply.KindConnection, history.ConnectionKind)
	}
}

func TestARunLogsHowItListedAndComparedBeforeWhatItDid(t *testing.T) {
	cfg, hist, left, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"photos","left":"%s","right":"%s","state":"%s","quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "photos.db")))
	})
	for _, name := range []string{"a.txt", "b.txt"} {
		if err := os.WriteFile(filepath.Join(left, name), []byte(name), 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
	}

	if _, err := daemon.New(cfg, hist, nil).Run(context.Background(), "photos"); err != nil {
		t.Fatalf("run: %v", err)
	}
	runs, err := hist.Recent(context.Background(), jobid.Legacy("photos"), history.ShowAll, 1)
	if err != nil || len(runs) != 1 {
		t.Fatalf("history: %v, %+v", err, runs)
	}
	lines, err := hist.Entries(context.Background(), runs[0].ID)
	if err != nil {
		t.Fatalf("entries: %v", err)
	}
	var got []string
	for _, e := range lines {
		got = append(got, strings.Join(strings.Fields(e.Kind+" "+e.Side+" "+e.Code+" "+e.Vars["files"]+" "+e.Path), " "))
	}
	// The files are copied side by side, so they may land in either order.
	if len(got) > 4 {
		slices.Sort(got[4:])
	}
	want := []string{
		"list left listed 2",
		"list right listed 0",
		"compare comparing 2",
		"compare compared",
		"copy right a.txt",
		"copy right b.txt",
	}
	if strings.Join(got, "\n") != strings.Join(want, "\n") {
		t.Errorf("the run log reads\n%s\nwant\n%s", strings.Join(got, "\n"), strings.Join(want, "\n"))
	}
}

func attach(t *testing.T, drives ...string) {
	t.Helper()
	was := volume.Candidates
	t.Cleanup(func() { volume.Candidates = was })
	volume.Candidates = func() []string { return drives }
}

// What a drive's identity stands for is only known when the run starts.
func TestAJobWhoseSidesMeetOnADriveDoesNotRun(t *testing.T) {
	for name, c := range map[string]struct{ right, want string }{
		"one folder":                     {"photos", "snake eating its own tail"},
		"a folder inside the other":      {"photos/copy", "inside the other side"},
		"two folders beside one another": {"copy", ""},
	} {
		t.Run(name, func(t *testing.T) {
			drive := t.TempDir()
			marker, err := volume.Mark(drive, "Backup drive")
			if err != nil {
				t.Fatal(err)
			}
			photo := filepath.Join(drive, "photos", "a.jpg")
			if err := os.MkdirAll(filepath.Join(drive, filepath.FromSlash(c.right)), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.MkdirAll(filepath.Dir(photo), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(photo, []byte("a"), 0o644); err != nil {
				t.Fatal(err)
			}
			cfg, hist, _, _ := fixture(t, func(_, _, _ string) string {
				return fmt.Sprintf(`{"jobs":[{"name":"photos","left":"volume:%s/photos","right":"%s","direction":"leftToRight","mode":"move","state":"state/photos.db","quietPeriod":"0s"}]}`,
					marker.ID, jsonPath(filepath.Join(drive, filepath.FromSlash(c.right))))
			})
			attach(t, drive)

			_, err = daemon.New(cfg, hist, nil).Run(context.Background(), "photos")
			if c.want == "" && err != nil || c.want != "" && (err == nil || !strings.Contains(err.Error(), c.want)) {
				t.Errorf("run: %v, want %q", err, c.want)
			}
			if _, err := os.Stat(photo); c.want != "" && err != nil {
				t.Errorf("the only copy is gone: %v", err)
			}
		})
	}
}

func TestAJobOnADriveThatIsThereTwiceFailsAndNamesBoth(t *testing.T) {
	first, second := t.TempDir(), t.TempDir()
	marker, err := volume.Mark(first, "Backup drive")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.CopyFS(second, os.DirFS(first)); err != nil {
		t.Fatal(err)
	}
	cfg, hist, _, _ := fixture(t, func(_, left, _ string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"photos","left":"%s","right":"volume:%s/photos","state":"state/photos.db"}]}`, jsonPath(left), marker.ID)
	})
	attach(t, first, second)

	_, err = daemon.New(cfg, hist, nil).Run(context.Background(), "photos")
	if err == nil || errors.Is(err, daemon.ErrVolumeMissing) || !strings.Contains(err.Error(), first) || !strings.Contains(err.Error(), second) {
		t.Errorf("run: %v, want a failure that names both drives", err)
	}
}
