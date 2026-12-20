package scenario

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/object"
	"github.com/rclone/rclone/fs/operations"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// A rename made on the remote side (which keeps checksums) must be folded into
// one move on the local side, not a delete plus a copy. The local side hashes
// slowly, so the engine has to match the deleted row's remote hash against the
// new object's remote hash.
func TestARenameOnTheRemoteIsAMoveLocally(t *testing.T) {
	m := newMixed(t, "remote-rename")
	write(t, m.local, "holiday/IMG_1.jpg", "a photo with enough bytes to be distinct")
	m.sync(t)

	ctx := context.Background()
	right, err := rclonefs.NewFs(ctx, ":memory:remote-rename")
	if err != nil {
		t.Fatal(err)
	}
	oldObj, err := right.NewObject(ctx, "holiday/IMG_1.jpg")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := operations.Move(ctx, right, nil, "holiday/sunset.jpg", oldObj); err != nil {
		t.Fatalf("move on remote: %v", err)
	}

	_, res := m.sync(t)
	if res.Moved != 1 || res.Copied != 0 || res.Trashed != 0 {
		t.Fatalf("remote rename: %d moved, %d copied, %d trashed, want 1/0/0",
			res.Moved, res.Copied, res.Trashed)
	}
	if _, err := os.Stat(filepath.Join(m.local, "holiday", "sunset.jpg")); err != nil {
		t.Fatalf("local side has no renamed file: %v", err)
	}
}

// A rename between folders on the remote must still fold into one move. This
// is the reported case: two videos moved between DCIM folders on Nextcloud.
func TestARemoteRenameAcrossFoldersIsAMoveLocally(t *testing.T) {
	m := newMixed(t, "remote-rename-across")
	write(t, m.local, "DCIM/Camera/VID_1.mp4", "a video with enough bytes to be distinct")
	m.sync(t)

	ctx := context.Background()
	right, err := rclonefs.NewFs(ctx, ":memory:remote-rename-across")
	if err != nil {
		t.Fatal(err)
	}
	oldObj, err := right.NewObject(ctx, "DCIM/Camera/VID_1.mp4")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := operations.Move(ctx, right, nil, "DCIM/2026/VID_1.mp4", oldObj); err != nil {
		t.Fatalf("move on remote: %v", err)
	}

	_, res := m.sync(t)
	if res.Moved != 1 || res.Copied != 0 || res.Trashed != 0 {
		t.Fatalf("remote cross-folder rename: %d moved, %d copied, %d trashed, want 1/0/0",
			res.Moved, res.Copied, res.Trashed)
	}
	if _, err := os.Stat(filepath.Join(m.local, "DCIM", "2026", "VID_1.mp4")); err != nil {
		t.Fatalf("local side has no renamed file: %v", err)
	}
}

