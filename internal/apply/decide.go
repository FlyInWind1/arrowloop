package apply

import (
	"context"
	"errors"
	"fmt"
	"path"
	"regexp"
	"time"

	"github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/pathid"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
	"github.com/junkerderprovinz/arrowloop/internal/trash"
)

// runIDLayout is how a run is stamped into the names it leaves behind: the
// trash directory it files into and the copy a conflict sets aside.
const runIDLayout = "20060102-150405"

// copyName matches what conflictName builds: the stem, the side the version
// came from, the run and the extension, which holds no further dot.
var copyName = regexp.MustCompile(`^(.*)\.conflict-(left|right)-(\d{8}-\d{6})(\.[^.]*)?$`)

// SetAside is a version a conflict kept beside the plain file when nobody was
// there to choose, read back from the name conflictName gave it.
type SetAside struct {
	// Copy is where the set-aside version lives, Plain the file it disagreed
	// with, which holds the other side's version.
	Copy  string
	Plain string
	// Side is where this version came from.
	Side plan.Side
	// At is when the run that set it aside began.
	At time.Time
}

// ParseSetAside reads a conflict copy's name back, and reports false for any
// other name.
func ParseSetAside(p string) (SetAside, bool) {
	dir, base := path.Split(p)
	m := copyName.FindStringSubmatch(base)
	if m == nil {
		return SetAside{}, false
	}
	at, err := time.Parse(runIDLayout, m[3])
	if err != nil {
		return SetAside{}, false
	}
	side := plan.Left
	if m[2] == plan.Right.String() {
		side = plan.Right
	}
	return SetAside{Copy: p, Plain: dir + m[1] + m[4], Side: side, At: at}, true
}

// Version is one file as a side holds it right now.
type Version struct {
	Path string
	Size int64
	Mod  time.Time
}

// Open is a conflict still waiting for somebody: both sides hold the plain
// file and the set-aside copy, and nobody has said which version to keep.
type Open struct {
	SetAside
	// Left and Right are the two versions, each read from its own side under
	// whichever name it sits.
	Left, Right Version
	// Why is the plan's reason code for the conflict, such as changedBoth,
	// and empty for a copy set aside before the reason was kept.
	Why string
}

// OpenConflicts lists one job's open conflicts, found in the record, which
// holds a row for every copy the engine sets aside. A file that only has such a
// name was set aside by nobody and is no conflict. One whose copy or plain
// file has gone from either side was dealt with by hand and is left out.
func OpenConflicts(ctx context.Context, ends Ends, db *state.DB, foldCase bool) ([]Open, error) {
	rows, err := db.Containing(ctx, ".conflict-")
	if err != nil {
		return nil, err
	}
	kept, err := db.Kept(ctx)
	if err != nil {
		return nil, err
	}
	why, err := db.AsideReasons(ctx)
	if err != nil {
		return nil, err
	}

	var out []Open
	for _, row := range rows {
		reason, aside := why[row.Path]
		if !aside || kept[row.Path] {
			continue
		}
		pair, err := findPair(ctx, ends, db, row, foldCase)
		if errors.Is(err, errGone) {
			continue
		}
		if err != nil {
			return nil, err
		}
		open := pair.open(ctx)
		open.Why = reason
		out = append(out, open)
	}
	return out, nil
}

// errGone says one of a conflict's four files is not there any more.
var errGone = errors.New("one of the two versions is gone")

// pair is an open conflict with every object it touches opened.
type pair struct {
	SetAside
	copyKey, plainKey string
	// Indexed by plan.Side.
	copies, plains [2]fs.Object
	plainNames     [2]string
	// copyRow and plainRow are what the last run recorded. plainRow is nil for
	// a plain file without a record.
	copyRow  state.Entry
	plainRow *state.Entry
}

// versions is the two versions by side: the set-aside copy on the side it
// came from, the plain file on the other.
func (p pair) versions() [2]fs.Object {
	v := p.plains
	v[p.Side] = p.copies[p.Side]
	return v
}

// stillShown reports a changedError when one of the four files is no longer what
// the last run recorded, or one of the two versions is not what shown holds. The
// choice was made without knowing of the edit it would throw away.
func (p pair) stillShown(ctx context.Context, ends Ends, shown *Shown, opt plan.Options) error {
	now := p.versions()
	for _, side := range []plan.Side{plan.Left, plan.Right} {
		window := opt.Window(opt.ModWindow, ends.side(side))
		for _, held := range []struct {
			obj fs.Object
			row *state.Entry
		}{{p.plains[side], p.plainRow}, {p.copies[side], &p.copyRow}} {
			if held.row == nil || !plan.Same(factsOf(ctx, held.obj), recorded(*held.row, side), window) {
				return &changedError{Path: held.obj.Remote(), Side: side}
			}
		}
		if shown == nil {
			continue
		}
		saw := shown.Left
		if side == plan.Right {
			saw = shown.Right
		}
		// The page gets its times by the second.
		if !plan.Same(factsOf(ctx, now[side]), plan.Facts{Size: saw.Size, Mod: saw.Mod}, max(window, time.Second)) {
			return &changedError{Path: now[side].Remote(), Side: side}
		}
	}
	return nil
}

