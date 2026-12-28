package apply

import (
	"context"
	"path/filepath"
	"strings"
	"testing"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/object"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"

	_ "github.com/rclone/rclone/backend/memory"
)

// afterMove is a side on which something happens as soon as a file on it was
// renamed.
type afterMove struct {
	rclonefs.Fs
	then func()
}

func (f afterMove) Features() *rclonefs.Features {
	ft := *f.Fs.Features()
	move := ft.Move
	ft.Move = func(ctx context.Context, src rclonefs.Object, remote string) (rclonefs.Object, error) {
		o, err := move(ctx, src, remote)
		f.then()
		return o, err
	}
	return &ft
}

func TestAFileSavedUnderTheNameAConflictFreedIsNotOverwritten(t *testing.T) {
	for _, resolve := range []plan.Resolution{plan.KeepBoth, plan.KeepLeft} {
		t.Run(resolve.String(), func(t *testing.T) {
			j := newCopyJob(t)
			later := j.stamp.Add(time.Minute)
			writeAt(t, filepath.Join(j.left, "notes.txt"), "left edit", later)
			writeAt(t, filepath.Join(j.right, "notes.txt"), "right one", j.stamp)
			saved := filepath.Join(j.right, "notes.txt")
			j.ends.Right = afterMove{j.ends.Right, func() { writeAt(t, saved, "saved again", later.Add(time.Minute)) }}

			res, err := j.run(context.Background(), &plan.Plan{Actions: []plan.Action{{
				Kind: plan.Conflict, Path: "notes.txt", Resolve: resolve,
				LeftNow:  &scan.Entry{Path: "notes.txt", Size: 9, Mod: later},
				RightNow: &scan.Entry{Path: "notes.txt", Size: 9, Mod: j.stamp},
			}}})
			if err != nil {
				t.Fatalf("run: %v", err)
			}
			if got := content(t, saved); got != "saved again" {
				t.Errorf("the right side holds %q, want the file saved during the run", got)
			}
			if len(res.Skipped) != 1 || res.Skipped[0].Reason.Code != "changedDuring" {
				t.Errorf("recorded as %+v, want it left for the next run", res.Skipped)
			}
			// The version set aside is still one to decide about.
			why, err := j.db.AsideReasons(context.Background())
			if err != nil || (len(why) == 1) != (resolve == plan.KeepBoth) {
				t.Errorf("noted as set aside: %v, %v", why, err)
			}
		})
	}
}

// On a side that tells case apart, a rename from A.txt to a.txt can meet another
// file.
func TestARenameThatChangesOnlyTheCaseDoesNotReplaceAnotherFile(t *testing.T) {
	ctx := context.Background()
	j := newCopyJob(t)
	side, err := rclonefs.NewFs(ctx, ":memory:renames")
	if err != nil {
		t.Fatalf("fs: %v", err)
	}
	j.ends.Right = side
	writeAt(t, filepath.Join(j.left, "report.txt"), "agreed", j.stamp)
	put(t, side, "Report.txt", "agreed", j.stamp)
	put(t, side, "report.txt", "somebody's other file", j.stamp)

	res, err := j.run(ctx, &plan.Plan{Actions: []plan.Action{{
		Kind: plan.Move, Path: "report.txt", Src: plan.Left, Dst: plan.Right,
		SrcPath: "report.txt", DstPath: "report.txt", OldDstPath: "Report.txt",
		LeftNow:   &scan.Entry{Path: "report.txt", Size: 6, Mod: j.stamp},
		OldDstNow: &scan.Entry{Path: "Report.txt", Size: 6, Mod: j.stamp},
	}}})
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	there, err := side.NewObject(ctx, "report.txt")
	if err != nil || there.Size() != int64(len("somebody's other file")) {
		t.Errorf("the other file was replaced: %v, %v", there, err)
	}
	if len(res.Skipped) != 1 || res.Skipped[0].Reason.Code != "changedDuring" {
		t.Errorf("recorded as %+v, want it left for the next run", res.Skipped)
	}
}

func put(t *testing.T, f rclonefs.Fs, name, content string, stamp time.Time) {
	t.Helper()
	info := object.NewStaticObjectInfo(name, stamp, int64(len(content)), true, nil, nil)
	if _, err := f.Put(context.Background(), strings.NewReader(content), info); err != nil {
		t.Fatalf("put %s: %v", name, err)
	}
}
