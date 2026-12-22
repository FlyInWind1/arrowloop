package daemon

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// runnerFor is a job whose left side holds a.txt, written just now, and waits
// quiet for a file to settle.
func runnerFor(t *testing.T, quiet string) (*Runner, string) {
	t.Helper()
	root := t.TempDir()
	left := filepath.Join(root, "left")
	right := filepath.Join(root, "right")
	for _, d := range []string{left, right} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
	}
	if err := os.WriteFile(filepath.Join(left, "a.txt"), []byte("a"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	hist, err := history.Open(context.Background(), filepath.Join(root, "history.db"))
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	t.Cleanup(func() { hist.Close() })
	cfg := &job.Config{
		Jobs:         []job.Job{{Name: "test", Left: left, Right: right, State: filepath.Join(root, "state.db"), QuietPeriod: quiet}},
		ParallelJobs: 1,
	}
	return New(cfg, hist, func(string, ...any) {}), left
}

// runnerWithASettlingFile is a job whose one file is still being written, so
// every run leaves it for later.
func runnerWithASettlingFile(t *testing.T) *Runner {
	t.Helper()
	r, _ := runnerFor(t, "1h")
	return r
}

// runnerWithALink is a job whose left side also holds a symlink, which no run
// will ever carry.
func runnerWithALink(t *testing.T) *Runner {
	t.Helper()
	r, left := runnerFor(t, "0s")
	if err := os.Symlink(filepath.Join(left, "a.txt"), filepath.Join(left, "link.txt")); err != nil {
		t.Skipf("this system does not let the test create a symlink: %v", err)
	}
	return r
}

func TestAFileLeftForLaterOnceDoesNotFailTheRun(t *testing.T) {
	rec, err := runnerWithASettlingFile(t).Run(context.Background(), "test")
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	if rec.Skipped != 1 || rec.Failed() {
		t.Fatalf("run %+v, want one file left for later and no failure", rec)
	}
}

// leftBefore records a run of the job that long ago, which left paths for
// later.
func leftBefore(t *testing.T, r *Runner, ago time.Duration, paths ...string) {
	t.Helper()
	j := r.config().Jobs[0]
	var entries []history.Entry
	for _, p := range paths {
		entries = append(entries, history.Entry{Kind: "skip", Path: p})
	}
	at := time.Now().Add(-ago)
	if err := r.hist.Record(context.Background(), history.Run{Job: j.Name, JobID: j.Key(), Started: at, Finished: at}, entries); err != nil {
		t.Fatalf("record: %v", err)
	}
}

func TestAFileStillBeingWrittenDoesNotFailTheRunsOfItsFirstHour(t *testing.T) {
	r := runnerWithASettlingFile(t)
	leftBefore(t, r, 50*time.Minute, "a.txt")
	for run := 1; run <= 2; run++ {
		rec, err := r.Run(context.Background(), "test")
		if err != nil || rec.Failed() || rec.Skipped != 1 {
			t.Fatalf("run %d: %+v with error %v, want the file left for later and no failure", run, rec, err)
		}
	}
}

func TestAFileStillBeingWrittenAfterAnHourFailsTheRun(t *testing.T) {
	r := runnerWithASettlingFile(t)
	leftBefore(t, r, 61*time.Minute, "a.txt")
	leftBefore(t, r, 30*time.Minute, "a.txt")
	rec, err := r.Run(context.Background(), "test")
	if err == nil || !rec.Failed() {
		t.Fatalf("run %+v with error %v, want it failed", rec, err)
	}
	if f := failure.Of(rec.Err); f == nil || f.Code != failure.LeftTwice {
		t.Fatalf("failure %+v from %q, want %s", f, rec.Err, failure.LeftTwice)
	}
}

func TestAFileThatSettledInBetweenStartsItsHourAnew(t *testing.T) {
	r := runnerWithASettlingFile(t)
	leftBefore(t, r, 2*time.Hour, "a.txt")
	leftBefore(t, r, 40*time.Minute)
	leftBefore(t, r, 20*time.Minute, "a.txt")
	rec, err := r.Run(context.Background(), "test")
	if err != nil || rec.Failed() {
		t.Fatalf("run %+v with error %v, want no failure", rec, err)
	}
}

func TestAFileLeftForAnotherReasonFailsTheSecondRunRightAway(t *testing.T) {
	r := runnerWithASettlingFile(t)
	leftBefore(t, r, time.Minute, "big.iso", "a.txt")
	skipped := []plan.Skip{
		copyFailed("big.iso", "no space left on device"),
		{Path: "a.txt", Reason: plan.Because("settling", "side", "left")},
	}
	_, twice := r.leftAgain(context.Background(), r.config().Jobs[0], skipped)
	if twice == nil || len(twice.Files) != 1 || twice.Files[0].Path != "big.iso" {
		t.Fatalf("the run names %+v, want big.iso alone", twice)
	}
}

func TestTheFailedRunNamesTheFileWithItsReasonsCode(t *testing.T) {
	r := runnerWithASettlingFile(t)
	leftBefore(t, r, 2*time.Hour, "a.txt")
	rec, _ := r.Run(context.Background(), "test")
	if rec.Twice == nil || len(rec.Twice.Files) != 1 || rec.Twice.More != 0 {
		t.Fatalf("the run names %+v, want the one file", rec.Twice)
	}
	got := rec.Twice.Files[0]
	if got.Path != "a.txt" || got.Code != "settling" || got.Vars["side"] != "left" {
		t.Errorf("the file is named as %+v, want its reason's code and values", got)
	}
}

func TestALinkLeftAloneInEveryRunNeverFailsTheJob(t *testing.T) {
	r := runnerWithALink(t)
	for run := 1; run <= 3; run++ {
		rec, err := r.Run(context.Background(), "test")
		if err != nil || rec.Failed() {
			t.Fatalf("run %d: %+v with error %v, want no failure", run, rec, err)
		}
		if rec.Skipped != 1 {
			t.Fatalf("run %d left %d alone, want the link still listed", run, rec.Skipped)
		}
	}
}

// afterARunThatLeft is a runner whose job's last run left paths for later,
// with the job switched to ignore files it has no permission for or not.
func afterARunThatLeft(t *testing.T, ignoreDenied bool, paths ...string) (*Runner, job.Job) {
	t.Helper()
	root := t.TempDir()
	hist, err := history.Open(context.Background(), filepath.Join(root, "history.db"))
	if err != nil {
		t.Fatalf("history: %v", err)
	}
	t.Cleanup(func() { hist.Close() })
	j := job.Job{ID: "j1", Name: "test", Left: filepath.Join(root, "left"), Right: filepath.Join(root, "right"), IgnoreDenied: ignoreDenied}
	r := New(&job.Config{Jobs: []job.Job{j}, ParallelJobs: 1}, hist, func(string, ...any) {})
	leftBefore(t, r, time.Hour, paths...)
	return r, j
}

func copyFailed(path, err string) plan.Skip {
	return plan.Skip{Path: path, Reason: plan.Because("stepFailed", "what", "copy", "error", err)}
}

const deniedRead = `failed to open source object: open /home/me/tor: permission denied`

func TestAFileWithoutPermissionLeftTwiceFailsTheRunByDefault(t *testing.T) {
	r, j := afterARunThatLeft(t, false, "tor")
	again, twice := r.leftAgain(context.Background(), j, []plan.Skip{copyFailed("tor", deniedRead)})
	if f := failure.Of(again); f == nil || f.Code != failure.LeftTwice || twice == nil {
		t.Fatalf("got %q with %+v, want the run failed for leaving tor twice", again, twice)
	}
}

func TestAJobIgnoringDeniedFilesDoesNotFailOverOne(t *testing.T) {
	r, j := afterARunThatLeft(t, true, "tor", "locked.docx")
	skipped := []plan.Skip{
		copyFailed("tor", deniedRead),
		copyFailed("locked.docx", `open C:\Users\me\locked.docx: Access is denied.`),
	}
	if again, twice := r.leftAgain(context.Background(), j, skipped); again != "" || twice != nil {
		t.Fatalf("got %q with %+v, want no failure", again, twice)
	}
}

func TestAJobIgnoringDeniedFilesKnowsADenialInAnyLanguage(t *testing.T) {
	r, j := afterARunThatLeft(t, true, "tor")
	s := plan.Skip{Path: "tor", Reason: plan.Because("stepFailed", "what", "copy",
		"error", `open D:\Fotos\tor: Zugriff verweigert`, "failure", failure.PermissionDenied)}
	if again, twice := r.leftAgain(context.Background(), j, []plan.Skip{s}); again != "" || twice != nil {
		t.Fatalf("got %q with %+v, want no failure", again, twice)
	}
}

func TestAJobIgnoringDeniedFilesStillFailsOverAnyOtherReason(t *testing.T) {
	cases := map[string]plan.Skip{
		"another error": copyFailed("big.iso", "write /mnt/backup/big.iso: no space left on device"),
		// An SSH key the server refused is a sign-in problem, not a file's.
		"a refused key": copyFailed("notes.txt", "sftp: exit status 255: me@nas: Permission denied (publickey)."),
		"a folder gone": {Path: "old", Reason: plan.Because("vanished", "side", "left")},
	}
	for name, s := range cases {
		t.Run(name, func(t *testing.T) {
			r, j := afterARunThatLeft(t, true, s.Path)
			again, twice := r.leftAgain(context.Background(), j, []plan.Skip{s})
			if f := failure.Of(again); f == nil || f.Code != failure.LeftTwice || twice == nil {
				t.Fatalf("got %q with %+v, want the run failed for leaving %s twice", again, twice, s.Path)
			}
		})
	}
}

func TestAJobIgnoringDeniedFilesDoesNotFailOverAFolderItMayNotRead(t *testing.T) {
	r, j := afterARunThatLeft(t, true, "Android/media/com.whatsapp")
	skipped := []plan.Skip{{Path: "Android/media/com.whatsapp", Reason: plan.Because("unreadable", "side", "left")}}
	if again, twice := r.leftAgain(context.Background(), j, skipped); again != "" || twice != nil {
		t.Fatalf("got %q with %+v, want no failure", again, twice)
	}
}

func TestOnlyTheFilesWithAnotherReasonAreNamed(t *testing.T) {
	r, j := afterARunThatLeft(t, true, "tor", "big.iso")
	skipped := []plan.Skip{copyFailed("tor", deniedRead), copyFailed("big.iso", "no space left on device")}
	_, twice := r.leftAgain(context.Background(), j, skipped)
	if twice == nil || len(twice.Files) != 1 || twice.Files[0].Path != "big.iso" {
		t.Fatalf("the run names %+v, want big.iso alone", twice)
	}
}

const hiddenRead = `failed to open source object: open /storage/1234-ABCD/Android/data/.nomedia: no such file or directory`

// A card lists the files directly inside Android/data and Android/obb and then
// reports them missing when they are opened.
func TestAJobIgnoringDeniedFilesDoesNotFailOverFilesTheSourceListsButWillNotOpen(t *testing.T) {
	r, j := afterARunThatLeft(t, true, "Android/data/.nomedia", "Android/obb/.nomedia")
	skipped := []plan.Skip{
		copyFailed("Android/data/.nomedia", hiddenRead),
		copyFailed("Android/obb/.nomedia", `failed to open source object: open /storage/1234-ABCD/Android/obb/.nomedia: no such file or directory`),
	}
	if again, twice := r.leftAgain(context.Background(), j, skipped); again != "" || twice != nil {
		t.Fatalf("got %q with %+v, want no failure", again, twice)
	}
}

func TestTheRunSaysWhenIgnoringDeniedFilesWouldLetThemPass(t *testing.T) {
	for _, reason := range []string{deniedRead, hiddenRead} {
		r, j := afterARunThatLeft(t, false, "tor")
		_, twice := r.leftAgain(context.Background(), j, []plan.Skip{copyFailed("tor", reason)})
		if twice == nil || !twice.Denied {
			t.Fatalf("the run names %+v for %q, want it to say the option would help", twice, reason)
		}
	}
}

func TestTheRunDoesNotPointToIgnoringDeniedFilesForAnotherReason(t *testing.T) {
	r, j := afterARunThatLeft(t, false, "big.iso")
	_, twice := r.leftAgain(context.Background(), j, []plan.Skip{copyFailed("big.iso", "write /mnt/backup/big.iso: no space left on device")})
	if twice == nil || twice.Denied {
		t.Fatalf("the run names %+v, want no word of the option", twice)
	}
}

func TestAJobIgnoringDeniedFilesIsNotToldToSwitchItOn(t *testing.T) {
	r, j := afterARunThatLeft(t, true, "tor", "big.iso")
	skipped := []plan.Skip{copyFailed("tor", deniedRead), copyFailed("big.iso", "no space left on device")}
	_, twice := r.leftAgain(context.Background(), j, skipped)
	if twice == nil || twice.Denied {
		t.Fatalf("the run names %+v, want big.iso without a word of the option", twice)
	}
}
