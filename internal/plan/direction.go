package plan

import "context"

// Direction is which way a job is allowed to write.
//
// Both sides are always compared. A one-way direction makes one side the
// source, which is never written to, and rewrites every action to run the
// other way or drops it. Filtering instead would report the far side's edits
// again on every run without ever converging.
type Direction int

const (
	// Both writes both ways; a conflict keeps both versions.
	Both Direction = iota
	// LeftToRight writes only to the right side.
	LeftToRight
	// RightToLeft writes only to the left side.
	RightToLeft
)

func (d Direction) String() string {
	switch d {
	case LeftToRight:
		return "left to right"
	case RightToLeft:
		return "right to left"
	default:
		return "both ways"
	}
}

// ParseDirection reads what a person picked. Anything unrecognised is both
// ways, so an older engine never guesses at a side to overwrite.
func ParseDirection(text string) Direction {
	switch text {
	case "leftToRight", "left to right":
		return LeftToRight
	case "rightToLeft", "right to left":
		return RightToLeft
	default:
		return Both
	}
}

// source is the side a direction reads from and never writes to.
func (d Direction) source() Side {
	if d == RightToLeft {
		return Right
	}
	return Left
}

// enforce rewrites a plan's files so that it only writes to one side, treating
// the source as right:
//
//   - A copy towards the source means the destination changed; the source's
//     version is copied back over it.
//   - A delete on the source means the destination deleted something; it is
//     restored from the source.
//   - A delete on the destination means the source deleted something. Only
//     ModeMirror carries it over; otherwise the destination keeps its copy and
//     the record lets go of the file.
//   - A conflict is won by the source, with nothing kept beside it, except in
//     ModeMove: the destination is an archive there, and its version is set
//     aside rather than overwritten.
//   - In ModeMove a file both sides already hold is taken off the source.
//   - A rename on the source is dropped; the copy the same plan proposes
//     restores the source's naming.
//   - A file the source does not have stays, unless the mode is ModeMirror.
//   - In ModeOnce a file the source has not changed since it was sent is left
//     to the destination, and its record stays, so it is not sent again. In a
//     conflict the destination's version is set aside as in ModeMove.
func enforce(ctx context.Context, p *Plan, dir Direction, mode Mode) {
	if dir == Both {
		return
	}
	src := dir.source()
	dst := src.Other()

	kept := p.Actions[:0]
	for _, a := range p.Actions {
		switch a.Kind {
		case Copy:
			if a.Src == src {
				if mode == ModeMove {
					a.Kind = Relocate
				}
				kept = append(kept, a)
				continue
			}
			if rebuilt, ok := restore(a, src, dst); ok {
				if mode == ModeOnce {
					p.Unchanged++
				} else {
					kept = append(kept, rebuilt)
				}
				continue
			}
			// A file the source does not have.
			if mode == ModeMirror {
				if gone, ok := sweep(a, dst); ok {
					kept = append(kept, gone)
				}
			} else if a.Prev != nil {
				p.Forget = append(p.Forget, a.Path)
			}
		case Conflict:
			if rebuilt, ok := restore(a, src, dst); ok {
				if mode == ModeMove {
					rebuilt.Kind = Relocate
					rebuilt.Aside = true
				}
				if mode == ModeOnce {
					rebuilt.Aside = true
					rebuilt.Reason = a.Reason
				}
				kept = append(kept, rebuilt)
			}
		case Delete:
			// A path gone from both sides only has its record cleared, which
			// writes to neither side.
			if a.LeftNow == nil && a.RightNow == nil {
				kept = append(kept, a)
				continue
			}
			if a.Dst == dst {
				if mode == ModeMirror {
					kept = append(kept, a)
				} else {
					p.Forget = append(p.Forget, a.Path)
				}
				continue
			}
			if mode == ModeOnce {
				p.Unchanged++
			} else if rebuilt, ok := restore(a, src, dst); ok {
				kept = append(kept, rebuilt)
			}
		case Move:
			if a.Dst == dst {
				kept = append(kept, a)
				continue
			}
			// Under its new name on the destination, the file is one the
			// source has never had.
			if mode == ModeMirror {
				if gone, ok := sweep(a, dst); ok {
					kept = append(kept, gone)
				}
			}
		}
	}
	if mode == ModeMove {
		// A job that copied before it was switched to Move holds every file it
		// copied this way.
		for _, a := range p.held {
			kept = append(kept, takeHeld(ctx, a, src))
		}
		agreed := p.Agreed[:0]
		for _, a := range p.Agreed {
			if moved, ok := takeOff(ctx, a, src); ok {
				kept = append(kept, moved)
				continue
			}
			agreed = append(agreed, a)
		}
		p.Agreed = agreed
	}
	p.Actions = kept
}

