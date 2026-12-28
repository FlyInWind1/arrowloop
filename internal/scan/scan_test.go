package scan

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/rclone/rclone/fs"
)

func TestTheOldReservedNameStaysReserved(t *testing.T) {
	for _, rel := range []string{
		MetaDir,
		MetaDir + "/trash/2026-09-06T03-00-00/gone.txt",
		legacyMetaDir,
		legacyMetaDir + "/trash/2026-09-01T12-00-00/gone.txt",
		legacyMetaDir + "/volume.json",
	} {
		if !IsReserved(rel) {
			t.Errorf("%q belongs to the tool and must never be synced", rel)
		}
	}

	// Only the exact names are reserved.
	for _, rel := range []string{
		"notes.txt",
		".arrowloopish/notes.txt",
		".reeverolling/notes.txt",
		"projects/.arrowloop.txt",
		"projects/arrowloop-upload-notes.txt",
	} {
		if IsReserved(rel) {
			t.Errorf("%q is the user's data and must be synced", rel)
		}
	}
}

// A job whose folder holds another job's folder sees that job's trash and old
// versions further down the tree.
func TestAnotherJobsReservedFolderInsideTheTreeIsReserved(t *testing.T) {
	for _, rel := range []string{
		"photos/" + MetaDir,
		"photos/" + MetaDir + "/trash/20261207-142951/a.jpg",
		"photos/2026/" + MetaDir + "/versions/b.jpg",
		"old/" + legacyMetaDir + "/trash/20260901-120000/c.jpg",
	} {
		if !IsReserved(rel) {
			t.Errorf("%q belongs to another job and must never be synced", rel)
		}
	}
}

// A paired device's upload is written beside its target under a name of its
// own and renamed once it is whole.
func TestAnUnfinishedUploadIsReserved(t *testing.T) {
	for _, rel := range []string{
		UploadPrefix + "0011223344556677",
		"inbox/" + UploadPrefix + "0011223344556677",
	} {
		if !IsReserved(rel) {
			t.Errorf("%q is half a file and must never be synced", rel)
		}
	}
}

func TestAListingLeavesOutWhatOtherJobsAndUploadsKeepInTheTree(t *testing.T) {
	root := t.TempDir()
	for _, rel := range []string{
		"photos/a.jpg",
		"photos/.arrowloop/trash/20261207-142951/b.jpg",
		"photos/.arrowloop/versions/a.jpg",
		"inbox/" + UploadPrefix + "0011223344556677",
	} {
		full := filepath.Join(root, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatalf("mkdir: %v", err)
		}
		if err := os.WriteFile(full, []byte(rel), 0o644); err != nil {
			t.Fatalf("write: %v", err)
		}
	}
	f, err := fs.NewFs(context.Background(), root)
	if err != nil {
		t.Fatalf("fs: %v", err)
	}
	l, err := List(context.Background(), f, Options{Dirs: true})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(l.Files) != 1 || l.Files["photos/a.jpg"] == nil {
		t.Errorf("listed %v, want only photos/a.jpg", l.Files)
	}
	for _, dir := range l.Dirs {
		if IsReserved(dir) {
			t.Errorf("listed the folder %q", dir)
		}
	}
	if len(l.Dirs) != 2 {
		t.Errorf("listed the folders %v, want photos and inbox", l.Dirs)
	}
}

// A side that ignores case opens the reserved folder under any spelling, and a
// job that keeps links would make one where the folder belongs.
func TestTheReservedNamesAreReservedInAnySpellingAndAsLinks(t *testing.T) {
	for _, rel := range []string{
		".ArrowLoop/versions/photo.jpg/99991231-235959.jpg",
		"photos/.REEVEROLL/trash/20260901-120000/c.jpg",
		".Arrowloop-Upload-0011223344556677",
		".arrowloop" + fs.LinkSuffix,
		"photos/.ReeveRoll" + fs.LinkSuffix,
	} {
		if !IsReserved(rel) {
			t.Errorf("%q would land in what the tool keeps for itself", rel)
		}
	}
}