func factsOf(ctx context.Context, o fs.Object) plan.Facts {
	sum, _ := hashOf(ctx, o, false)
	return plan.Facts{Size: o.Size(), Mod: o.ModTime(ctx), Hash: sum}
}

func recorded(row state.Entry, side plan.Side) plan.Facts {
	if side == plan.Left {
		return plan.Facts{Size: row.LeftSize, Mod: row.LeftMod, Hash: row.LeftHash}
	}
	return plan.Facts{Size: row.RightSize, Mod: row.RightMod, Hash: row.RightHash}
}

func (p pair) open(ctx context.Context) Open {
	version := func(o fs.Object) Version {
		return Version{Path: o.Remote(), Size: o.Size(), Mod: o.ModTime(ctx)}
	}
	v := p.versions()
	return Open{SetAside: p.SetAside, Left: version(v[plan.Left]), Right: version(v[plan.Right])}
}

// ErrNotOpen says no open conflict set aside the copy asked for.
var ErrNotOpen = errors.New("no open conflict set this copy aside")

// OpenConflict finds the open conflict that set the copy called name aside,
// as OpenConflicts lists it, and opens its two versions by side.
func OpenConflict(ctx context.Context, ends Ends, db *state.DB, name string, foldCase bool) (Open, [2]fs.Object, error) {
	rows, err := db.Containing(ctx, ".conflict-")
	if err != nil {
		return Open{}, [2]fs.Object{}, err
	}
	kept, err := db.Kept(ctx)
	if err != nil {
		return Open{}, [2]fs.Object{}, err
	}
	why, err := db.AsideReasons(ctx)
	if err != nil {
		return Open{}, [2]fs.Object{}, err
	}
	for _, row := range rows {
		if aside, ok := ParseSetAside(row.LeftPath); !ok || aside.Copy != name || kept[row.Path] {
			continue
		}
		if _, aside := why[row.Path]; !aside {
			break
		}
		pair, err := findPair(ctx, ends, db, row, foldCase)
		if errors.Is(err, errGone) {
			break
		}
		if err != nil {
			return Open{}, [2]fs.Object{}, err
		}
		return pair.open(ctx), pair.versions(), nil
	}
	return Open{}, [2]fs.Object{}, fmt.Errorf("%w: %s", ErrNotOpen, name)
}

// findPair opens a set-aside copy and its plain file on both sides. The plain
// name is taken from its own record where there is one, because the two sides
// can spell a name differently and the copy was named after the losing side's
// spelling.
func findPair(ctx context.Context, ends Ends, db *state.DB, row state.Entry, foldCase bool) (pair, error) {
	aside, ok := ParseSetAside(row.LeftPath)
	if !ok {
		return pair{}, errGone
	}
	p := pair{SetAside: aside, copyKey: row.Path, plainKey: pathid.Key(aside.Plain, foldCase), copyRow: row}
	p.plainNames = [2]string{aside.Plain, aside.Plain}
	if plain, found, err := db.Get(ctx, p.plainKey); err != nil {
		return pair{}, err
	} else if found {
		p.plainNames = [2]string{plain.LeftPath, plain.RightPath}
		p.plainRow = &plain
	}

	copyNames := [2]string{row.LeftPath, row.RightPath}
	for _, side := range []plan.Side{plan.Left, plan.Right} {
		f := ends.side(side)
		var err error
		if p.copies[side], err = f.NewObject(ctx, copyNames[side]); err != nil {
			return pair{}, missing(err, side, copyNames[side])
		}
		if p.plains[side], err = f.NewObject(ctx, p.plainNames[side]); err != nil {
			return pair{}, missing(err, side, p.plainNames[side])
		}
	}
	return p, nil
}

// missing tells a file that is not there from one that could not be looked at.
func missing(err error, side plan.Side, name string) error {
	if errors.Is(err, fs.ErrorObjectNotFound) || errors.Is(err, fs.ErrorIsDir) {
		return errGone
	}
	return fmt.Errorf("look up %q on the %s side: %w", name, side, err)
}

// Decision answers one open conflict, named by its set-aside copy.
type Decision struct {
	Copy string
	Keep plan.Resolution
	// Shown is what the choice was made on, or nil from a caller that does not
	// say. A version that is another one by now leaves the conflict open.
	Shown *Shown
}

// Shown is the two versions of a conflict as OpenConflicts listed them.
type Shown struct {
	Left, Right Version
}