// holdYoung drops every copy off the source of a file younger than MinAge,
// and counts it. The record is left alone, so the file is new or changed
// again on the next run and goes once it is old enough. In ModeMove that
// includes a file both sides already hold, which would otherwise be recorded
// as agreed and never taken off.
func holdYoung(p *Plan, opt Options) {
	if opt.Direction == Both || opt.MinAge <= 0 {
		return
	}
	src := opt.Direction.source()
	cutoff := opt.now().Add(-opt.MinAge)
	kept := p.Actions[:0]
	for _, a := range p.Actions {
		have := a.LeftNow
		if src == Right {
			have = a.RightNow
		}
		sends := (a.Kind == Copy || a.Kind == Relocate) && a.Src == src
		if sends && have != nil && have.Mod.After(cutoff) {
			p.Young++
			continue
		}
		kept = append(kept, a)
	}
	p.Actions = kept
}

// takeOff rebuilds a pair both sides already hold as a Relocate from the
// source. Only checksums that match qualify it: size and time alone could pair
// two different files, and the copy before the removal would then overwrite
// the destination's.
func takeOff(ctx context.Context, a Action, src Side) (Action, bool) {
	have, there := a.LeftNow, a.RightNow
	if src == Right {
		have, there = a.RightNow, a.LeftNow
	}
	sum := have.Hash(ctx)
	if sum == "" || sum != there.Hash(ctx) {
		return Action{}, false
	}
	return relocate(a, src), true
}

// takeHeld rebuilds a pair neither side changed since it was recorded as a
// Relocate from the source. A record without checksums rests on size and time,
// so the content decides. Where it differs, the source's version is sent and
// the destination's set aside.
func takeHeld(ctx context.Context, a Action, src Side) Action {
	moved := relocate(a, src)
	if a.Prev.LeftHash != "" && a.Prev.LeftHash == a.Prev.RightHash {
		return moved
	}
	l, r := checksums(ctx, a.LeftNow, a.RightNow)
	switch {
	case l == "" || r == "":
		moved.Unproven = true
	case l != r:
		moved.Arrived, moved.Aside = false, true
		moved.Reason = because("oneWay", "side", src.String())
	}
	return moved
}

// relocate rebuilds a pair both sides hold as a Relocate from the source.
func relocate(a Action, src Side) Action {
	have, there := a.LeftNow, a.RightNow
	if src == Right {
		have, there = a.RightNow, a.LeftNow
	}
	a.Kind = Relocate
	a.Src = src
	a.Dst = src.Other()
	a.SrcPath = have.Path
	a.DstPath = there.Path
	a.Arrived = true
	return a
}

// EnforceDirs drops the folder work a one-way job would do on its source.
// Outside ModeMirror a folder gone from the source is only forgotten, as its
// files are, and stays on the destination.
func EnforceDirs(dirs []DirAction, dir Direction, mode Mode) []DirAction {
	if dir == Both {
		return dirs
	}
	dst := dir.source().Other()
	kept := dirs[:0]
	for _, d := range dirs {
		if d.Kind == RemoveDir && d.Dst == dst && mode != ModeMirror {
			d.DstPath = ""
		}
		// Record work writes to neither side and always survives.
		if d.Kind == RecordDir || d.Dst == dst || d.DstPath == "" {
			kept = append(kept, d)
		}
	}
	return kept
}

// sweep rebuilds an action as a deletion on the destination side, for a file
// the source does not hold in ModeMirror. As an ordinary Delete it goes
// through the trash and the mass-delete brake like any other.
func sweep(a Action, dst Side) (Action, bool) {
	live := a.LeftNow
	if dst == Right {
		live = a.RightNow
	}
	if live == nil {
		return Action{}, false
	}
	a.Kind = Delete
	a.Src = dst.Other()
	a.Dst = dst
	a.SrcPath = ""
	a.DstPath = live.Path
	a.OldDstPath = ""
	a.OldDstNow = nil
	a.Resolve = KeepBoth
	a.Reason = because("mirror", "side", dst.Other().String())
	return a, true
}

// restore rebuilds an action as a copy from the source side, or reports that
// there is nothing on the source side to copy.
func restore(a Action, src, dst Side) (Action, bool) {
	have, there := a.LeftNow, a.RightNow
	if src == Right {
		have, there = a.RightNow, a.LeftNow
	}
	if have == nil {
		return Action{}, false
	}
	a.Kind = Copy
	a.Src = src
	a.Dst = dst
	a.SrcPath = have.Path
	a.DstPath = target(have, there)
	a.OldDstPath = ""
	a.Resolve = KeepBoth
	a.Reason = because("oneWay", "side", src.String())
	return a, true
}
