package verify

import (
	"context"
	"crypto/md5"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/hash"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// MEGA gives a file the moment it was uploaded as its time, so a row for a
// pair there holds two different times for the same content.
func TestAPairOnABackendWithoutTimesIsNotReported(t *testing.T) {
	written := time.Date(2026, 11, 19, 1, 4, 0, 0, time.UTC)
	uploaded := time.Date(2026, 11, 20, 14, 27, 0, 0, time.UTC)
	l := &scan.Entry{Path: "backup.json", Size: 4, Mod: written}
	r := &scan.Entry{Path: "backup.json", Size: 4, Mod: uploaded}
	row := state.Entry{Path: "backup.json", LeftSize: 4, LeftMod: written, RightSize: 4, RightMod: uploaded}

	if found, ok := judge(context.Background(), "backup.json", l, r, row, true, rules{window: 2 * time.Second, across: rclonefs.ModTimeNotSupported}); ok {
		t.Errorf("a pair that agrees was reported as %q", found.Code)
	}
}

// A run passes over the folders a side keeps from ArrowLoop, so files an older
// run carried out of Android/data stay on the other side and in the record.
func TestTheFoldersARunPassesOverAreLeftOut(t *testing.T) {
	listings := map[plan.Side]*scan.Listing{
		plan.Left: {
			Kept:       []string{"Android/data"},
			Hidden:     []string{"Android/media/com.example.music"},
			Unreadable: []scan.Unreadable{{Path: "Projects"}},
		},
		plan.Right: {Sealed: []string{"Personal Vault"}},
	}
	skip := leftOut(listings, false)
	for _, key := range []string{"Android/data/.nomedia", "Android/data/com.example.maps/tiles.db", "Android/media/com.example.music/song.mp3", "Personal Vault/passport.pdf", "Projects/plan.txt"} {
		if !skip(key) {
			t.Errorf("%s is compared, want it left out", key)
		}
	}
	for _, key := range []string{"Android/obb/main.obb", "Pictures/beach.jpg", "Android/database"} {
		if skip(key) {
			t.Errorf("%s is left out, want it compared", key)
		}
	}
}

// A share such as OpenCloud keeps times, ignores the one a copy sets and gives
// no checksum, so a run agrees on a copy there by reading both files to the
// end and records the two different times.
func TestAPairAgreedOnByItsBytesIsNotReported(t *testing.T) {
	ctx := context.Background()
	written := time.Date(2026, 11, 19, 1, 4, 0, 0, time.UTC)
	uploaded := time.Date(2026, 11, 20, 14, 27, 0, 0, time.UTC)
	pair := func(left, right string) (*scan.Entry, *scan.Entry, state.Entry) {
		l := listed(t, local(t), left, written)
		r := listed(t, hashless{local(t)}, right, uploaded)
		sum := md5.Sum([]byte(left))
		row := state.Entry{
			Path: "notes.txt", LeftPath: "notes.txt", RightPath: "notes.txt",
			LeftSize: l.Size, LeftMod: l.Mod, LeftHash: hex.EncodeToString(sum[:]),
			RightSize: r.Size, RightMod: r.Mod,
		}
		return l, r, row
	}

	l, r, row := pair("same", "same")
	for _, checksums := range []bool{false, true} {
		if found, ok := judge(ctx, "notes.txt", l, r, row, true, rules{checksums: checksums, window: 2 * time.Second, across: 2 * time.Second}); ok {
			t.Errorf("with checksums %v the pair is reported as %q", checksums, found.Code)
		}
	}

	l, r, row = pair("same", "diff")
	if found, ok := judge(ctx, "notes.txt", l, r, row, true, rules{checksums: true, window: 2 * time.Second, across: 2 * time.Second}); !ok || found.Code != "agreedButDiffer" {
		t.Errorf("two different files of one size are reported as %q (%v), want agreedButDiffer", found.Code, ok)
	}
}

func local(t *testing.T) rclonefs.Fs {
	t.Helper()
	f, err := rclonefs.NewFs(context.Background(), t.TempDir())
	if err != nil {
		t.Fatalf("fs: %v", err)
	}
	return f
}

// listed writes notes.txt on a side with the given time and lists it back.
func listed(t *testing.T, f rclonefs.Fs, content string, mod time.Time) *scan.Entry {
	t.Helper()
	path := filepath.Join(f.Root(), "notes.txt")
	if err := os.WriteFile(path, []byte(content), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if err := os.Chtimes(path, mod, mod); err != nil {
		t.Fatalf("chtimes: %v", err)
	}
	l, err := scan.List(context.Background(), f, scan.Options{})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	return l.Files["notes.txt"]
}

// hashless is a side that keeps no checksums.
type hashless struct{ rclonefs.Fs }

func (hashless) Hashes() hash.Set { return hash.Set(hash.None) }

func (f hashless) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	entries, err := f.Fs.List(ctx, dir)
	for i, e := range entries {
		if o, ok := e.(rclonefs.Object); ok {
			entries[i] = hashlessObject{o}
		}
	}
	return entries, err
}

type hashlessObject struct{ rclonefs.Object }

func (hashlessObject) Hash(context.Context, hash.Type) (string, error) {
	return "", hash.ErrUnsupported
}
