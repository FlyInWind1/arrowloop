package apply

import (
	"context"
	"testing"

	rclonefs "github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// nextcloudFs stamps a side as Nextcloud, the marker the conflict resolver
// reads to decide that the server's own history replaces our trash copy.
type nextcloudFs struct{ rclonefs.Fs }

func (nextcloudFs) IsNextcloud() bool { return true }

// chosenConflictJob holds one file that differs on the two sides.
type chosenConflictJob struct {
	winner, loser *versionSide
	ends          Ends
	act           plan.Action
}

func newChosenConflict(t *testing.T) *chosenConflictJob {
	t.Helper()
	ctx := context.Background()
	winner, loser := newVersionSide(t), newVersionSide(t)
	winner.write(t, "songs/track.mp3", "the kept version")
	loser.write(t, "songs/track.mp3", "the discarded version")

	wo, err := winner.fs.NewObject(ctx, "songs/track.mp3")
	if err != nil {
		t.Fatalf("winner object: %v", err)
	}
	lo, err := loser.fs.NewObject(ctx, "songs/track.mp3")
	if err != nil {
		t.Fatalf("loser object: %v", err)
	}
	return &chosenConflictJob{
		winner: winner, loser: loser,
		ends: Ends{Left: winner.fs, Right: loser.fs},
		act: plan.Action{
			Kind:     plan.Conflict,
			Path:     "songs/track.mp3",
			Resolve:  plan.KeepLeft, // left wins, right is the loser
			LeftNow:  &scan.Entry{Path: "songs/track.mp3", Size: wo.Size(), Mod: wo.ModTime(ctx)},
			RightNow: &scan.Entry{Path: "songs/track.mp3", Size: lo.Size(), Mod: lo.ModTime(ctx)},
		},
	}
}

func (j *chosenConflictJob) resolve(t *testing.T) {
	t.Helper()
	steps, err := chosenSteps(j.ends, j.act, "testrun", plan.Options{})
	if err != nil {
		t.Fatalf("chosen steps: %v", err)
	}
	for _, s := range steps {
		if err := s.do(context.Background()); err != nil {
			t.Fatalf("%s: %v", s.what, err)
		}
	}
}

// A Nextcloud loser is overwritten in place: its server keeps the old bytes as
// a version, so nothing is copied into our reserved trash folder.
func TestANextcloudConflictLoserStaysOutOfOurTrash(t *testing.T) {
	j := newChosenConflict(t)
	stamped := nextcloudFs{j.loser.fs}
	j.ends.Right = stamped

	j.resolve(t)

	if body, ok := j.loser.read(t, "songs/track.mp3"); !ok || body != "the kept version" {
		t.Errorf("loser file = %q, present %v, want the winner's bytes", body, ok)
	}
	if got := binned(t, j.loser); len(got) != 0 {
		t.Errorf("Nextcloud loser was binned: %+v", got)
	}
}

// Other backends have no server-side history, so they still keep a trash copy.
func TestANonNextcloudConflictLoserStillGoesToTheTrash(t *testing.T) {
	j := newChosenConflict(t)

	j.resolve(t)

	if got := binned(t, j.loser); len(got) != 1 {
		t.Errorf("loser should be binned once, got %d: %+v", len(got), got)
	}
}

// A different spelling cannot be overwritten in place; that loser still goes,
// even on Nextcloud, or both names would survive.
func TestANextcloudLoserWithAnotherSpellingIsStillBinned(t *testing.T) {
	j := newChosenConflict(t)
	j.ends.Right = nextcloudFs{j.loser.fs}
	j.loser.write(t, "songs/Track.mp3", "the discarded version")
	lo, err := j.loser.fs.NewObject(context.Background(), "songs/Track.mp3")
	if err != nil {
		t.Fatalf("loser object: %v", err)
	}
	j.act.RightNow.Path = "songs/Track.mp3"
	j.act.RightNow.Size = lo.Size()
	j.act.RightNow.Mod = lo.ModTime(context.Background())

	j.resolve(t)

	if got := binned(t, j.loser); len(got) != 1 {
		t.Errorf("differently-spelled loser should be binned once, got %d: %+v", len(got), got)
	}
}
