package daemon_test

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/joblock"
)

func TestAWakeUpNamesWhatEachDueJobCameTo(t *testing.T) {
	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[
			{"name":"photos","left":"%s","right":"%s","state":"%s","schedule":"0 3 * * *","quietPeriod":"0s"},
			{"name":"held","left":"%s","right":"%s","state":"%s","schedule":"0 3 * * *","quietPeriod":"0s"},
			{"name":"by hand","left":"%s","right":"%s","state":"%s","quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "photos.db")),
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "held.db")),
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "hand.db")))
	})
	j, _ := cfg.Find("held")
	release, _, err := joblock.Take(filepath.Dir(j.State), j.Key())
	if err != nil {
		t.Fatal(err)
	}
	defer release()

	due := daemon.New(cfg, hist, nil).RunDue(context.Background())

	came := map[string]daemon.Outcome{}
	for _, o := range due.Jobs {
		came[o.Job] = o
	}
	if len(due.Jobs) != 2 || len(came) != 2 {
		t.Fatalf("got %+v, want the two scheduled jobs once each", due.Jobs)
	}
	if got := came["photos"]; got.Err != nil || got.Run.Started.IsZero() {
		t.Errorf("photos came to %+v, want a recorded run", got)
	}
	if got := came["held"]; !errors.Is(got.Err, daemon.ErrRunningElsewhere) {
		t.Errorf("held came to %+v, want ErrRunningElsewhere", got)
	}
	if due.Held != 1 || due.Failed != 0 {
		t.Errorf("held %d, failed %d, want 1 and 0", due.Held, due.Failed)
	}
}

// failingDue is a wake-up's runner with one due job whose run fails, and a
// condition that lets the run start, which asks it twice, and then answers with
// after.
func failingDue(t *testing.T, after error) *daemon.Runner {
	t.Helper()
	cfg, hist, _, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"photos","left":"%s","right":"%s","state":"%s","schedule":"0 3 * * *","quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "photos.db")))
	})
	// A file where the folder should be fails the run.
	if err := os.Remove(right); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(right, []byte("in the way"), 0o644); err != nil {
		t.Fatal(err)
	}
	r := daemon.New(cfg, hist, nil)
	asked := 0
	r.SetCondition(func(context.Context, job.Job) error {
		asked++
		if asked <= 2 {
			return nil
		}
		return after
	})
	return r
}

// A phone switched to flight mode while a job ran has nothing to tell anyone
// in the morning; the job is still owed and runs once the network is back.
func TestARunThatLostTheNetworkIsNoFailureOfTheWakeUp(t *testing.T) {
	due := failingDue(t, fmt.Errorf("%w", job.ErrNoNetwork)).RunDue(context.Background())

	if due.Failed != 0 || due.Held != 1 || due.Reason != "" {
		t.Errorf("held %d, failed %d, reason %q, want the run counted as held", due.Held, due.Failed, due.Reason)
	}
}

func TestARunThatFailedWithTheNetworkThereIsAFailure(t *testing.T) {
	for name, after := range map[string]error{
		"the network is there":    nil,
		"another condition holds": errors.New("this phone is not charging"),
	} {
		t.Run(name, func(t *testing.T) {
			due := failingDue(t, after).RunDue(context.Background())
			if due.Failed != 1 || due.Reason == "" {
				t.Errorf("failed %d, reason %q, want the failure told", due.Failed, due.Reason)
			}
		})
	}
}

func TestAWakeUpRunsTheChainBeforeThePhoneSleeps(t *testing.T) {
	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[
			{"name":"ssd","left":"%s","right":"%s","state":"%s","schedule":"0 3 * * *","quietPeriod":"0s","then":"cloud"},
			{"name":"cloud","left":"%s","right":"%s","state":"%s","quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "ssd.db")),
			jsonPath(right), jsonPath(left), jsonPath(filepath.Join(dir, "cloud.db")))
	})

	due := daemon.New(cfg, hist, nil).RunDue(context.Background())

	var ran []string
	for _, o := range due.Jobs {
		ran = append(ran, o.Job)
	}
	if len(ran) != 2 || ran[0] != "ssd" || ran[1] != "cloud" {
		t.Fatalf("the wake-up ran %v, want ssd and then cloud", ran)
	}
	if due.Ran != 2 {
		t.Errorf("the wake-up counted %d runs, want 2", due.Ran)
	}
}

