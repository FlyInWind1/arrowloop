package plan

import "github.com/junkerderprovinz/arrowloop/internal/state"

// Flipped returns the action that lets the other side win for this file: a
// file new on one side goes to that side's trash, an edit gets the other
// side's version copied back over it, a deleted file is restored and a rename
// is undone where it happened. A conflict has no direction to turn, and
// neither has a record cleared for a file gone from both sides, so those
// report false.
func (a Action) Flipped() (Action, bool) {
	switch a.Kind {
	case Copy:
		have, there := a.from(), a.there()
		if have == nil {
			return Action{}, false
		}
		b := a
		if there == nil {
			b.Kind = Delete
			b.Src, b.Dst = a.Dst, a.Src
			b.SrcPath, b.DstPath = "", have.Path
			b.Reason = because("flipped", "side", a.Dst.String())
			return b, true
		}
		b.Src, b.Dst = a.Dst, a.Src
		b.SrcPath, b.DstPath = there.Path, have.Path
		b.Reason = because("flipped", "side", b.Src.String())
		return b, true

	case Delete:
		have := a.there()
		if have == nil {
			return Action{}, false
		}
		b := a
		b.Kind = Copy
		b.Src, b.Dst = a.Dst, a.Dst.Other()
		b.SrcPath, b.DstPath = have.Path, have.Path
		if name := recorded(a.Prev, b.Dst); name != "" {
			b.DstPath = name
		}
		b.Reason = because("flipped", "side", b.Src.String())
		return b, true

	case Move:
		if a.OldPath == "" || a.OldDstNow == nil {
			return Action{}, false
		}
		// The file goes back to the name it had on the side it was renamed
		// on, which is recorded under the old key.
		renamed := a.Src
		b := Action{
			Kind:       Move,
			Path:       a.OldPath,
			OldPath:    a.Path,
			Src:        a.Dst,
			Dst:        renamed,
			SrcPath:    a.OldDstPath,
			DstPath:    a.OldDstPath,
			OldDstPath: a.SrcPath,
			OldDstNow:  a.from(),
			Prev:       a.Prev,
			Reason:     because("flipped", "side", a.Dst.String()),
		}
		if name := recorded(a.Prev, renamed); name != "" {
			b.DstPath = name
		}
		if renamed == Left {
			b.RightNow = a.OldDstNow
		} else {
			b.LeftNow = a.OldDstNow
		}
		return b, true
	}
	return Action{}, false
}

// recorded is the name a side held the file under when both last agreed, or
// nothing without a record.
func recorded(prev *state.Entry, s Side) string {
	switch {
	case prev == nil:
		return ""
	case s == Left:
		return prev.LeftPath
	default:
		return prev.RightPath
	}
}
