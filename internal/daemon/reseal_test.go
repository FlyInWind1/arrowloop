package daemon_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// readable returns the files in dir, by name, that hold any of words.
func readable(t *testing.T, dir string, words ...string) []string {
	t.Helper()
	var out []string
	err := filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		body, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for _, w := range words {
			if bytes.Contains(body, []byte(w)) {
				out = append(out, filepath.Base(path)+" holds "+w)
			}
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestNothingBesideTheConfigurationNamesAJobOrAFileOnceItIsSealed(t *testing.T) {
	ctx := context.Background()
	key := bytes.Repeat([]byte{7}, 32)
	t.Cleanup(func() { sealed.Use(nil, false) })
	sealed.Use(key, false)
	r, backup, dir := imported(t)
	if err := r.Import(ctx, bytes.NewReader(backup), int64(len(backup)), daemon.Sender{App: "the vault"}); err != nil {
		t.Fatal(err)
	}
	r.SetBackupLock(autobackup.OpenLock(dir, key))
	if err := r.LockBackups("owner", "open sesame"); err != nil {
		t.Fatal(err)
	}
	sealed.Use(key, true)
	if err := r.Reseal(ctx); err != nil {
		t.Fatal(err)
	}
	if got := readable(t, dir, "photos", "a.jpg"); len(got) > 0 {
		t.Errorf("sealed: %q", got)
	}
	if _, err := r.Run(ctx, "photos"); err != nil {
		t.Errorf("run while sealed: %v", err)
	}

	sealed.Use(key, false)
	if err := r.Reseal(ctx); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(r.Config().Path())
	if err != nil || !json.Valid(raw) {
		t.Errorf("in clear again the configuration is %q, %v", raw, err)
	}
	if got := readable(t, dir, "a.jpg"); len(got) == 0 {
		t.Error("in clear again nothing names the synced file")
	}
}

func TestTheDatabaseOfARemovedJobIsSealedToo(t *testing.T) {
	ctx := context.Background()
	key := bytes.Repeat([]byte{7}, 32)
	t.Cleanup(func() { sealed.Use(nil, false) })
	sealed.Use(key, false)
	r, _, dir := imported(t)
	left := filepath.Join(dir, "state", "removed.db")
	db, err := state.Open(ctx, left)
	if err != nil {
		t.Fatal(err)
	}
	if err := db.Put(ctx, state.Entry{Path: "holiday.jpg"}); err != nil {
		t.Fatal(err)
	}
	db.Close()

	sealed.Use(key, true)
	if err := r.Reseal(ctx); err != nil {
		t.Fatal(err)
	}
	if got := readable(t, dir, "holiday.jpg"); len(got) > 0 {
		t.Errorf("sealed: %q", got)
	}
	if !knows(t, left, "holiday.jpg") {
		t.Error("the record of the removed job is gone")
	}
}

func TestAnExportOfASealedFolderLiesThereSealed(t *testing.T) {
	ctx := context.Background()
	key := bytes.Repeat([]byte{7}, 32)
	t.Cleanup(func() { sealed.Use(nil, false) })
	sealed.Use(key, false)
	r, _, dir := imported(t)
	sealed.Use(key, true)
	if err := r.Reseal(ctx); err != nil {
		t.Fatal(err)
	}

	backup, n, err := r.Export(ctx, "the vault")
	if err != nil {
		t.Fatal(err)
	}
	defer backup.Close()
	for _, stage := range exportStages(t, dir) {
		if got := readable(t, filepath.Join(dir, stage), "photos", "a.jpg"); len(got) > 0 {
			t.Errorf("staged in the clear: %q", got)
		}
	}
	raw, err := io.ReadAll(backup)
	if err != nil || int64(len(raw)) != n || !bytes.Contains(raw, []byte("a.jpg")) {
		t.Errorf("the export brought %d bytes of %d, %v", len(raw), n, err)
	}
}

func TestAnImportIntoASealedFolderLeavesItSealed(t *testing.T) {
	ctx := context.Background()
	key := bytes.Repeat([]byte{7}, 32)
	t.Cleanup(func() { sealed.Use(nil, false) })
	sealed.Use(key, false)
	r, backup, dir := imported(t)
	r.SetBackupLock(autobackup.OpenLock(dir, key))
	if err := r.LockBackups("owner", "open sesame"); err != nil {
		t.Fatal(err)
	}
	sealed.Use(key, true)
	if err := r.Reseal(ctx); err != nil {
		t.Fatal(err)
	}

	if err := r.Import(ctx, bytes.NewReader(backup), int64(len(backup)), daemon.Sender{App: "the vault"}); err != nil {
		t.Fatal(err)
	}
	if got := readable(t, dir, "photos", "a.jpg"); len(got) > 0 {
		t.Errorf("after the import: %q", got)
	}
	if photos := filepath.Join(dir, "state", "photos.db"); !knows(t, photos, "a.jpg") || knows(t, photos, "b.jpg") {
		t.Error("the state of photos is not the one in the backup")
	}
}