// A phone runs no watcher while the app is closed, so Android's word that its
// media changed has to run the watching jobs whatever their schedule says.
func TestAChangeRunsTheWatchingJobsBeforeTheirTurn(t *testing.T) {
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[
			{"name":"camera","left":"%s","right":"%s","state":"%s","direction":"leftToRight","schedule":"0 * * * *","watch":true,"quietPeriod":"0s"},
			{"name":"nightly","left":"%s","right":"%s","state":"%s","direction":"leftToRight","schedule":"0 3 * * *","quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "camera.db")),
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "nightly.db")))
	})
	r := daemon.New(cfg, hist, nil)
	r.RunDue(context.Background())
	if err := os.WriteFile(filepath.Join(left, "IMG_2.jpg"), []byte("new photo"), 0o644); err != nil {
		t.Fatal(err)
	}

	if due := r.RunDue(context.Background()); due.Ran != 0 {
		t.Fatalf("a wake-up by the clock ran %+v, want nothing before the next turn", due.Jobs)
	}
	due := r.RunChanged(context.Background(), daemon.Change{})

	if len(due.Jobs) != 1 || due.Jobs[0].Job != "camera" || due.Jobs[0].Err != nil {
		t.Fatalf("a change ran %+v, want camera alone", due.Jobs)
	}
	if _, err := os.Stat(filepath.Join(right, "IMG_2.jpg")); err != nil {
		t.Errorf("the new photo did not arrive: %v", err)
	}
}

// phoneFolders is a runner with two watching jobs, one for the camera and one
// for screenshots, each copying its own folder of the phone away, and both
// run once. It returns the two phone folders.
func phoneFolders(t *testing.T) (r *daemon.Runner, camera, screens string) {
	t.Helper()
	return phoneFoldersQuietFor(t, "0s")
}

// phoneFoldersQuietFor is phoneFolders with jobs that leave a file younger
// than quiet for later.
func phoneFoldersQuietFor(t *testing.T, quiet string) (r *daemon.Runner, camera, screens string) {
	t.Helper()
	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		camera, screens = filepath.Join(left, "DCIM"), filepath.Join(left, "Pictures")
		for _, d := range []string{filepath.Join(camera, "Camera"), screens, filepath.Join(right, "camera"), filepath.Join(right, "screens")} {
			if err := os.MkdirAll(d, 0o755); err != nil {
				t.Fatal(err)
			}
		}
		return fmt.Sprintf(`{"jobs":[
			{"name":"camera","left":"%s","right":"%s","state":"%s","direction":"leftToRight","schedule":"0 * * * *","watch":true,"quietPeriod":"%s"},
			{"name":"screens","left":"%s","right":"%s","state":"%s","direction":"leftToRight","schedule":"0 * * * *","watch":true,"quietPeriod":"%s"}]}`,
			jsonPath(camera), jsonPath(filepath.Join(right, "camera")), jsonPath(filepath.Join(dir, "camera.db")), quiet,
			jsonPath(screens), jsonPath(filepath.Join(right, "screens")), jsonPath(filepath.Join(dir, "screens.db")), quiet)
	})
	old := filepath.Join(camera, "Camera", "IMG_1.jpg")
	if err := os.WriteFile(old, []byte("old photo"), 0o644); err != nil {
		t.Fatal(err)
	}
	then := time.Now().Add(-2 * time.Hour)
	if err := os.Chtimes(old, then, then); err != nil {
		t.Fatal(err)
	}
	r = daemon.New(cfg, hist, nil)
	if due := r.RunDue(context.Background()); due.Ran != 2 || due.Failed != 0 {
		t.Fatalf("the first wake-up ran %+v, want both jobs", due.Jobs)
	}
	return r, camera, screens
}

func ranJobs(due daemon.Due) []string {
	var ran []string
	for _, o := range due.Jobs {
		ran = append(ran, o.Job)
	}
	return ran
}

// Android tells which photo changed, so only the job whose folder holds it
// has anything to do.
func TestAChangeToAFileRunsOnlyTheJobWhoseFolderHoldsIt(t *testing.T) {
	r, camera, _ := phoneFolders(t)
	photo := filepath.Join(camera, "Camera", "IMG_2.jpg")
	if err := os.WriteFile(photo, []byte("new photo"), 0o644); err != nil {
		t.Fatal(err)
	}

	due := r.RunChanged(context.Background(), daemon.Change{Paths: []string{photo}})

	if ran := ranJobs(due); len(ran) != 1 || ran[0] != "camera" {
		t.Fatalf("a new photo in the camera folder ran %v, want camera alone", ran)
	}
}