// A remote that returns no checksum (a Nextcloud without OC-Checksum, like the
// one in the report) cannot match a rename by hash. The two videos moved on the
// server must still end up as one move locally, not a delete plus a re-copy.
func TestARemoteRenameWithoutChecksumIsStillAMove(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	local := filepath.Join(root, "local")
	if err := os.MkdirAll(filepath.Join(local, "DCIM", "Camera"), 0o755); err != nil {
		t.Fatal(err)
	}
	leftFs, err := rclonefs.NewFs(ctx, local)
	if err != nil {
		t.Fatalf("local side: %v", err)
	}
	rightFs, err := rclonefs.NewFs(ctx, ":memory:remote-no-hash")
	if err != nil {
		t.Fatalf("memory side: %v", err)
	}
	// faraway reports no hashes, so the state stores no checksum for the remote.
	ends := apply.Ends{Left: leftFs, Right: faraway{rightFs, &lookups{}}}
	db, err := state.Open(ctx, filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	opt := engine.Options{Compare: plan.Options{ModWindow: 2 * time.Second, Transfers: 4}}
	m := &mixed{local: local, ends: ends, db: db, opt: opt}

	write(t, local, "DCIM/Camera/VID_1.mp4", "a video with enough bytes to be distinct")
	m.sync(t)

	// Move the object on the remote side through the raw backend: faraway wraps
	// the object, so operate on the underlying memory fs directly.
	if _, err := operations.Move(ctx, rightFs, nil, "DCIM/2026/VID_1.mp4", mustObject(ctx, t, rightFs, "DCIM/Camera/VID_1.mp4")); err != nil {
		t.Fatalf("move on remote: %v", err)
	}

	_, res := m.sync(t)
	if res.Moved != 1 || res.Copied != 0 || res.Trashed != 0 {
		t.Fatalf("remote rename without checksum: %d moved, %d copied, %d trashed, want 1/0/0",
			res.Moved, res.Copied, res.Trashed)
	}
	if _, err := os.Stat(filepath.Join(local, "DCIM", "2026", "VID_1.mp4")); err != nil {
		t.Fatalf("local side has no renamed file: %v", err)
	}
}

func mustObject(ctx context.Context, t *testing.T, f rclonefs.Fs, remote string) rclonefs.Object {
	t.Helper()
	o, err := f.NewObject(ctx, remote)
	if err != nil {
		t.Fatalf("object %s: %v", remote, err)
	}
	return o
}

// A rename made on the local side must fold into one move on a remote that
// returns no checksum. The deletion is on the remote (dst=right), so its hash
// cannot be read there; the copy's local source still has one. This is the
// phone case: the user moves a video between local folders, Nextcloud keeps
// no OC-Checksum, and the run must not turn it into an upload plus a delete.
func TestALocalRenameWithoutRemoteChecksumIsStillAMove(t *testing.T) {
	ctx := context.Background()
	root := t.TempDir()
	local := filepath.Join(root, "local")
	if err := os.MkdirAll(filepath.Join(local, "DCIM", "Camera"), 0o755); err != nil {
		t.Fatal(err)
	}
	leftFs, err := rclonefs.NewFs(ctx, local)
	if err != nil {
		t.Fatalf("local side: %v", err)
	}
	rightFs, err := rclonefs.NewFs(ctx, ":memory:local-rename-no-hash")
	if err != nil {
		t.Fatalf("memory side: %v", err)
	}
	ends := apply.Ends{Left: leftFs, Right: faraway{rightFs, &lookups{}}}
	db, err := state.Open(ctx, filepath.Join(root, "state.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { db.Close() })
	opt := engine.Options{Compare: plan.Options{ModWindow: 2 * time.Second, Transfers: 4}}
	m := &mixed{local: local, ends: ends, db: db, opt: opt}

	content := "a video with enough bytes to be distinct"
	write(t, local, "DCIM/Camera/VID_1.mp4", content)
	// Put the same file on the remote first, so the first run agrees on it
	// without a copy. An agreed pair reads no local checksum (SlowHash), so
	// the record stores no hash — the state production reaches by incremental
	// scan, where the local row is seeded and never read on a steady run.
	info := object.NewStaticObjectInfo("DCIM/Camera/VID_1.mp4", time.Now(), int64(len(content)), true, nil, rightFs)
	if _, err := rightFs.Put(ctx, strings.NewReader(content), info); err != nil {
		t.Fatalf("seed remote: %v", err)
	}
	m.sync(t)

	if err := os.MkdirAll(filepath.Join(local, "Pictures", "history"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(
		filepath.Join(local, "DCIM", "Camera", "VID_1.mp4"),
		filepath.Join(local, "Pictures", "history", "VID_1.mp4"),
	); err != nil {
		t.Fatalf("local rename: %v", err)
	}

	_, res, err := engine.Once(context.Background(), m.ends, m.db, m.opt)
	if err != nil {
		t.Fatalf("sync: %v", err)
	}
	if res.Moved != 1 || res.Copied != 0 || res.Trashed != 0 {
		t.Fatalf("local rename without remote checksum: %d moved, %d copied, %d trashed, want 1/0/0",
			res.Moved, res.Copied, res.Trashed)
	}
	if _, err := os.Stat(filepath.Join(local, "Pictures", "history", "VID_1.mp4")); err != nil {
		t.Fatalf("local side lost the renamed file: %v", err)
	}
}
