package verify

import (
	"context"
	"errors"
	"io"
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

var written = time.Date(2026, 11, 19, 1, 4, 0, 0, time.UTC)

// recorded lines up a job of one file with the content each side holds now
// and the checksums its record keeps.
func recorded(t *testing.T, l, r rclonefs.Fs, left, right, sum string) *pairs {
	t.Helper()
	le, re := listed(t, l, left, written), listed(t, r, right, written)
	row := state.Entry{
		Path: "notes.txt", LeftPath: "notes.txt", RightPath: "notes.txt",
		LeftSize: le.Size, LeftMod: le.Mod, LeftHash: sum,
		RightSize: re.Size, RightMod: re.Mod, RightHash: sum,
	}
	return &pairs{
		ends:   map[plan.Side]rclonefs.Fs{plan.Left: l, plan.Right: r},
		files:  map[plan.Side]scan.Side{plan.Left: {"notes.txt": le}, plan.Right: {"notes.txt": re}},
		rows:   map[string]state.Entry{"notes.txt": row},
		keys:   []string{"notes.txt"},
		how:    rules{window: 2 * time.Second, across: 2 * time.Second},
		common: l.Hashes().Overlap(r.Hashes()).Array(),
		free:   map[plan.Side]bool{plan.Left: true, plan.Right: true},
	}
}

const sumOfSame = "51037a4a37730f52c8732586d3aaa316"

func through(t *testing.T, p *pairs) Progress {
	t.Helper()
	at, err := p.goThrough(context.Background(), Progress{}, func(Progress) {})
	if err != nil {
		t.Fatalf("check: %v", err)
	}
	return at
}

func TestSidesWithoutACommonChecksumAreRead(t *testing.T) {
	at := through(t, recorded(t, local(t), hashless{local(t)}, "same", "same", ""))
	if at.Compared != 1 || at.Unread != 0 || at.Found != 0 {
		t.Errorf("got %+v, want one file compared", at)
	}

	at = through(t, recorded(t, local(t), hashless{local(t)}, "same", "sane", ""))
	if at.Found != 1 || at.Findings[0].Code != "agreedButDiffer" {
		t.Errorf("got %+v, want the two versions told apart", at)
	}

	at = through(t, recorded(t, local(t), hashless{local(t)}, "same", "sane", sumOfSame))
	if at.Found != 1 || at.Findings[0].Code != "contentChanged" || at.Findings[0].Side != "right" {
		t.Errorf("got %+v, want the right side named", at)
	}
}

func TestACloudWithoutChecksumsIsNotDownloaded(t *testing.T) {
	cloud := &counted{Fs: hashless{local(t)}}
	p := recorded(t, local(t), cloud, "same", "sane", "")
	p.free[plan.Right] = false

	at := through(t, p)
	if at.Compared != 0 || at.Unread != 1 || at.Found != 0 {
		t.Errorf("got %+v, want the file counted as not read", at)
	}
	if cloud.opened != 0 {
		t.Errorf("the cloud's file was opened %d times", cloud.opened)
	}
}

// OneDrive offers a checksum of its own kind, which the other side can work
// out, and the record's MD5 tells which of the two changed.
func TestAChecksumOfAnyKindBothSidesOfferIsCompared(t *testing.T) {
	cloud := only{local(t), hash.SHA1}
	p := recorded(t, local(t), cloud, "same", "same", sumOfSame)
	p.free[plan.Right] = false
	if at := through(t, p); at.Compared != 1 || at.Found != 0 {
		t.Errorf("got %+v, want one file compared", at)
	}

	p = recorded(t, local(t), cloud, "sane", "same", sumOfSame)
	p.free[plan.Right] = false
	at := through(t, p)
	if at.Found != 1 || at.Findings[0].Code != "contentChanged" || at.Findings[0].Side != "left" {
		t.Errorf("got %+v, want the left side named", at)
	}
}

func TestAFileThatCannotBeReadIsFound(t *testing.T) {
	broken := failing{Fs: local(t)}
	at := through(t, recorded(t, local(t), broken, "same", "same", sumOfSame))
	if at.Found != 1 || at.Findings[0].Code != "unreadable" || at.Findings[0].Side != "right" || at.Unread != 1 {
		t.Errorf("got %+v, want the right side's file reported as unreadable", at)
	}
}

func TestASideThatWentAwayPausesTheCheck(t *testing.T) {
	gone := failing{Fs: local(t)}
	p := recorded(t, local(t), gone, "same", "same", sumOfSame)
	p.ends[plan.Right] = failing{Fs: gone.Fs, lost: true}

	at, err := p.goThrough(context.Background(), Progress{}, func(Progress) {})
	if err == nil {
		t.Fatal("a side that is gone was gone through")
	}
	if at.After != "" || at.Found != 0 || at.Tries != 0 {
		t.Errorf("got %+v, want the file still to do", at)
	}
}

func TestAFileWrittenWhileItIsReadIsLeftToTheNextRun(t *testing.T) {
	left := local(t)
	p := recorded(t, left, local(t), "same", "same", sumOfSame)
	if err := os.WriteFile(filepath.Join(left.Root(), "notes.txt"), []byte("same and more"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if at := through(t, p); at.Found != 0 || at.Compared != 0 || at.Unread != 0 || at.Done != 1 {
		t.Errorf("got %+v, want the file passed over", at)
	}
}

func TestAFileThatKeepsStoppingTheCheckIsPassedOver(t *testing.T) {
	p := recorded(t, local(t), local(t), "same", "same", sumOfSame)
	var at Progress
	for range maxTries {
		// The stop comes while the file is read.
		ctx, stop := context.WithCancel(context.Background())
		p.ends[plan.Right] = p.ends[plan.Left]
		p.files[plan.Right]["notes.txt"] = listed(t, stopping{p.ends[plan.Left], stop}, "same", written)
		var err error
		if at, err = p.goThrough(ctx, at, func(Progress) {}); !errors.Is(err, context.Canceled) {
			t.Fatalf("got %v, want the check stopped", err)
		}
	}
	at, err := p.goThrough(context.Background(), at, func(Progress) {})
	if err != nil || at.Done != 1 || at.Unread != 1 || at.Tries != 0 {
		t.Errorf("got %+v (%v), want the file counted as not read", at, err)
	}
}

// changing hands every object a side lists or looks up to change.
func changing(entries rclonefs.DirEntries, change func(rclonefs.Object) rclonefs.Object) rclonefs.DirEntries {
	for i, e := range entries {
		if o, ok := e.(rclonefs.Object); ok {
			entries[i] = change(o)
		}
	}
	return entries
}

// counted counts how often a file of a side is opened.
type counted struct {
	rclonefs.Fs
	opened int
}

func (f *counted) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	entries, err := f.Fs.List(ctx, dir)
	return changing(entries, func(o rclonefs.Object) rclonefs.Object { return countedObject{o, f} }), err
}

type countedObject struct {
	rclonefs.Object
	f *counted
}

func (o countedObject) Open(ctx context.Context, options ...rclonefs.OpenOption) (io.ReadCloser, error) {
	o.f.opened++
	return o.Object.Open(ctx, options...)
}

// only is a side that offers one kind of checksum.
type only struct {
	rclonefs.Fs
	kind hash.Type
}

func (f only) Hashes() hash.Set { return hash.NewHashSet(f.kind) }

func (f only) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	entries, err := f.Fs.List(ctx, dir)
	return changing(entries, func(o rclonefs.Object) rclonefs.Object { return onlyObject{o, f.kind} }), err
}

func (f only) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	o, err := f.Fs.NewObject(ctx, remote)
	return onlyObject{o, f.kind}, err
}