func TestAChangedPathMatchesItsFolderHoweverItIsWritten(t *testing.T) {
	for name, path := range map[string]func(camera string) string{
		"with a trailing slash": func(camera string) string { return camera + string(filepath.Separator) },
		"in other case":         func(camera string) string { return filepath.Join(filepath.Dir(camera), "dcim", "Camera", "IMG_1.jpg") },
		"with dots":             func(camera string) string { return filepath.Join(camera, "Camera", "..", "Camera", ".", "IMG_1.jpg") },
	} {
		t.Run(name, func(t *testing.T) {
			r, camera, _ := phoneFolders(t)

			due := r.RunChanged(context.Background(), daemon.Change{Paths: []string{path(camera)}})

			if ran := ranJobs(due); len(ran) != 1 || ran[0] != "camera" {
				t.Fatalf("a change at %s ran %v, want camera alone", path(camera), ran)
			}
		})
	}
}

func TestAChangeOutsideEveryWatchedFolderRunsNoJob(t *testing.T) {
	r, camera, _ := phoneFolders(t)
	for _, elsewhere := range []string{
		filepath.Join(filepath.Dir(camera), "Download", "IMG_3.jpg"),
		// A sibling whose name starts like the watched folder.
		camera + "2" + string(filepath.Separator) + "IMG_3.jpg",
	} {
		if due := r.RunChanged(context.Background(), daemon.Change{Paths: []string{elsewhere}}); due.Ran != 0 {
			t.Errorf("a change at %s ran %v, want nothing", elsewhere, ranJobs(due))
		}
	}
}

func TestAChangeRunsAJobWhosePhoneFolderIsItsRightSide(t *testing.T) {
	cfg, hist, _, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"restore","left":"%s","right":"%s","state":"%s","direction":"leftToRight","schedule":"0 * * * *","watch":true,"quietPeriod":"0s"}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "restore.db")))
	})
	r := daemon.New(cfg, hist, nil)
	r.RunDue(context.Background())

	due := r.RunChanged(context.Background(), daemon.Change{Paths: []string{filepath.Join(right, "IMG_1.jpg")}})

	if ran := ranJobs(due); len(ran) != 1 || ran[0] != "restore" {
		t.Fatalf("a change on the right side ran %v, want restore", ran)
	}
}

// age sets every folder under root back to an hour ago, as if nothing had
// touched them since the last run. A file system whose times run ahead of the
// clock would otherwise leave them newer than that run.
func age(t *testing.T, root string) {
	t.Helper()
	then := time.Now().Add(-time.Hour)
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil || !d.IsDir() {
			return err
		}
		return os.Chtimes(p, then, then)
	})
	if err != nil {
		t.Fatal(err)
	}
}

// A deleted photo is gone from Android's media store by the time the phone
// asks it where the photo was, so the phone cannot name the folder.
func TestADeletionThePhoneCannotPlaceRunsOnlyTheJobWhoseFolderChanged(t *testing.T) {
	r, camera, _ := phoneFolders(t)
	// Both sides of the jobs are folders here, and the first run wrote to
	// the far ones.
	age(t, filepath.Dir(filepath.Dir(camera)))
	if err := os.Remove(filepath.Join(camera, "Camera", "IMG_1.jpg")); err != nil {
		t.Fatal(err)
	}

	due := r.RunChanged(context.Background(), daemon.Change{Unresolved: true})

	if ran := ranJobs(due); len(ran) != 1 || ran[0] != "camera" {
		t.Fatalf("a deletion in the camera folder ran %v, want camera alone", ran)
	}
}

func TestAChangeThePhoneCannotPlaceRunsNothingWhereNoFolderChanged(t *testing.T) {
	r, camera, _ := phoneFolders(t)
	age(t, filepath.Dir(filepath.Dir(camera)))

	if due := r.RunChanged(context.Background(), daemon.Change{Unresolved: true}); due.Ran != 0 {
		t.Fatalf("a change in no watched folder ran %v, want nothing", ranJobs(due))
	}
}

// Every run writes into ArrowLoop's own folder on its sides, which is no
// change a later run has to look at.
func TestAJobsOwnRunIsNoChangeThePhoneCannotPlace(t *testing.T) {
	r, camera, _ := phoneFolders(t)
	age(t, filepath.Dir(filepath.Dir(camera)))
	if due := r.RunChanged(context.Background(), daemon.Change{}); due.Ran != 2 || due.Failed != 0 {
		t.Fatalf("the run with nothing to do ran %+v, want both jobs", due.Jobs)
	}

	if due := r.RunChanged(context.Background(), daemon.Change{Unresolved: true}); due.Ran != 0 {
		t.Fatalf("a change in no watched folder after a run ran %v, want nothing", ranJobs(due))
	}
}

