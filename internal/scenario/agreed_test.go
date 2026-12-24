package scenario

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/hash"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// faraway is a side across the internet: no MD5, like HiDrive and B2, and a
// round trip for every lookup of a single file. It counts the lookups that are
// under way at once.
type faraway struct {
	rclonefs.Fs
	lookup *lookups
}

type lookups struct {
	delay  time.Duration
	broken string
	now    atomic.Int64
	most   atomic.Int64
	lists  atomic.Int64
}

func (faraway) Hashes() hash.Set { return hash.Set(hash.None) }

func (f faraway) Features() *rclonefs.Features {
	ft := *f.Fs.Features()
	ft.SlowHash = false
	return &ft
}

func (f faraway) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	l := f.lookup
	n := l.now.Add(1)
	for {
		m := l.most.Load()
		if n <= m || l.most.CompareAndSwap(m, n) {
			break
		}
	}
	time.Sleep(l.delay)
	l.now.Add(-1)
	if remote == l.broken {
		return nil, errors.New("the server answered 500")
	}
	o, err := f.Fs.NewObject(ctx, remote)
	if err != nil {
		return nil, err
	}
	return farawayObject{o, f}, nil
}

func (f faraway) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	l := f.lookup
	l.lists.Add(1)
	if l.broken != "" && path.Dir(l.broken) == dir {
		return nil, errors.New("the server answered 500")
	}
	entries, err := f.Fs.List(ctx, dir)
	if err != nil {
		return nil, err
	}
	for i, e := range entries {
		if o, ok := e.(rclonefs.Object); ok {
			entries[i] = farawayObject{o, f}
		}
	}
	return entries, nil
}

type farawayObject struct {
	rclonefs.Object
	fs faraway
}

func (o farawayObject) Fs() rclonefs.Info { return o.fs }

func (farawayObject) Hash(context.Context, hash.Type) (string, error) {
	return "", hash.ErrUnsupported
}

// counted keeps the highest count a run reported and the total it gave.
type counted struct {
	mu     sync.Mutex
	steps  int
	done   int
	total  int
	beyond bool
}

func (c *counted) Starting(total int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.total = total
}

func (c *counted) Did(_, _, _, _ string, done, total int) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.steps++
	c.done = max(c.done, done)
	if done > total {
		c.beyond = true
	}
}

// agreedRun is a first run of a one-way job over n files both sides already
// hold alike, read through faraway sides once the plan is made.
type agreedRun struct {
	plan   *plan.Plan
	res    apply.Result
	rows   map[string]state.Entry
	most   int64
	lists  int64
	took   time.Duration
	counts *counted
}

func runAgreed(t *testing.T, n, transfers int, delay time.Duration, broken string) agreedRun {
	t.Helper()
	opt := quick()
	opt.Compare.Direction = plan.LeftToRight
	opt.Compare.Transfers = transfers
	j := newJob(t, opt)
	stamp := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	for i := range n {
		rel := fmt.Sprintf("d%d/f%03d.bin", i%4, i)
		for _, root := range []string{j.left, j.right} {
			write(t, root, rel, fmt.Sprintf("content %d", i))
			if err := os.Chtimes(filepath.Join(root, filepath.FromSlash(rel)), stamp, stamp); err != nil {
				t.Fatal(err)
			}
		}
	}
	ctx := context.Background()
	p, compare, err := engine.Prepare(ctx, j.ends, j.db, j.opt)
	if err != nil {
		t.Fatalf("prepare: %v", err)
	}
	l := &lookups{delay: delay, broken: broken}
	ends := apply.Ends{Left: faraway{j.ends.Left, l}, Right: faraway{j.ends.Right, l}}
	c := &counted{}
	began := time.Now()
	res, err := engine.ExecuteWatched(ctx, ends, j.db, p, compare, c)
	took := time.Since(began)
	if err != nil {
		t.Fatalf("run: %v", err)
	}
	rows, err := j.db.All(ctx)
	if err != nil {
		t.Fatal(err)
	}
	return agreedRun{plan: p, res: res, rows: rows, most: l.most.Load(), lists: l.lists.Load(), took: took, counts: c}
}

func TestFilesBothSidesHoldAreRecordedSeveralAtATime(t *testing.T) {
	const n = 48
	const delay = 15 * time.Millisecond
	one := runAgreed(t, n, 1, delay, "")
	eight := runAgreed(t, n, 8, delay, "")
	t.Logf("%d pairs, %s a lookup: one at a time %s, eight at a time %s", n, delay, one.took, eight.took)

	if len(eight.plan.Actions) != 0 || len(eight.plan.Agreed) != n {
		t.Fatalf("plan has %d actions and %d agreed pairs, want 0 and %d", len(eight.plan.Actions), len(eight.plan.Agreed), n)
	}
	if one.most != 0 || eight.most != 0 {
		t.Errorf("recording looked up %d and %d files one at a time, want none: one directory listing per folder serves all of its pairs", one.most, eight.most)
	}
	if one.lists != 8 || eight.lists != 8 {
		t.Errorf("recording listed %d and %d folders, want 8 (twice 4 folders), not one lookup per file", one.lists, eight.lists)
	}
	if len(eight.rows) != n {
		t.Fatalf("%d rows recorded, want %d", len(eight.rows), n)
	}
	for path, want := range one.rows {
		got, ok := eight.rows[path]
		if !ok {
			t.Errorf("%s has no row", path)
			continue
		}
		got.AgreedAt, want.AgreedAt = time.Time{}, time.Time{}
		if got != want {
			t.Errorf("%s is recorded as %+v, one at a time it is %+v", path, got, want)
		}
	}
	for _, r := range []agreedRun{one, eight} {
		if r.counts.beyond || r.counts.steps != n || r.counts.done != r.counts.total {
			t.Errorf("the count reached %d of %d in %d steps, past the total: %v", r.counts.done, r.counts.total, r.counts.steps, r.counts.beyond)
		}
	}
}

func TestAPairThatCannotBeRecordedLeavesTheOthersRecorded(t *testing.T) {
	const n = 24
	broken := "d1/f005.bin"
	r := runAgreed(t, n, 8, 2*time.Millisecond, broken)

	if len(r.res.Skipped) != 1 {
		t.Fatalf("skipped %+v, want only %s", r.res.Skipped, broken)
	}
	skip := r.res.Skipped[0]
	if skip.Path != broken || skip.Reason.Code != "recordFailed" || skip.Reason.Vars["what"] != "record" {
		t.Errorf("skipped %s because %s (%v), want %s because recordFailed for the record", skip.Path, skip.Reason.Code, skip.Reason.Vars, broken)
	}
	if len(r.rows) != n-1 {
		t.Errorf("%d rows recorded, want %d", len(r.rows), n-1)
	}
	if _, ok := r.rows[broken]; ok {
		t.Errorf("%s has a row although it could not be read again", broken)
	}
	if r.counts.beyond || r.counts.done != r.counts.total || r.counts.total != n {
		t.Errorf("the count reached %d of %d, past the total: %v", r.counts.done, r.counts.total, r.counts.beyond)
	}
}