// Decide carries out what somebody chose for conflicts a run kept both
// versions of, with the outcome a choice before the run gives: the chosen
// version under the plain name on both sides and the other in the trash.
// Keeping both only records the decision, and one that fails becomes a skip.
// A stopped context ends the run with the context's error.
func Decide(ctx context.Context, ends Ends, db *state.DB, decisions []Decision, opt plan.Options, watcher Progress) (Result, error) {
	t := &tally{progress: watcher}
	t.logger, _ = watcher.(Logger)
	t.link.log = t.logged
	t.link.waits = reconnectWaits(opt.ReconnectFor)
	t.total = len(decisions)
	if watcher != nil {
		watcher.Starting(t.total)
	}
	// Every choice but keeping both puts a version into the trash on each side.
	on := map[plan.Side]bool{}
	for _, d := range decisions {
		if d.Keep != plan.KeepBoth && trashKept(ctx) {
			on[plan.Left], on[plan.Right] = true, true
		}
	}
	if err := t.roomToSetAside(ctx, ends, on); err != nil {
		return t.res, err
	}
	asides, err := db.AsideReasons(ctx)
	if err != nil {
		return t.res, err
	}
	runID := time.Now().UTC().Format(runIDLayout)
	rec := recorder{ends: ends, db: db, opt: opt, observe: t.observe}

	for _, d := range decisions {
		err := errGone
		if _, aside := asides[pathid.Key(d.Copy, opt.FoldCase)]; aside {
			err = decide(ctx, ends, rec, d, runID, t)
		}
		var dis *DisagreementError
		switch {
		case err == nil:
		case errors.As(err, &dis):
			return t.res, err
		case ctx.Err() != nil:
			return t.res, ctx.Err()
		case errors.Is(err, errGone):
			t.skip(d.Copy, "", plan.Because("conflictGone"))
		default:
			t.skip(d.Copy, "", whyFailed(ends, nil, "conflict", "stepFailed", err))
		}
	}
	return t.res, nil
}

func decide(ctx context.Context, ends Ends, rec recorder, d Decision, runID string, t *tally) error {
	row, found, err := rec.db.Get(ctx, pathid.Key(d.Copy, rec.opt.FoldCase))
	if err != nil {
		return err
	}
	if !found {
		return errGone
	}
	p, err := findPair(ctx, ends, rec.db, row, rec.opt.FoldCase)
	if err != nil {
		return err
	}
	if d.Keep != plan.KeepBoth {
		if err := p.stillShown(ctx, ends, d.Shown, rec.opt); err != nil {
			return err
		}
	}
	binned := ""
	if trashKept(ctx) {
		binned = NoteBin
	}

	switch {
	case d.Keep == plan.KeepBoth:
		if err := rec.db.Keep(ctx, p.copyKey, time.Now()); err != nil {
			return err
		}

	case chosenSide(d.Keep) == p.Side:
		// The set-aside version wins, so on each side the plain file goes and
		// the copy takes its name, the same two steps chosenSteps takes.
		for _, side := range []plan.Side{plan.Left, plan.Right} {
			f, plain, aside := ends.side(side), p.plains[side], p.copies[side]
			if err := discard(ctx, f, plain, runID); err != nil {
				return fmt.Errorf("get rid of the %s version: %w", side.Other(), err)
			}
			t.count(func(r *Result) { r.Trashed++ })
			t.logged(Entry{Kind: "trash", Side: side.String(), Path: plain.Remote(), Note: binned, Size: plain.Size()})
			if _, err := asScanned(ctx, f, side, p.plainNames[side], nil, rec.opt); err != nil {
				return err
			}
			if err := trash.Move(ctx, f, p.plainNames[side], aside.Remote()); err != nil {
				return fmt.Errorf("put the %s version under the plain name: %w", p.Side, err)
			}
			t.count(func(r *Result) { r.Moved++ })
			t.logged(Entry{Kind: "move", Side: side.String(), Path: p.plainNames[side], Note: aside.Remote(), Size: aside.Size()})
		}
		if err := rec.db.Forget(ctx, p.copyKey); err != nil {
			return err
		}
		if err := rec.settle(ctx, p.plainKey, p.plainNames[plan.Left], p.plainNames[plan.Right], true); err != nil {
			return err
		}

	default:
		for _, side := range []plan.Side{plan.Left, plan.Right} {
			aside := p.copies[side]
			if err := discard(ctx, ends.side(side), aside, runID); err != nil {
				return fmt.Errorf("get rid of the %s version: %w", p.Side, err)
			}
			t.count(func(r *Result) { r.Trashed++ })
			t.logged(Entry{Kind: "trash", Side: side.String(), Path: aside.Remote(), Note: binned, Size: aside.Size()})
		}
		if err := rec.db.Forget(ctx, p.copyKey); err != nil {
			return err
		}
	}

	t.note("conflict", p.Plain, "", d.Keep.String())
	return nil
}

// chosenSide is the side a resolution that picks one keeps.
func chosenSide(r plan.Resolution) plan.Side {
	if r == plan.KeepRight {
		return plan.Right
	}
	return plan.Left
}
