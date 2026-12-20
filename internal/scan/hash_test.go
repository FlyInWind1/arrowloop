package scan

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/hash"

	_ "github.com/rclone/rclone/backend/local"
)

// localEntry lists a directory holding one file and returns that file's entry.
func localEntry(t *testing.T) *Entry {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "song.flac"), []byte("AAAA"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	f, err := fs.NewFs(context.Background(), dir)
	if err != nil {
		t.Fatalf("fs: %v", err)
	}
	l, err := List(context.Background(), f, Options{})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	e, ok := l.Files["song.flac"]
	if !ok {
		t.Fatal("the listing does not hold the file")
	}
	return e
}

// A local disk has to read a file to its end for its checksum, so the cheap
// comparison must not ask for one.
func TestCheapHashLeavesALocalFileUnread(t *testing.T) {
	e := localEntry(t)

	if got := e.CheapHash(context.Background()); got != "" {
		t.Errorf("a local file was read for a cheap comparison and gave %q", got)
	}
	if e.hashed {
		t.Error("the cheap comparison read the file")
	}
	// The MD5 of "AAAA", written out rather than computed with the library.
	if got := e.Hash(context.Background()); got != "098890dde069e9abad63f19a0d9e1f32" {
		t.Errorf("asked outright, the checksum was %q", got)
	}
}

func TestAStoppedRunReadsNoChecksum(t *testing.T) {
	e := localEntry(t)
	ctx, stop := context.WithCancel(context.Background())
	stop()

	if got := e.Hash(ctx); got != "" {
		t.Errorf("a stopped run still read the file and got %q", got)
	}
	if e.hashed {
		t.Error("the empty answer of a stopped run was kept, so a later run would never read the file")
	}
}

func TestReadingAChecksumIsAnnouncedOnce(t *testing.T) {
	e := localEntry(t)
	var heard []string
	ctx := WithSumming(context.Background(), func(path string) { heard = append(heard, path) })

	e.CheapHash(ctx)
	e.Hash(ctx)
	e.Hash(ctx)

	if len(heard) != 1 || heard[0] != "song.flac" {
		t.Errorf("heard %q, want the one read of song.flac", heard)
	}
}

func TestALocalFileCanBeSummed(t *testing.T) {
	ctx := context.Background()
	if !localEntry(t).Summable(ctx) {
		t.Error("a local file does not offer its checksum")
	}
	if (&Entry{Path: "loose"}).Summable(ctx) {
		t.Error("an entry with no backend offers a checksum")
	}
}

// When the sides agree on SHA1, a file is read with SHA1 rather than the old
// fixed MD5. This is the Nextcloud case: it offers SHA1 but not MD5.
func TestHashUsesTheAgreedType(t *testing.T) {
	e := localEntry(t)
	ctx := WithHash(context.Background(), hash.SHA1)

	got := e.Hash(ctx)
	if got == "" {
		t.Fatal("a local file gave no SHA1")
	}
	// MD5 of "AAAA" is 098890...; a SHA1 answer must differ from it.
	if got == "098890dde069e9abad63f19a0d9e1f32" {
		t.Errorf("asked for SHA1 but got the MD5 %q", got)
	}
	sum := sha1.Sum([]byte("AAAA"))
	if want := hex.EncodeToString(sum[:]); got != want {
		t.Errorf("SHA1 of the file was %q, want %q", got, want)
	}
}

// The default stays MD5 where no type was agreed, so callers that do not go
// through Prepare keep the old behaviour.
func TestHashDefaultsToMD5(t *testing.T) {
	if got := HashFrom(context.Background()); got != hash.MD5 {
		t.Errorf("default hash type was %v, want MD5", got)
	}
	if got := HashFrom(WithHash(context.Background(), hash.SHA1)); got != hash.SHA1 {
		t.Errorf("agreed hash type was %v, want SHA1", got)
	}
}