// A job that writes to the phone and deletes for good keeps no folder of
// ArrowLoop's there, and its runs must not leave the phone's folder looking
// changed either.
func TestARunWithoutATrashIsNoChangeThePhoneCannotPlace(t *testing.T) {
	var phone string
	cfg, hist, _, _ := fixture(t, func(dir, left, right string) string {
		phone = left
		return fmt.Sprintf(`{"jobs":[{"name":"both","left":"%s","right":"%s","state":"%s","schedule":"0 * * * *","watch":true,"quietPeriod":"0s","noTrash":true}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "both.db")))
	})
	r := daemon.New(cfg, hist, nil)
	r.RunDue(context.Background())
	age(t, filepath.Dir(phone))
	if due := r.RunChanged(context.Background(), daemon.Change{}); due.Ran != 1 || due.Failed != 0 {
		t.Fatalf("the run with nothing to do ran %+v, want the job", due.Jobs)
	}

	if due := r.RunChanged(context.Background(), daemon.Change{Unresolved: true}); due.Ran != 0 {
		t.Fatalf("a change in no watched folder after a run ran %v, want nothing", ranJobs(due))
	}
}

// bothWays is one job that keeps a phone folder and another folder alike, and
// step makes a change on the other side and has the job take it over.
func bothWays(t *testing.T) (r *daemon.Runner, phone string, step func(what string, change func(other string) error)) {
	t.Helper()
	cfg, hist, left, right := fixture(t, func(dir, left, right string) string {
		return fmt.Sprintf(`{"jobs":[{"name":"both","left":"%s","right":"%s","state":"%s","schedule":"0 * * * *","watch":true,"quietPeriod":"0s","brakePercent":100}]}`,
			jsonPath(left), jsonPath(right), jsonPath(filepath.Join(dir, "both.db")))
	})
	r = daemon.New(cfg, hist, nil)
	r.RunDue(context.Background())
	return r, left, func(what string, change func(string) error) {
		t.Helper()
		if err := change(right); err != nil {
			t.Fatal(err)
		}
		age(t, filepath.Dir(left))
		if due := r.RunChanged(context.Background(), daemon.Change{}); due.Ran != 1 || due.Failed != 0 {
			t.Fatalf("the run after %s ran %+v, want the job", what, due.Jobs)
		}
	}
}

// oldFile writes a file that was last changed two hours ago.
func oldFile(path string) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(path, []byte(filepath.Base(path)), 0o644); err != nil {
		return err
	}
	then := time.Now().Add(-2 * time.Hour)
	return os.Chtimes(path, then, then)
}

func TestWhatAJobItselfWroteIsNoChangeThePhoneCannotPlace(t *testing.T) {
	r, phone, step := bothWays(t)
	for _, c := range []struct {
		what   string
		change func(other string) error
	}{
		{"new files", func(other string) error {
			return errors.Join(oldFile(filepath.Join(other, "trip", "IMG_1.jpg")), oldFile(filepath.Join(other, "trip", "IMG_2.jpg")))
		}},
		{"a file moved to another folder", func(other string) error {
			if err := os.Mkdir(filepath.Join(other, "best"), 0o755); err != nil {
				return err
			}
			return os.Rename(filepath.Join(other, "trip", "IMG_1.jpg"), filepath.Join(other, "best", "IMG_1.jpg"))
		}},
		{"a file changed on both sides", func(other string) error {
			return errors.Join(
				os.WriteFile(filepath.Join(phone, "best", "IMG_1.jpg"), []byte("cropped"), 0o644),
				os.WriteFile(filepath.Join(other, "best", "IMG_1.jpg"), []byte("brightened"), 0o644))
		}},
		{"a deleted file", func(other string) error { return os.Remove(filepath.Join(other, "trip", "IMG_2.jpg")) }},
	} {
		step(c.what, c.change)
		if due := r.RunChanged(context.Background(), daemon.Change{Unresolved: true}); due.Ran != 0 {
			t.Errorf("a deletion elsewhere after %s ran %v, want nothing", c.what, ranJobs(due))
		}
	}

	time.Sleep(50 * time.Millisecond)
	if err := os.Remove(filepath.Join(phone, "best", "IMG_1.jpg")); err != nil {
		t.Fatal(err)
	}
	if due := r.RunChanged(context.Background(), daemon.Change{Unresolved: true}); due.Ran != 1 {
		t.Errorf("a deletion in a folder the job wrote to ran %v, want the job", ranJobs(due))
	}
}

// Android tells of a file once it is scanned, also of one a job brought.
func TestAFileTheJobItselfBroughtRunsNothing(t *testing.T) {
	r, phone, step := bothWays(t)
	step("a new file", func(other string) error { return oldFile(filepath.Join(other, "IMG_1.jpg")) })

	due := r.RunChanged(context.Background(), daemon.Change{Paths: []string{filepath.Join(phone, "IMG_1.jpg")}})

	if due.Ran != 0 {
		t.Fatalf("the file the job brought ran %v, want nothing", ranJobs(due))
	}
}

// A file a job leaves out of every run says nothing about a deletion
// elsewhere on the phone.
func TestAFileLeftForLaterDoesNotDrawADeletionElsewhere(t *testing.T) {
	r, camera, screens := phoneFoldersQuietFor(t, "1h")
	if err := os.WriteFile(filepath.Join(screens, "shot.png"), []byte("just taken"), 0o644); err != nil {
		t.Fatal(err)
	}
	r.RunChanged(context.Background(), daemon.Change{Paths: []string{filepath.Join(screens, "shot.png")}})
	age(t, filepath.Dir(filepath.Dir(camera)))
	if err := os.Remove(filepath.Join(camera, "Camera", "IMG_1.jpg")); err != nil {
		t.Fatal(err)
	}

	due := r.RunChanged(context.Background(), daemon.Change{Unresolved: true})

	if ran := ranJobs(due); len(ran) != 1 || ran[0] != "camera" {
		t.Fatalf("a deletion in the camera folder ran %v, want camera alone", ran)
	}
}

// Android tells of a photo more than once, and a photo the job's last run
// already found is no news.
func TestAChangeToAFileTheLastRunFoundRunsNothing(t *testing.T) {
	r, camera, _ := phoneFolders(t)
	age(t, filepath.Dir(filepath.Dir(camera)))
	photo := filepath.Join(camera, "Camera", "IMG_1.jpg")
	then := time.Now().Add(-time.Hour)
	if err := os.Chtimes(photo, then, then); err != nil {
		t.Fatal(err)
	}

	if due := r.RunChanged(context.Background(), daemon.Change{Paths: []string{photo}}); due.Ran != 0 {
		t.Fatalf("a photo the last run found ran %v, want nothing", ranJobs(due))
	}
}

func TestAPhotoMovedInWithAnOldTimeRunsItsJob(t *testing.T) {
	r, camera, _ := phoneFolders(t)
	age(t, filepath.Dir(filepath.Dir(camera)))
	photo := filepath.Join(camera, "Camera", "IMG_0.jpg")
	if err := os.WriteFile(photo, []byte("an old photo"), 0o644); err != nil {
		t.Fatal(err)
	}
	then := time.Now().Add(-48 * time.Hour)
	if err := os.Chtimes(photo, then, then); err != nil {
		t.Fatal(err)
	}

	due := r.RunChanged(context.Background(), daemon.Change{Paths: []string{photo}})

	if ran := ranJobs(due); len(ran) != 1 || ran[0] != "camera" {
		t.Fatalf("an old photo moved into the camera folder ran %v, want camera", ran)
	}
}

func TestAPhotoTheLastRunLeftForLaterRunsItsJobAgain(t *testing.T) {
	r, camera, _ := phoneFoldersQuietFor(t, "1h")
	photo := filepath.Join(camera, "Camera", "IMG_2.jpg")
	if err := os.WriteFile(photo, []byte("a photo still being written"), 0o644); err != nil {
		t.Fatal(err)
	}
	// The run the folder's watcher starts comes a few seconds after the
	// photo, before Android's word of it.
	then := time.Now().Add(-5 * time.Second)
	for _, p := range []string{photo, filepath.Dir(photo)} {
		if err := os.Chtimes(p, then, then); err != nil {
			t.Fatal(err)
		}
	}
	if run, err := r.Run(context.Background(), "camera"); err != nil || run.Skipped != 1 {
		t.Fatalf("the run right after the photo = %+v, %v, want it left for later", run, err)
	}

	due := r.RunChanged(context.Background(), daemon.Change{Paths: []string{photo}})

	if ran := ranJobs(due); len(ran) != 1 || ran[0] != "camera" {
		t.Fatalf("the photo the last run left for later ran %v, want camera", ran)
	}
}
