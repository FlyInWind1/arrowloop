package verify

import (
	"context"
	"errors"
	"os"
	"sort"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/hash"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/detach"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/lockprobe"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
)

// Progress is how far a check of every file's content has come, and all it
// takes to go on after a stop.
type Progress struct {
	// After is the key of the last file done, in the order of the keys.
	After string
	// Tries is how often the check stopped at the file after that one.
	Tries int

	Done, Total int

	// Compared counts the files whose content was compared and Unread those
	// that went by size and time only.
	Compared, Unread int

	Found    int
	Findings []Finding
}

// maxTries is how often one file may stop a check before it is passed over. A
// file so big that something always comes between would hold it up for good.
const maxTries = 3

// CheckContent compares the content of every file a job has agreed on, from
// where from left off, and calls saw after each. It reports only
// what no run puts right by itself. An error means the check could not go on,
// because it was stopped or a side went away, and the progress beside it is
// where to go on from.
func CheckContent(ctx context.Context, j job.Job, from Progress, saw func(Progress)) (Progress, error) {
	p, err := gather(ctx, j)
	defer p.close(ctx)
	if err != nil {
		return from, err
	}
	p.common = p.ends[plan.Left].Hashes().Overlap(p.ends[plan.Right].Hashes()).Array()
	p.free = map[plan.Side]bool{
		plan.Left:  job.ReadsWithoutDownload(j.Left),
		plan.Right: job.ReadsWithoutDownload(j.Right),
	}
	return p.goThrough(engine.Configure(ctx, p.settings), from, saw)
}

func (p *pairs) goThrough(ctx context.Context, at Progress, saw func(Progress)) (Progress, error) {
	at.Total = len(p.keys)
	next := sort.Search(len(p.keys), func(i int) bool { return p.keys[i] > at.After })
	for at.Done = next; at.Done < len(p.keys); {
		key := p.keys[at.Done]
		var res result
		if at.Tries >= maxTries {
			res.outcome = unread
		} else {
			var err error
			if res, err = p.look(ctx, key); err != nil {
				if ctx.Err() != nil {
					at.Tries++
				}
				return at, err
			}
		}
		switch res.outcome {
		case compared:
			at.Compared++
		case unread:
			at.Unread++
		}
		if res.finding != nil {
			at.Found++
			if len(at.Findings) < DefaultLimit {
				at.Findings = append(at.Findings, *res.finding)
			}
		}
		at.After, at.Tries = key, 0
		at.Done++
		saw(at)
	}
	return at, nil
}

// outcome is how a check went by one path.
type outcome int

const (
	// passed is a path that is a run's business: new, edited or deleted since
	// the last one, or changing while the check reads it.
	passed outcome = iota
	compared
	unread
)

type result struct {
	outcome outcome
	finding *Finding
}

// look compares the content of one path. Its error means a side cannot be
// reached or the check was stopped.
func (p *pairs) look(ctx context.Context, key string) (result, error) {
	if err := ctx.Err(); err != nil {
		return result{}, err
	}
	l, r := p.files[plan.Left][key], p.files[plan.Right][key]
	row, hasRow, byName := p.row(key)
	if !hasRow || l == nil || r == nil {
		return result{}, nil
	}
	if byName {
		return result{outcome: unread}, nil
	}
	rowLeft, rowRight := halves(row)
	if !passedOver(ctx, l, rowLeft, p.how) || !passedOver(ctx, r, rowRight, p.how) {
		return result{}, nil
	}
	if found, ok := judge(ctx, key, l, r, row, true, p.how); ok && found.Invisible {
		return result{outcome: unread, finding: &found}, nil
	}
	if l.Size < 0 || r.Size < 0 || p.inCloud(plan.Left, l) || p.inCloud(plan.Right, r) {
		return result{outcome: unread}, nil
	}

	same, read, side, err := p.compare(ctx, l, r)
	switch {
	case ctx.Err() != nil:
		return result{}, ctx.Err()
	case err != nil:
		return p.failed(ctx, key, side, err)
	case !read:
		return result{outcome: unread}, nil
	case same:
		return result{outcome: compared}, nil
	}
	return p.differing(ctx, key, l, r, rowLeft, rowRight)
}

func (p *pairs) inCloud(side plan.Side, e *scan.Entry) bool {
	path, local := apply.LocalPath(p.ends[side], e.Path)
	return local && inCloud(path)
}

