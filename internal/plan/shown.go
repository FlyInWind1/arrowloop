package plan

import (
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// Shown is an action as a preview puts it in front of somebody: what it does
// and between which ends. A run of the rows somebody ticked compares the fresh
// plan with it, since a file can change between the preview and the run.
type Shown struct {
	Kind string `json:"kind"`
	From string `json:"from,omitempty"`
	To   string `json:"to,omitempty"`

	// Versions is what each side held then. Without it only the kind and the
	// ends are compared.
	Versions *Versions `json:"versions,omitempty"`
}

// Versions is what the two sides of a path hold, nil for a side without it.
type Versions struct {
	Left  *Version `json:"left,omitempty"`
	Right *Version `json:"right,omitempty"`
}

// Version tells one state of a file from another. Mod is cut to the second,
// which is as fine as a preview lists it.
type Version struct {
	Size int64     `json:"size"`
	Mod  time.Time `json:"mod"`
}

func versionOf(e *scan.Entry) *Version {
	if e == nil {
		return nil
	}
	return &Version{Size: e.Size, Mod: e.Mod.UTC().Truncate(time.Second)}
}

func (v *Version) still(now *Version, window time.Duration) bool {
	if v == nil || now == nil {
		return v == now
	}
	return Same(Facts{Size: v.Size, Mod: v.Mod}, Facts{Size: now.Size, Mod: now.Mod}, window)
}

// Still reports whether a fresh plan would do to the path what was shown, with
// the files that were shown.
func (s Shown) Still(now Shown, window time.Duration) bool {
	if s.Kind != now.Kind || s.From != now.From || s.To != now.To {
		return false
	}
	if s.Versions == nil || now.Versions == nil {
		return true
	}
	return s.Versions.Left.still(now.Versions.Left, window) && s.Versions.Right.still(now.Versions.Right, window)
}

// Show describes the action the way a preview lists it: the sides for a copy,
// a relocation and a deletion, the old and new name for a move.
func (a Action) Show() Shown {
	s := Shown{Kind: a.Kind.String(), Versions: &Versions{Left: versionOf(a.LeftNow), Right: versionOf(a.RightNow)}}
	switch a.Kind {
	case Copy, Relocate:
		s.From, s.To = a.Src.String(), a.Dst.String()
	case Move:
		s.From, s.To = a.OldDstPath, a.DstPath
	case Delete:
		s.To = a.Dst.String()
	}
	return s
}

// Show describes the directory action the way a preview lists it.
func (d DirAction) Show() Shown {
	return Shown{Kind: d.Kind.String(), To: d.Dst.String()}
}
