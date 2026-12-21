package precheck

import (
	"context"
	"path/filepath"
	"testing"

	_ "github.com/rclone/rclone/backend/local"
	_ "github.com/rclone/rclone/backend/memory"
	rclonefs "github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// internal/failure reads the side and both figures back out of this sentence
// to say it in the reader's language, so its words are held here.
func TestTheSpaceFindingKeepsTheWordsTheInterfaceReads(t *testing.T) {
	var r Report
	r.noteSide("notEnoughSpace", plan.Right, true, "needed", "31649416331", "free", "16384")
	want := "the right side reports 16384 bytes free and this job would write at least 31649416331"
	if got := r.Findings[0].Text; got != want {
		t.Errorf("the space finding reads %q, want %q", got, want)
	}
}

// A write probe leaves a create and a delete in a remote server's activity,
// so only local sides are probed. Remote sides are checked by their quota and
// by the first real write instead.
func TestOnlyLocalSidesAreWriteProbed(t *testing.T) {
	ctx := context.Background()

	local, err := rclonefs.NewFs(ctx, t.TempDir())
	if err != nil {
		t.Fatalf("open local: %v", err)
	}
	if !probesWrites(local) {
		t.Error("a local side must be probed, or a read-only mount would pass the check")
	}

	remote, err := rclonefs.NewFs(ctx, ":memory:precheck-probes-writes")
	if err != nil {
		t.Fatalf("open remote: %v", err)
	}
	if probesWrites(remote) {
		t.Error("a remote side must not be probed, or the probe shows up in the server's activity log")
	}
}

// A side whose backend reports no features is treated as remote: without a
// local marker there is no basis for writing a probe to it.
func TestProbesWritesWithoutFeatures(t *testing.T) {
	base, err := rclonefs.NewFs(context.Background(), filepath.Join(t.TempDir(), "side"))
	if err != nil {
		t.Fatalf("open local: %v", err)
	}
	if probesWrites(featureless{base}) {
		t.Error("a side that cannot say it is local must not be probed")
	}
}

// featureless hides the backend's features from probesWrites.
type featureless struct{ rclonefs.Fs }

func (featureless) Features() *rclonefs.Features { return nil }