// compare holds the content of two files against each other: by a checksum
// both sides offer, or else by reading both where that is no download. An
// error comes with the side it is about.
func (p *pairs) compare(ctx context.Context, l, r *scan.Entry) (same, read bool, side plan.Side, err error) {
	// The side with checksums at hand goes first, so that a file it has none
	// for is not read on the other in vain.
	first, second := plan.Left, plan.Right
	if p.ends[first].Features().SlowHash && !p.ends[second].Features().SlowHash {
		first, second = second, first
	}
	entries := map[plan.Side]*scan.Entry{plan.Left: l, plan.Right: r}
	both := func(sum func(plan.Side, rclonefs.Object) (string, error)) (same, read bool, side plan.Side, err error) {
		a, err := sum(first, entries[first].Object())
		if err != nil || a == "" {
			return false, false, first, err
		}
		b, err := sum(second, entries[second].Object())
		if err != nil || b == "" {
			return false, false, second, err
		}
		return a == b, true, first, nil
	}

	for _, kind := range p.common {
		same, read, side, err = both(func(_ plan.Side, o rclonefs.Object) (string, error) { return checksum(ctx, o, kind) })
		if read || err != nil {
			break
		}
	}
	if !read && p.free[plan.Left] && p.free[plan.Right] {
		return both(func(side plan.Side, o rclonefs.Object) (string, error) { return p.md5(ctx, side, o) })
	}
	return same, read, side, err
}

// checksum is what a backend gives for a file, empty where it has none.
func checksum(ctx context.Context, o rclonefs.Object, kind hash.Type) (string, error) {
	sum, err := detach.Until(ctx, func() (string, error) { return o.Hash(ctx, kind) })
	if errors.Is(err, hash.ErrUnsupported) {
		return "", nil
	}
	return sum, err
}

// md5 is the MD5 of a file, for which the file is read where that is no
// download and the backend does not work it out. It is empty for one that
// neither gives.
func (p *pairs) md5(ctx context.Context, side plan.Side, o rclonefs.Object) (string, error) {
	sum, err := checksum(ctx, o, hash.MD5)
	if sum == "" && p.free[side] {
		return scan.ReadSum(ctx, o)
	}
	return sum, err
}

// failed settles a file that could not be read. Reading it once more tells a
// disk that cannot from one that stumbled.
func (p *pairs) failed(ctx context.Context, key string, side plan.Side, err error) (result, error) {
	e := p.files[side][key]
	o, lost := p.fresh(ctx, side, e)
	switch {
	case lost != nil:
		return result{}, lost
	case o == nil:
		return result{}, nil
	case !p.free[side] || lockprobe.WasBusy(err) || denied(err):
		return result{outcome: unread}, nil
	}
	_, err = scan.ReadSum(ctx, o)
	if ctx.Err() != nil {
		return result{}, ctx.Err()
	}
	if err == nil {
		return result{outcome: unread}, nil
	}
	found := finding("unreadable", key, side.String(), true, "side", side.String(), "error", scrub.Secrets(err.Error()))
	return result{outcome: unread, finding: &found}, nil
}

func denied(err error) bool {
	if errors.Is(err, os.ErrPermission) || errors.Is(err, rclonefs.ErrorPermissionDenied) {
		return true
	}
	f := failure.OfError(err)
	return f != nil && f.Code == failure.PermissionDenied
}

// differing settles a pair whose content differs. It takes both checksums
// once more, since one bad read is no reason to alarm anybody.
func (p *pairs) differing(ctx context.Context, key string, l, r *scan.Entry, rowLeft, rowRight plan.Facts) (result, error) {
	sums := map[plan.Side]string{}
	for _, side := range sides {
		o, lost := p.fresh(ctx, side, p.files[side][key])
		if lost != nil || o == nil {
			return result{}, lost
		}
		sum, err := p.md5(ctx, side, o)
		if ctx.Err() != nil {
			return result{}, ctx.Err()
		}
		if err != nil {
			return p.failed(ctx, key, side, err)
		}
		sums[side] = sum
	}
	left, right := sums[plan.Left], sums[plan.Right]
	if left != "" && left == right {
		return result{outcome: compared}, nil
	}
	wasLeft, wasRight := altered(left, rowLeft), altered(right, rowRight)
	if p.how.by == plan.CompareContent && (wasLeft || wasRight) {
		return result{outcome: compared}, nil
	}
	found := changed(key, wasLeft, wasRight, describe(
		plan.Facts{Size: l.Size, Mod: l.Mod, Hash: left}, plan.Facts{Size: r.Size, Mod: r.Mod, Hash: right}))
	return result{outcome: compared, finding: &found}, nil
}

// fresh looks a file up again and is nil for one that is gone or not as it
// was listed. Its error means the side itself does not answer.
func (p *pairs) fresh(ctx context.Context, side plan.Side, e *scan.Entry) (rclonefs.Object, error) {
	f := p.ends[side]
	o, err := f.NewObject(ctx, e.Path)
	if err == nil {
		if plan.Same(plan.Facts{Size: o.Size(), Mod: o.ModTime(ctx)}, plan.Facts{Size: e.Size, Mod: e.Mod}, f.Precision()) {
			return o, nil
		}
		return nil, nil
	}
	// A drive that was pulled out has none of its files either.
	if _, lost := f.List(ctx, ""); lost != nil {
		return nil, lost
	}
	if errors.Is(err, rclonefs.ErrorObjectNotFound) {
		return nil, nil
	}
	return e.Object(), nil
}