type onlyObject struct {
	rclonefs.Object
	kind hash.Type
}

func (o onlyObject) Hash(ctx context.Context, kind hash.Type) (string, error) {
	if kind != o.kind {
		return "", hash.ErrUnsupported
	}
	return o.Object.Hash(ctx, kind)
}

var errDisk = errors.New("input/output error")

// failing is a disk that lists its files and cannot read them, or one that is
// gone altogether.
type failing struct {
	rclonefs.Fs
	lost bool
}

func (f failing) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	if f.lost {
		return nil, rclonefs.ErrorDirNotFound
	}
	entries, err := f.Fs.List(ctx, dir)
	return changing(entries, func(o rclonefs.Object) rclonefs.Object { return failingObject{o} }), err
}

func (f failing) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	if f.lost {
		return nil, rclonefs.ErrorObjectNotFound
	}
	o, err := f.Fs.NewObject(ctx, remote)
	return failingObject{o}, err
}

type failingObject struct{ rclonefs.Object }

func (failingObject) Hash(context.Context, hash.Type) (string, error) { return "", errDisk }

func (failingObject) Open(context.Context, ...rclonefs.OpenOption) (io.ReadCloser, error) {
	return nil, errDisk
}

// stopping is a side where the check is stopped while it reads a file.
type stopping struct {
	rclonefs.Fs
	stop context.CancelFunc
}

func (f stopping) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	entries, err := f.Fs.List(ctx, dir)
	return changing(entries, func(o rclonefs.Object) rclonefs.Object { return stoppingObject{o, f.stop} }), err
}

type stoppingObject struct {
	rclonefs.Object
	stop context.CancelFunc
}

func (o stoppingObject) Hash(ctx context.Context, _ hash.Type) (string, error) {
	o.stop()
	return "", ctx.Err()
}
