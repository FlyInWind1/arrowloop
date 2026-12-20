// Package plan turns "what both sides look like now" plus "what they agreed on
// last time" into an ordered list of actions, without touching anything.
//
// The plan is built separately from applying it, so it can be shown to the
// user before anything moves and the safety brakes can be measured against it.
package plan

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"math"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// Side names one end of a sync job.
type Side int

// The two ends. Left is conventionally the local side, but nothing in the
// engine depends on that.
const (
	Left Side = iota
	Right
)

// Reason is why an action or skip happens, as the English sentence the command
// line and the log print and as a code with values that an interface can
// translate. Translating here would tie the log to whichever language a reader
// last used.
type Reason struct {
	Code string            `json:"code"`
	Vars map[string]string `json:"vars,omitempty"`
	Text string            `json:"text"`
}

// reasonText is the English wording of every reason the engine gives. An
// interface carries the same set keyed by the same codes.
var reasonText = map[string]string{
	"newOnSide":        "The file is new on the {side}.",
	"changedOnSide":    "The file changed on the {side}.",
	"changedBothSame":  "The file changed on both sides to the same content.",
	"changedBoth":      "The file changed on both sides.",
	"deletedOnSide":    "The file was deleted on the {side}.",
	"restoredOnSide":   "The file was deleted on the {other} and then edited on the {side}, so it comes back.",
	"renamedOnSide":    "The file was renamed on the {side}.",
	"collision":        "The {side} side holds {names}, which the other side may not be able to tell apart. Rename one of them.",
	"settling":         "The file changed on the {side} less than {period} ago. It waits until the file settles.",
	"goneBoth":         "The file is gone on both sides, so its record is dropped.",
	"appearedSame":     "The file appeared on both sides with the same content.",
	"appearedDiffer":   "The file appeared on both sides with different content.",
	"fileBoth":         "The file is on both sides.",
	"dirBoth":          "The folder is on both sides.",
	"dirNewOnSide":     "The folder is new on the {side}.",
	"dirRemovedOnSide": "The folder was removed on the {side}.",
	"dirGoneBoth":      "The folder is gone on both sides, so its record is dropped.",

	// Reasons found while running rather than while deciding. They carry the
	// backend's own error as a value.
	"stepFailed":         "{what} failed: {error}. The next run tries again.",
	"removeDirFailed":    "The folder could not be removed: {error}. It stays where it is.",
	"heldOpen":           "Another program holds the file open on the {side}. It waits until the file is closed.",
	"heldOpenDuring":     "{what} failed because another program held the file open: {error}. The next run tries again.",
	"heldOpenAdmin":      "Another program holds the file open on the {side}. Running as a service with administrator rights, ArrowLoop would copy it from a shadow copy.",
	"heldOpenDeclined":   "Another program holds the file open on the {side}. ArrowLoop did not get administrator rights for this run, so it could not copy the file from a shadow copy.",
	"snapshotFailed":     "Another program holds the file open on the {side}, and no shadow copy could be made to read it from: {error}.",
	"unverified":         "{what} finished, but there is no checksum on the {side}, and this job insists on one. The next run tries again.",
	"changedDuring":      "The file changed on the {side} while this run was going. The next run tries again.",
	"inFlux":             "The file was being written on the {side} while it was copied, in {runs} runs in a row. It waits for the next run. {details}",
	"writtenWhileCopied": "The file was being written on the {side} while it was copied. The next run tries again. {details}",
	"unsupported":        "The {kind} on the {side} is something this engine does not carry.",
	"cloudOnly":          "{what} failed because the file is only a placeholder of a cloud client, which could not download it: {error}. Keep the file on this device in the cloud client. The next run tries again.",
	"linkInWay":          "The folder {folder} is a link to another folder, and a run changes nothing through a link. Put a real folder there, or leave it out of the job.",
	"sealed":             "The folder is locked on the {side}. OneDrive hands its Personal Vault to no app, so the folder is left out.",
	"hidden":             "This folder on the {side} is closed to every app, like other apps' folders in Android/data, so it is left out.",
	"unreadable":         "The folder could not be read on the {side}, so this run leaves it alone on both sides.",
	"vanished":           "The folder disappeared from the {side} while it was being read, so this run leaves it alone on both sides.",
	"recordFailed":       "The record could not be written: {error}. The next run tries again.",
	"oneWay":             "This job only copies what is on the {side} to the other side, so the version on the {side} stands.",
	"mirror":             "The file is not on the {side}, which this job mirrors.",
	"conflictGone":       "One of the two versions is gone, so there is nothing left to decide.",
	"takenBack":          "The version on the {side} is copied back, since a safety brake refused the change.",
	"flipped":            "Turned around in the preview, so the {side} side wins.",

	// What the check after a run found, when the job asks for one.
	"afterCheckSame":    "Checked both sides after the run: they match.",
	"afterCheckCarried": "Checked both sides after the run: one more pass carried what was still to do ({count}), and they match now.",
	"afterCheckWaiting": "Checked both sides after the run: only the deletions waiting for you are left ({count}).",
	"afterCheckDiffer":  "Checked both sides after the run: they still differ ({count}). The run's list names each file.",
	"afterCheckFailed":  "Could not check both sides after the run: {error}.",
	"stillDiffers":      "The two sides still differ here after the run and one more pass. The next run tries again.",

	// What a run says about its connection to a side while it waits for one
	// that was lost.
	"connectionLost":  "The connection was lost: {error}.",
	"connectionRetry": "Trying again in {period}, attempt {attempt} of {attempts}.",
	"connectionBack":  "The connection is back, and the run carries on.",
	"connectionGone":  "The connection was still gone after attempt {attempts} of {attempts}, the most this job allows, so the run stopped.",

	// What a run says about reading both sides before it decides anything.
	"listed":       "Files on the {side}: {files}, listed in {period}.",
	"comparing":    "Files to compare: {files}.",
	"checksumRead": "Read to its end for a checksum in {period}.",
	"compared":     "Done in {period}. Files read for a checksum: {checksums}.",
}

// String is the English sentence, so %s and %v print the sentence rather than
// the struct.
func (r Reason) String() string { return r.Text }

// Because builds a reason from a code and its values, for the stages that
// discover one while running rather than while deciding.
func Because(code string, pairs ...string) Reason { return because(code, pairs...) }

// because builds a reason from a code and alternating keys and values. A code
// without wording falls back to the code itself, so a missing sentence shows
// instead of printing nothing. A sentence that opens with a value, such as
// the step that failed, starts with a capital all the same.
func because(code string, pairs ...string) Reason {
	vars := make(map[string]string, len(pairs)/2)
	for i := 0; i+1 < len(pairs); i += 2 {
		vars[pairs[i]] = pairs[i+1]
	}
	// Windows ends its error texts in a period and breaks some across lines,
	// and each sentence puts its own period after the error.
	if e, ok := vars["error"]; ok {
		vars["error"] = strings.TrimSuffix(lineBreaks.Replace(e), ".")
	}
	template, worded := reasonText[code]
	if !worded || template == "" {
		return Reason{Code: code, Vars: vars, Text: code}
	}
	return Reason{Code: code, Vars: vars, Text: capitalized(fill(template, vars))}
}

var lineBreaks = strings.NewReplacer("\r\n", " ", "\n", " ")

func capitalized(text string) string {
	first, size := utf8.DecodeRuneInString(text)
	return string(unicode.ToUpper(first)) + text[size:]
}

// fill substitutes {name} for the value of name.
func fill(template string, vars map[string]string) string {
	if template == "" {
		return ""
	}
	out := template
	for name, value := range vars {
		out = strings.ReplaceAll(out, "{"+name+"}", value)
	}
	return out
}

func (s Side) String() string {
	if s == Left {
		return "left"
	}
	return "right"
}

// Other returns the opposite side.
func (s Side) Other() Side {
	if s == Left {
		return Right
	}
	return Left
}

// Kind is what an action does.
type Kind int

// The five things that can happen to a file.
const (
	Copy     Kind = iota // bring one side's version over to the other
	Delete               // remove on one side because the other side removed it
	Move                 // apply a rename the other side made
	Conflict             // both sides changed it differently, keep both

	// Relocate copies to the other side and then removes the file from this
	// one, as a job in Move mode does. Being one action, the removal cannot
	// run unless the copy succeeded, and a preview shows one line.
	Relocate
)

func (k Kind) String() string {
	switch k {
	case Copy:
		return "copy"
	case Delete:
		return "delete"
	case Move:
		return "move"
	case Relocate:
		return "relocate"
	default:
		return "conflict"
	}
}

// Action is one change to make. Path is the matching key and is never handed
// to a backend; SrcPath, DstPath and OldDstPath are the names as each side
// spells them.
type Action struct {
	Kind   Kind
	Path   string
	Src    Side
	Dst    Side
	Reason Reason

	SrcPath    string // Copy and Conflict: what the source side calls it
	DstPath    string // what the destination side should call it afterwards
	OldDstPath string // Move: where the destination side currently keeps it
	OldPath    string // Move: the matching key the file was recorded under before the rename

	LeftNow   *scan.Entry
	RightNow  *scan.Entry
	OldDstNow *scan.Entry // Move: what the scan saw under OldDstPath
	Prev      *state.Entry

	// Resolve applies only to a conflict. Its zero value is KeepBoth, which is
	// what an unattended run does unless the job lets the newer version win.
	Resolve Resolution

	// Aside applies to a Copy or a Relocate: the destination's version is moved
	// to a conflict name before the copy lands, because it lives nowhere else.
	Aside bool

	// Arrived applies only to a Relocate: the destination already holds the
	// source's content, so nothing is sent and only the source's file goes.
	Arrived bool

	// Unproven applies to an Arrived one that rests on size and time alone. Both
	// files are read before the source's goes, and where they differ the
	// source's is sent after all, as with Aside.
	Unproven bool
}

// Resolution is what to do with the two versions of a file that disagree.
type Resolution int

const (
	// KeepBoth gives the newer version the plain name on both sides and keeps
	// the older one beside it.
	KeepBoth Resolution = iota
	// KeepLeft and KeepRight are set by a person or by NewerWins. The losing
	// version still goes to the trash.
	KeepLeft
	KeepRight
)

func (r Resolution) String() string {
	switch r {
	case KeepLeft:
		return "keep left"
	case KeepRight:
		return "keep right"
	default:
		return "keep both"
	}
}

// ParseResolution reads what a person picked. Anything unrecognised keeps both
// versions, so an older engine never guesses at a newer interface's choice.
func ParseResolution(text string) Resolution {
	switch text {
	case "left", "keep left":
		return KeepLeft
	case "right", "keep right":
		return KeepRight
	default:
		return KeepBoth
	}
}

// Names returns the path each side ends up holding once this action has run.
func (a Action) Names() (left, right string) {
	if a.Src == Left {
		return a.SrcPath, a.DstPath
	}
	return a.DstPath, a.SrcPath
}

// Skip is a path the run left alone, with the reason. It is postponed work:
// the state row stays untouched so the next run reconsiders it.
type Skip struct {
	Path   string
	Reason Reason
}

// Plan is the full set of changes for one run.
type Plan struct {
	Actions   []Action
	Unchanged int
	// Agreed lists paths that need no work but whose state row should be
	// written, because both sides produced the same file independently.
	Agreed []Action
	// Forget lists keys whose state row goes while both sides stay as they
	// are, such as a file a one-way job leaves on the destination after the
	// source deleted it.
	Forget  []string
	Skipped []Skip
	// PassedOver lists folders a side never lets the job open, such as
	// OneDrive's Personal Vault. Unlike a skip it is not postponed: no later
	// run will get further, so a run does not count it as left for later.
	PassedOver []Skip
	// Dirs is empty unless the job syncs empty directories, which needs both
	// sides to be able to hold one.
	Dirs []DirAction
	// Waiting names the files and folders whose deletion waits for somebody to
	// confirm it, as the side about to lose them calls them.
	Waiting []string
	// ConfirmDeletes says the job waits for such a confirmation.
	ConfirmDeletes bool
	// Young counts the files a one-way job keeps on its source until they
	// reach MinAge. They are not skips: waiting is what the job was told to
	// do, so a run does not report them as left for later.
	Young int

	// held lists the pairs neither side changed since they were recorded,
	// which Move mode still takes off the source.
	held []Action

	// holding says the plan lets its deletions wait.
	holding bool

	// FolderIDs is the directory etag table gathered while preparing, one row
	// per directory both sides can hold. It is nil when incremental scanning
	// is off. The engine persists it after a successful apply; a failed run
	// never reaches the write, so the next run falls back to a full listing.
	FolderIDs []state.FolderID
}

// CompareBy is what tells a job that a file changed.
type CompareBy string

const (
	// CompareAuto goes by checksums where a side keeps them and by size and
	// modification time elsewhere.
	CompareAuto CompareBy = ""
	// CompareSize goes by the size alone, so an edit that keeps it is not seen.
	CompareSize CompareBy = "size"
	// CompareContent goes by the content, reading each file whole where a side
	// keeps no checksums.
	CompareContent CompareBy = "content"
	// CompareName goes by the name alone, so a file both sides hold is left as
	// it is on each.
	CompareName CompareBy = "name"
)

// ParseCompareBy reads the setting as a job file or the command line has it.
func ParseCompareBy(s string) (CompareBy, error) {
	switch by := CompareBy(s); by {
	case CompareAuto, "auto":
		return CompareAuto, nil
	case CompareSize, CompareContent, CompareName:
		return by, nil
	}
	return CompareAuto, errors.New("it has to be auto, size, content or name")
}

// Options is the per-job settings shared by the comparison and the apply stage.
type Options struct {
	// Direction is which way this job may write. The zero value is both ways.
	Direction Direction

	// Mode is what a one-way job does beyond copying: nothing, mirror, or
	// move. The zero value is ModeSync, which deletes nothing on its own.
	Mode Mode

	// Transfers is how many files may be copied at the same time.
	Transfers int

	// ModWindow is how far two modification times may differ and still count
	// as the same instant (exFAT stores two-second resolution). It only
	// applies when a side cannot produce a hash.
	ModWindow time.Duration

	// CompareBy is what tells the job that a file changed. Anything but
	// CompareAuto takes no notice of the times a remote side gives, which some
	// backends make up. The times of a disk on this machine still say whether
	// a file was written to a moment ago.
	CompareBy CompareBy

	// QuietPeriod is how long a file has to sit unchanged before the engine
	// touches it, so a file still being saved is not copied half-written.
	QuietPeriod time.Duration

	// MinAge holds a file on the source of a one-way job until its
	// modification time is this far in the past, as rclone's --min-age does.
	// A two-way job ignores it: a file one side keeps out of sight would look
	// deleted there. Zero sends every file.
	MinAge time.Duration

	// Now is the reference point for QuietPeriod and MinAge. Zero means
	// time.Now.
	Now time.Time

	// FoldCase records whether this job matches names case-insensitively,
	// derived from the two backends (see pathid.Key).
	FoldCase bool

	// BrakePercent trips the mass-delete brake when a single run would delete
	// more than this share of the known files. Zero disables the brake.
	BrakePercent int

	// ChangePercent trips the mass-change brake when a single run would
	// overwrite more than this share of the known files, which is what a tree
	// encrypted in place looks like. Zero disables the brake.
	ChangePercent int

	// BrakeFloor is a number of deletions, or of overwrites, at or below which
	// neither brake trips, so a tiny job is not blocked by its own arithmetic.
	BrakeFloor int

	// AllowEmpty plans against a side that lists nothing as against any other,
	// without the guard that takes it for a disk that is away.
	AllowEmpty bool

	// ConfirmDeletes takes every deletion out of the plan until somebody
	// confirms it, and Confirming leaves them in for the preview that asks and
	// for the run of the rows ticked there.
	ConfirmDeletes bool
	Confirming     bool

	// Approved holds the marks of changes a brake refused and somebody then
	// allowed. A brake lets a plan with one of these marks through, so the
	// approval covers what was shown and nothing that happened since.
	Approved []string

	// Unbraked plans past every brake, for the run that takes a refused
	// change back. It destroys nothing, so there is nothing to brake.
	Unbraked bool

	// NewerWins decides a conflict for the version changed last, as if a
	// person had picked it, so the other goes to the trash. Two times within
	// ModWindow of each other cannot be told apart and keep both.
	NewerWins bool

	// ReconnectFor is how long a run waits for a lost connection, trying it
	// again meanwhile, before it stops. Zero takes the default.
	ReconnectFor time.Duration
}

// DefaultOptions is what the command line uses when nothing is given.
func DefaultOptions() Options {
	return Options{
		Transfers:     4,
		ModWindow:     2 * time.Second,
		QuietPeriod:   5 * time.Second,
		BrakePercent:  50,
		ChangePercent: 50,
		BrakeFloor:    10,
		ReconnectFor:  3 * time.Minute,
	}
}

func (o Options) now() time.Time {
	if o.Now.IsZero() {
		return time.Now()
	}
	return o.Now
}

// Window is how far two times f gives for one file may differ while the file
// counts as untouched: window, or as much as f rounds them by. It is
// fs.ModTimeNotSupported where the job goes by no time of f.
func (o Options) Window(window time.Duration, f fs.Info) time.Duration {
	if o.CompareBy != CompareAuto && !f.Features().IsLocal {
		return fs.ModTimeNotSupported
	}
	return max(window, f.Precision())
}

// Brake names the safety brake that refused a run.
type Brake string

// The three brakes. An emptied side is its own brake because nothing can be
// planned against it.
const (
	BrakeDelete Brake = "delete"
	BrakeChange Brake = "change"
	BrakeEmpty  Brake = "empty"
)

// BrakeError is returned when a run would delete or overwrite an implausible
// share of the tree. It carries enough detail for the user to judge the
// refusal.
type BrakeError struct {
	Kind    Brake
	Count   int
	Known   int
	Percent int
	Sample  []string

	// Paths names every file the brake counted, as the side about to be
	// written calls it. OnLeft and OnRight say how many of them each side
	// would lose or have overwritten.
	Paths   []string
	OnLeft  int
	OnRight int

	// Mark identifies exactly this set of changes to these versions of the
	// files; see Options.Approved.
	Mark string
}

func (e *BrakeError) Error() string {
	share := e.Count * 100 / max(e.Known, 1)
	if e.Kind == BrakeChange {
		return fmt.Sprintf("mass-change brake: this run would overwrite %d of %d known files (%d%%, limit %d%%); first paths: %v",
			e.Count, e.Known, share, e.Percent, e.Sample)
	}
	return fmt.Sprintf("mass-delete brake: this run would delete %d of %d known files (%d%%, limit %d%%); first paths: %v",
		e.Count, e.Known, share, e.Percent, e.Sample)
}

// EmptySideError is returned when a side lists nothing while the state says it
// used to hold files, or while it is the source of a mirror whose destination
// holds some. A disk that failed to mount lists empty, and believing it would
// delete everything on the other side.
type EmptySideError struct {
	Side  Side
	Known int
	// Held is what the other side holds, given when there is no record.
	Held int

	// files sums up what the other side would lose.
	files string
}

func (e *EmptySideError) Error() string {
	if e.Known == 0 {
		return fmt.Sprintf("the %s side lists no files at all, and mirroring it would delete the %d files on the %s side; refusing (is it mounted?)",
			e.Side, e.Held, e.Side.Other())
	}
	return fmt.Sprintf("the %s side lists no files at all, but %d were known there last time; refusing to treat this as a deletion (is it mounted?)",
		e.Side, e.Known)
}

// Mark identifies this refusal; see Options.Approved.
func (e *EmptySideError) Mark() string {
	return fmt.Sprintf("empty:%s:%d:%d:%s", e.Side, e.Known, e.Held, e.files)
}

// GoneError is returned when the folder a side lives in on this machine is not
// there. A drive that was pulled out or a share that dropped is away, not
// emptied, so nothing is planned or carried out against it.
type GoneError struct {
	Side Side
	// Root is the missing folder, as this machine names it.
	Root string
}

func (e *GoneError) Error() string {
	return fmt.Sprintf("the %s side is not there: %s", e.Side, e.Root)
}

// status is how one side changed since the last agreement.
type status int

const (
	absent    status = iota // not there now, and not known before
	created                 // appeared since the last run
	unchanged               // there and identical to the last agreement
	modified                // there but different from the last agreement
	deleted                 // known before, gone now
)

// Facts is the minimum needed to compare two versions of a file. The apply
// stage uses the same comparison to check that two sides ended up equal.
type Facts struct {
	Size int64
	Mod  time.Time
	Hash string
}

// Same reports whether two versions of a file are the same content. When both
// have a hash the modification time is ignored, so two edits within the window
// that keep the length are still told apart.
func Same(a, b Facts, window time.Duration) bool {
	if a.Hash != "" && b.Hash != "" {
		return a.Size == b.Size && a.Hash == b.Hash
	}
	// Google Drive reports -1 for a native document it exports on the fly, so
	// for that side the time is all there is to compare.
	if a.Size != b.Size && a.Size >= 0 && b.Size >= 0 {
		return false
	}
	if window == fs.ModTimeNotSupported {
		return true
	}
	diff := a.Mod.Sub(b.Mod)
	if diff < 0 {
		diff = -diff
	}
	return diff <= window
}

// Across is the window for comparing a file on one backend with its copy on
// another. Where either keeps no modification times, as MEGA gives a file the
// moment it was uploaded, only the size is left to compare, as in rclone.
func Across(window time.Duration, a, b fs.Info) time.Duration {
	if a.Precision() == fs.ModTimeNotSupported || b.Precision() == fs.ModTimeNotSupported {
		return fs.ModTimeNotSupported
	}
	return window
}

// Build compares both sides against the last agreed state. For a one-way job it
// rewrites the result to write only away from the source.
func Build(ctx context.Context, left, right *scan.Listing, prev map[string]state.Entry, opt Options) (*Plan, error) {
	mirror := opt.Direction != Both && opt.Mode == ModeMirror
	from, to := left, right
	if opt.Direction.source() == Right {
		from, to = right, left
	}
	// An emptied side somebody accepted deletes everything on the other one,
	// which is what they were shown, so the brakes stay out of that run too.
	emptied := emptySide(left, right, from, to, len(prev), opt)
	if emptied != nil && !opt.Unbraked && !opt.AllowEmpty {
		full := left
		if emptied.Side == Left {
			full = right
		}
		emptied.files = opt.sumLost(full.Files, prev, mirror)
		if !slices.Contains(opt.Approved, emptied.Mark()) {
			return nil, emptied
		}
		opt.Unbraked = true
	}

	out := &Plan{ConfirmDeletes: opt.ConfirmDeletes}
	blocked := map[string]bool{}
	for side, listing := range map[Side]*scan.Listing{Left: left, Right: right} {
		for _, c := range listing.Collisions {
			blocked[c.Key] = true
			out.Skipped = append(out.Skipped, Skip{
				Path:   c.Key,
				Reason: because("collision", "side", side.String(), "names", fmt.Sprint(c.Paths)),
			})
		}
	}

	paths := make(map[string]struct{}, len(left.Files)+len(right.Files)+len(prev))
	for p := range left.Files {
		paths[p] = struct{}{}
	}
	for p := range right.Files {
		paths[p] = struct{}{}
	}
	for p := range prev {
		paths[p] = struct{}{}
	}

	ordered := make([]string, 0, len(paths))
	for p := range paths {
		if blocked[p] {
			continue
		}
		ordered = append(ordered, p)
	}
	sort.Strings(ordered)

	// A checksum can take minutes on a large file, so the file being read
	// stands where the count alone would look stuck.
	done, total := 0, len(ordered)
	ctx = scan.WithSumming(ctx, func(path string) {
		scan.Report(ctx, scan.Reading{Stage: scan.StageCompare, Done: done, Total: total, Path: path, Summing: true})
	})

	for i, p := range ordered {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		done = i
		scan.Report(ctx, scan.Reading{Stage: scan.StageCompare, Done: i, Total: total, Path: p})
		l, hasL := left.Files[p]
		r, hasR := right.Files[p]
		s, hasPrev := prev[p]
		// Any other comparison has yet to decide whether the two are the same.
		if s.NameOnly && opt.CompareBy != CompareName && hasL && hasR {
			s, hasPrev = state.Entry{}, false
		}

		by := opt
		if opt.CompareBy == CompareName && hasPrev {
			switch {
			// The name says nothing about a copy that may have been torn.
			case s.InFlux:
				by.CompareBy = CompareContent
			// Taking over a deletion must not take an edit with it.
			case !hasL || !hasR:
				by.CompareBy = CompareSize
			}
		}
		sum := cmp.Or(s.LeftHash, s.RightHash)
		lState := classify(ctx, l, hasL, hasPrev, Facts{s.LeftSize, s.LeftMod, s.LeftHash}, sum, by)
		rState := classify(ctx, r, hasR, hasPrev, Facts{s.RightSize, s.RightMod, s.RightHash}, sum, by)

		var prevPtr *state.Entry
		if hasPrev {
			copyOf := s
			prevPtr = &copyOf
		}
		base := Action{Path: p, LeftNow: l, RightNow: r, Prev: prevPtr}

		if lState == unchanged && rState == unchanged {
			var same, read bool
			if opt.CompareBy == CompareContent && l.Size == r.Size && l.Size >= 0 {
				same, read = sameContent(ctx, l, r)
			}
			moves := opt.Mode == ModeMove && opt.Direction != Both
			switch {
			case read && !same:
				out.Actions = append(out.Actions, conflictAction(base, because("changedBoth"), opt))
				continue
			// The sizes match and nothing says the content does, so the move
			// has to find that out before the source goes.
			case moves && opt.CompareBy != CompareAuto && !read:
				out.Agreed = append(out.Agreed, alike(base, l, r, because("fileBoth")))
				continue
			// The record gains the checksum the next run compares with.
			case read && sum == "" && !moves:
				out.Agreed = append(out.Agreed, alike(base, l, r, because("fileBoth")))
				continue
			}
			if moves {
				out.held = append(out.held, alike(base, l, r, because("fileBoth")))
				continue
			}
			out.Unchanged++
			continue
		}
		if why, tooSoon := settling(l, r, opt); tooSoon {
			out.Skipped = append(out.Skipped, Skip{Path: p, Reason: why})
			continue
		}

		// A record left by a copy that seemed to change on the way matches
		// no source, so the source reads as changed. Where both sides now
		// hold the same file, the copy arrived whole and only needs its row.
		if s.InFlux && hasL && hasR && sameAfterFlux(ctx, l, r, opt) {
			out.Agreed = append(out.Agreed, alike(base, l, r, because("changedBothSame")))
			continue
		}

		switch {
		// Both sides forgot about it. Drop the row.
		case lState == deleted && rState == deleted:
			act := base
			act.Kind = Delete
			act.Dst = Left // no side is touched; apply only clears the state row
			act.Reason = because("goneBoth")
			act.LeftNow, act.RightNow = nil, nil
			out.Actions = append(out.Actions, act)

		// One side has it and nothing was ever agreed: a plain new file.
		case lState == created && rState == absent:
			out.Actions = append(out.Actions, copyAction(base, Left, because("newOnSide", "side", "left")))
		case rState == created && lState == absent:
			out.Actions = append(out.Actions, copyAction(base, Right, because("newOnSide", "side", "right")))

		// Both sides produced the file independently.
		case lState == created && rState == created:
			if sameLive(ctx, l, r, opt, false) {
				out.Agreed = append(out.Agreed, alike(base, l, r, because("appearedSame")))
			} else {
				out.Actions = append(out.Actions, conflictAction(base, because("appearedDiffer"), opt))
			}

		// One side edited, the other did not.
		case lState == modified && rState == unchanged:
			out.Actions = append(out.Actions, copyAction(base, Left, because("changedOnSide", "side", "left")))
		case rState == modified && lState == unchanged:
			out.Actions = append(out.Actions, copyAction(base, Right, because("changedOnSide", "side", "right")))

		// Both edited.
		case lState == modified && rState == modified:
			if sameLive(ctx, l, r, opt, true) {
				out.Agreed = append(out.Agreed, alike(base, l, r, because("changedBothSame")))
			} else {
				out.Actions = append(out.Actions, conflictAction(base, because("changedBoth"), opt))
			}

		// One side deleted, the other left it alone.
		case lState == deleted && rState == unchanged:
			out.Actions = append(out.Actions, deleteAction(base, Right, because("deletedOnSide", "side", "left")))
		case rState == deleted && lState == unchanged:
			out.Actions = append(out.Actions, deleteAction(base, Left, because("deletedOnSide", "side", "right")))

		// One side deleted while the other edited. The edit wins, because a
		// restored file can be deleted again by hand but a lost edit cannot
		// be recovered.
		case lState == deleted && rState == modified:
			out.Actions = append(out.Actions, copyAction(base, Right, because("restoredOnSide", "side", "right", "other", "left")))
		case rState == deleted && lState == modified:
			out.Actions = append(out.Actions, copyAction(base, Left, because("restoredOnSide", "side", "left", "other", "right")))

		default:
			return nil, fmt.Errorf("unreachable comparison for %q: left=%v right=%v", p, lState, rState)
		}
	}

	done = total
	detectRenames(ctx, out, opt.Direction)
	enforce(ctx, out, opt.Direction, opt.Mode)
	holdYoung(out, opt)
	scan.Report(ctx, scan.Reading{Stage: scan.StageCompare, Done: total, Total: total})

	// The brake weighs the plan after enforce, which adds a mirror's
	// deletions. With no record yet, a mirror weighs them against what the
	// destination holds.
	holdDeletes(out, opt)
	known := len(prev)
	if known == 0 && mirror {
		known = len(to.Files)
	}
	if err := checkBrakes(out, known, opt); err != nil {
		return nil, err
	}
	return out, nil
}

// holdDeletes lets the plan's deletions wait on a job that wants them
// confirmed, unless this plan is the one to confirm or somebody approved them
// when a brake refused them.
func holdDeletes(p *Plan, opt Options) {
	if !opt.ConfirmDeletes || opt.Confirming || opt.Unbraked || slices.Contains(opt.Approved, weigh(p, BrakeDelete, opt).Mark) {
		return
	}
	p.holding = true
	p.Actions = slices.DeleteFunc(p.Actions, func(a Action) bool {
		if !a.Deletes() {
			return false
		}
		p.Waiting = append(p.Waiting, a.DstPath)
		return true
	})
}

// SetDirs gives the plan its folders. Where the deletions wait, the folders to
// remove wait with them.
func (p *Plan) SetDirs(dirs []DirAction) {
	if p.holding {
		dirs = slices.DeleteFunc(dirs, func(d DirAction) bool {
			if !d.Removes() {
				return false
			}
			p.Waiting = append(p.Waiting, d.DstPath)
			return true
		})
	}
	p.Dirs = dirs
}

// Deletions names what the plan deletes, as Waiting does.
func (p *Plan) Deletions() []string {
	var out []string
	for _, a := range p.Actions {
		if a.Deletes() {
			out = append(out, a.DstPath)
		}
	}
	for _, d := range p.Dirs {
		if d.Removes() {
			out = append(out, d.DstPath)
		}
	}
	return out
}

// emptySide reports a side that lists nothing where files are expected, or nil.
// ModeOnce expects none on its destination, which may be cleared out between
// runs.
func emptySide(left, right, from, to *scan.Listing, known int, opt Options) *EmptySideError {
	oneWay, src := opt.Direction != Both, opt.Direction.source()
	if known > 0 {
		for _, side := range []Side{Left, Right} {
			listing := left
			if side == Right {
				listing = right
			}
			if oneWay && opt.Mode == ModeOnce && side != src {
				continue
			}
			if len(listing.Files) == 0 {
				return &EmptySideError{Side: side, Known: known}
			}
		}
	}
	if oneWay && opt.Mode == ModeMirror && len(from.Files) == 0 && len(to.Files) > 0 {
		return &EmptySideError{Side: src, Held: len(to.Files)}
	}
	return nil
}

// settling reports whether a file is still being written to, and should
// therefore be left where it is until the next run.
func settling(l, r *scan.Entry, opt Options) (Reason, bool) {
	if opt.QuietPeriod <= 0 {
		return Reason{}, false
	}
	now := opt.now()
	cutoff := now.Add(-opt.QuietPeriod)
	// A time further ahead than a clock a little fast would put it comes from
	// a wrong clock, and waiting for it would postpone the file until then.
	horizon := now.Add(opt.QuietPeriod)
	for side, e := range map[Side]*scan.Entry{Left: l, Right: r} {
		if e == nil || !e.Mod.After(cutoff) || e.Mod.After(horizon) || (opt.CompareBy != CompareAuto && !e.Local()) {
			continue
		}
		// The seconds are for an interface, which says the period in its own
		// units rather than as Go writes a duration.
		seconds := strconv.Itoa(int(math.Ceil(opt.QuietPeriod.Seconds())))
		return because("settling", "side", side.String(), "period", opt.QuietPeriod.String(), "seconds", seconds), true
	}
	return Reason{}, false
}

// classify says how one side changed. prev is its half of the record and sum the
// checksum both halves agreed on, if either side had one to give.
func classify(ctx context.Context, cur *scan.Entry, present, hasPrev bool, prev Facts, sum string, opt Options) status {
	switch {
	case !present && !hasPrev:
		return absent
	case !present:
		return deleted
	case !hasPrev:
		return created
	case opt.CompareBy == CompareName:
		return unchanged
	}
	// A document without a size of its own leaves only its time to go by.
	if opt.CompareBy != CompareAuto && cur.Size >= 0 && prev.Size >= 0 {
		if cur.Size != prev.Size {
			return modified
		}
		if opt.CompareBy == CompareSize {
			return unchanged
		}
		if sum != "" {
			if now := cur.Content(ctx); now == sum {
				return unchanged
			} else if now != "" {
				return modified
			}
		}
		if !cur.Local() {
			return unchanged
		}
	}
	window := opt.ModWindow
	if p, ok := cur.TimePrecision(); ok {
		window = p
	}
	if Same(Facts{cur.Size, cur.Mod, cur.CheapHash(ctx)}, prev, window) {
		return unchanged
	}
	// Only a file whose time moved while its size did not is read for its
	// checksum; reading every file on every run would read a whole disk.
	if cur.Size == prev.Size && prev.Hash != "" {
		if sum := cur.Hash(ctx); sum != "" && sum == prev.Hash {
			return unchanged
		}
	}
	return modified
}

// sameLive compares the two sides as they are now. Careful is for two edits
// since the last run, where a wrong "same" would lose one of them, so equal
// sizes are always settled by checksum; the first meeting of two trees is
// settled by size and time, or matching a full disk would read it twice. Where
// a side keeps no times, its listed time says nothing about the content.
func sameLive(ctx context.Context, l, r *scan.Entry, opt Options, careful bool) bool {
	if opt.CompareBy == CompareName {
		return true
	}
	if l.Size != r.Size {
		return false
	}
	if opt.CompareBy == CompareSize && l.Size >= 0 {
		return true
	}
	if opt.CompareBy == CompareContent && l.Size >= 0 {
		if same, read := sameContent(ctx, l, r); read {
			return same
		}
	}
	timed := l.KeepsTimes() && r.KeepsTimes()
	if !careful && timed && Same(Facts{l.Size, l.Mod, l.CheapHash(ctx)}, Facts{r.Size, r.Mod, r.CheapHash(ctx)}, opt.ModWindow) {
		return true
	}
	lsum, rsum := checksums(ctx, l, r)
	if lsum == "" || rsum == "" {
		// A backend without checksums leaves only size and time, and one that
		// keeps no times leaves the bytes themselves.
		if !timed {
			return l.SameBytes(ctx, r)
		}
		return Same(Facts{Size: l.Size, Mod: l.Mod}, Facts{Size: r.Size, Mod: r.Mod}, opt.ModWindow)
	}
	return lsum == rsum
}

// sameAfterFlux is sameLive for a pair whose copy may have been torn. Neither its
// name nor its size says anything about that, so a job that goes by one of them
// reads the content.
func sameAfterFlux(ctx context.Context, l, r *scan.Entry, opt Options) bool {
	if opt.CompareBy == CompareSize || opt.CompareBy == CompareName {
		opt.CompareBy = CompareContent
	}
	return sameLive(ctx, l, r, opt, true)
}

// sameContent compares what the two files hold. read is false where a side
// could not be read.
func sameContent(ctx context.Context, l, r *scan.Entry) (same, read bool) {
	lsum, rsum := bothSums(ctx, l, r, (*scan.Entry).Content)
	return lsum == rsum, lsum != "" && rsum != ""
}

// checksums reads both files' checksums, or neither where a side has none to
// give.
func checksums(ctx context.Context, l, r *scan.Entry) (string, string) {
	if !l.Summable(ctx) || !r.Summable(ctx) {
		return "", ""
	}
	return bothSums(ctx, l, r, (*scan.Entry).Hash)
}

// bothSums reads two sides on different machines at the same time, as each reads
// its own file. Two on this machine may share a disk and take turns.
func bothSums(ctx context.Context, l, r *scan.Entry, sum func(*scan.Entry, context.Context) string) (string, string) {
	if l.Local() && r.Local() {
		return sum(l, ctx), sum(r, ctx)
	}
	right := make(chan string, 1)
	go func() { right <- sum(r, ctx) }()
	lsum := sum(l, ctx)
	return lsum, <-right
}

// alike is a pair both sides already hold the same, which needs only its row.
func alike(base Action, l, r *scan.Entry, reason Reason) Action {
	act := base
	act.Kind = Copy
	act.Src, act.Dst = Left, Right
	act.SrcPath, act.DstPath = l.Path, r.Path
	act.Reason = reason
	return act
}

func copyAction(base Action, from Side, reason Reason) Action {
	base.Kind = Copy
	base.Src = from
	base.Dst = from.Other()
	base.Reason = reason
	src, there := base.LeftNow, base.RightNow
	if from == Right {
		src, there = base.RightNow, base.LeftNow
	}
	base.SrcPath = src.Path
	base.DstPath = target(src, there)
	return base
}

// target is the name a copy writes to. A new file takes the source's spelling,
// so both sides converge on one Unicode form. A file the destination already
// holds keeps its name there: written under another spelling it would sit
// beside the old one, and the two would collide on the next scan.
func target(src, there *scan.Entry) string {
	if there != nil {
		return there.Path
	}
	return src.Path
}

func deleteAction(base Action, on Side, reason Reason) Action {
	base.Kind = Delete
	base.Dst = on
	base.Reason = reason
	victim := base.LeftNow
	if on == Right {
		victim = base.RightNow
	}
	if victim != nil {
		base.DstPath = victim.Path
	}
	return base
}

func conflictAction(base Action, reason Reason, opt Options) Action {
	base.Kind = Conflict
	base.Reason = reason
	if opt.NewerWins {
		base.Resolve = newer(base.LeftNow, base.RightNow, opt.ModWindow)
	}
	return base
}

func newer(l, r *scan.Entry, window time.Duration) Resolution {
	switch diff := l.Mod.Sub(r.Mod); {
	case diff > window:
		return KeepLeft
	case -diff > window:
		return KeepRight
	}
	return KeepBoth
}

// detectRenames folds a delete plus a copy of identical content into a single
// move, so a renamed folder is renamed on the far side instead of uploaded
// again. It needs a hash of the old content and of the new file, since equal
// sizes alone would pair up unrelated files.
//
// A rename on the destination of a one-way job is not folded: Enforce restores
// the deleted name from the source, which it cannot do once the deletion has
// become part of a move towards the source.
func detectRenames(ctx context.Context, p *Plan, dir Direction) {
	logR := renameLog(ctx)
	type key struct {
		size int64
		hash string
	}
	// A rename leaves a copy onto an empty target. Keep its source: when the
	// deletion's own side cannot produce a hash (a remote without checksums),
	// the copy's source is the same content on a side that can.
	copied := map[int64]*scan.Entry{}
	for _, a := range p.Actions {
		if src := a.from(); a.Kind == Copy && a.there() == nil && src != nil {
			copied[src.Size] = src
		}
	}
	logR("rename: %d actions, %d sizes with an empty-target copy, dir=%s", len(p.Actions), len(copied), dir)
	deletions := map[key]int{}
	sizes := map[int64]bool{}
	for i, a := range p.Actions {
		// A record cleanup for a path gone on both sides has no file to move.
		if a.Kind != Delete || a.Prev == nil || (a.LeftNow == nil && a.RightNow == nil) {
			continue
		}
		if dir != Both && a.Dst == dir.source() {
			continue
		}
		// The recorded hash comes from the side where the rename happened,
		// opposite the deletion. The deleting side may be a backend that
		// records no hash, such as SFTP without a remote shell.
		h, size := a.Prev.RightHash, a.Prev.RightSize
		side := "right"
		if a.Dst == Right {
			h, size = a.Prev.LeftHash, a.Prev.LeftSize
			side = "left"
		}
		// A row settled without a copy, after a move or for two sides that
		// already agreed, holds no checksum that means reading a local file.
		// Read whichever side still holds the agreed content: the deletion
		// victim, or the source of the matching copy when the victim is a
		// backend without checksums.
		if h == "" && copied[size] != nil {
			logR("rename: delete %s dst=%s size=%d prev %s hash empty, fallback read", a.Path, a.Dst, size, side)
			if there := a.there(); there != nil {
				h = there.Hash(ctx)
			}
			if h == "" {
				h = copied[size].Hash(ctx)
			}
		}
		if h == "" {
			logR("rename: delete %s dst=%s size=%d prev %s hash empty, copied=%t -> skip", a.Path, a.Dst, size, side, copied[size] != nil)
			continue
		}
		logR("rename: delete %s dst=%s size=%d hash=%.12s", a.Path, a.Dst, size, h)
		deletions[key{size, h}] = i
		sizes[size] = true
	}
	if len(deletions) == 0 {
		logR("rename: no deletions with a hash, nothing to fold")
		return
	}

	removed := map[int]bool{}
	for i := range p.Actions {
		a := p.Actions[i]
		// A copy onto a file the far side holds replaces that file, which a
		// move would do without keeping a version or meeting the change brake.
		if a.Kind != Copy || a.there() != nil {
			continue
		}
		// A checksum reads a local file to its end.
		src := a.from()
		if src == nil || !sizes[src.Size] {
			continue
		}
		h := src.Hash(ctx)
		if h == "" {
			logR("rename: copy %s size=%d src hash empty -> skip", a.Path, src.Size)
			continue
		}
		j, ok := deletions[key{src.Size, h}]
		if !ok || removed[j] || p.Actions[j].Dst != a.Dst {
			logR("rename: copy %s size=%d hash=%.12s no match (hit=%t size=%d)", a.Path, src.Size, h, ok, src.Size)
			continue
		}
		logR("rename: copy %s size=%d hash=%.12s MATCHED delete %s", a.Path, src.Size, h, p.Actions[j].Path)
		gone := p.Actions[j]
		there := gone.LeftNow
		if gone.Dst == Right {
			there = gone.RightNow
		}
		p.Actions[i] = Action{
			Kind:       Move,
			Path:       a.Path,
			Src:        a.Src,
			Dst:        a.Dst,
			SrcPath:    src.Path,
			DstPath:    src.Path,
			OldDstPath: gone.DstPath,
			OldPath:    gone.Path,
			Reason:     because("renamedOnSide", "side", a.Src.String()),
			LeftNow:    a.LeftNow,
			RightNow:   a.RightNow,
			OldDstNow:  there,
			Prev:       gone.Prev,
		}
		removed[j] = true
		delete(deletions, key{src.Size, h})
	}

	if len(removed) == 0 {
		return
	}
	kept := p.Actions[:0]
	for i, a := range p.Actions {
		if removed[i] {
			continue
		}
		kept = append(kept, a)
	}
	p.Actions = kept
}

// sumLost sums up the files a side would lose to an empty one: those both sides
// had, and in a mirror every other one too.
func (o Options) sumLost(files scan.Side, prev map[string]state.Entry, mirror bool) string {
	sum := sha256.New()
	for _, p := range slices.Sorted(maps.Keys(files)) {
		if _, known := prev[p]; known || mirror {
			fmt.Fprintf(sum, "%s\x00%s\n", p, o.stamp(files[p]))
		}
	}
	return hex.EncodeToString(sum.Sum(nil)[:12])
}

// stamp tells one version of a file from another, for a mark that has to come
// out the same while nothing changes. A checksum counts only where comparing
// the sides has read it, and a time only where the job goes by it, since some
// backends make up a new one for every listing.
func (o Options) stamp(e *scan.Entry) string {
	switch {
	case e == nil:
		return ""
	case e.Sum() != "":
		return fmt.Sprintf("%d %s", e.Size, e.Sum())
	case o.CompareBy != CompareAuto && !e.Local() && e.Size >= 0:
		return strconv.FormatInt(e.Size, 10)
	}
	return fmt.Sprintf("%d %d", e.Size, e.Mod.Unix())
}

// checkBrakes weighs the plan against both brakes, deletions first, since they
// are the ones a trash has to catch.
func checkBrakes(p *Plan, known int, opt Options) error {
	if opt.Unbraked || known == 0 {
		return nil
	}
	for _, brake := range []struct {
		kind    Brake
		percent int
	}{{BrakeDelete, opt.BrakePercent}, {BrakeChange, opt.ChangePercent}} {
		if brake.percent <= 0 || brake.kind == BrakeDelete && opt.ConfirmDeletes {
			continue
		}
		e := weigh(p, brake.kind, opt)
		if e.Count <= opt.BrakeFloor || e.Count*100 <= known*brake.percent || slices.Contains(opt.Approved, e.Mark) {
			continue
		}
		e.Known, e.Percent = known, brake.percent
		return e
	}
	return nil
}

// counts reports whether a brake counts an action. A record cleanup for a file
// gone on both sides destroys nothing, and a rename loses no content, so only
// new content in place of a file a side holds counts as a change.
func counts(a Action, kind Brake) bool {
	switch kind {
	case BrakeDelete:
		return a.Deletes()
	case BrakeChange:
		switch a.Kind {
		case Copy:
			return a.there() != nil
		case Relocate:
			return a.there() != nil && !a.Arrived && !a.Aside
		case Conflict:
			return a.Resolve != KeepBoth
		}
	}
	return false
}

// hits is the side a counted action deletes or overwrites a file on, and the
// path of that file.
func (a Action) hits() (Side, string) {
	if a.Kind != Conflict {
		return a.Dst, a.DstPath
	}
	if a.Resolve == KeepLeft {
		return Right, a.RightNow.Path
	}
	return Left, a.LeftNow.Path
}

// Deletes reports whether the action removes a file, rather than the record of
// one gone on both sides.
func (a Action) Deletes() bool {
	return a.Kind == Delete && (a.LeftNow != nil || a.RightNow != nil)
}

// there is what the side an action writes to holds right now.
func (a Action) there() *scan.Entry {
	if a.Dst == Left {
		return a.LeftNow
	}
	return a.RightNow
}

// from is what the side an action reads from holds right now.
func (a Action) from() *scan.Entry {
	if a.Src == Left {
		return a.LeftNow
	}
	return a.RightNow
}

// weigh collects what one brake counts in a plan.
func weigh(p *Plan, kind Brake, opt Options) *BrakeError {
	e := &BrakeError{Kind: kind}
	sum := sha256.New()
	fmt.Fprintf(sum, "%s\n", kind)
	for _, a := range p.Actions {
		if !counts(a, kind) {
			continue
		}
		e.Count++
		side, path := a.hits()
		if side == Left {
			e.OnLeft++
		} else {
			e.OnRight++
		}
		if len(e.Sample) < 5 {
			e.Sample = append(e.Sample, a.Path)
		}
		e.Paths = append(e.Paths, path)
		// Actions come in path order, so the same set always sums the same.
		fmt.Fprintf(sum, "%s\x00%s\x00%s\x00%s\n", side, a.Path, opt.stamp(a.LeftNow), opt.stamp(a.RightNow))
	}
	e.Mark = hex.EncodeToString(sum.Sum(nil)[:12])
	return e
}

// TakeBack turns what a brake refused into its opposite and drops everything
// else: a file one side lost is copied back from the other, and a file one side
// changed gets the other side's version again. In a conflict both sides changed,
// so neither has it. The rest of the run is left to the next one, which finds
// nothing of this left to do. The plan has to be built both ways, since only
// then does each action start from the side that changed.
func TakeBack(p *Plan, kind Brake) *Plan {
	if kind == BrakeEmpty {
		// An emptied side reads as every file deleted there.
		kind = BrakeDelete
	}
	out := &Plan{}
	for _, a := range p.Actions {
		if !counts(a, kind) || a.Kind == Conflict {
			continue
		}
		had, lost := a.Dst, a.Dst.Other()
		back := Action{
			Kind:     Copy,
			Path:     a.Path,
			Src:      had,
			Dst:      lost,
			SrcPath:  a.DstPath,
			DstPath:  a.DstPath,
			Reason:   because("takenBack", "side", had.String()),
			LeftNow:  a.LeftNow,
			RightNow: a.RightNow,
			Prev:     a.Prev,
		}
		// Where the other side still holds the file, or last called it
		// something else, it keeps that name.
		switch {
		case back.there() != nil:
			back.DstPath = back.there().Path
		case a.Prev != nil && lost == Left && a.Prev.LeftPath != "":
			back.DstPath = a.Prev.LeftPath
		case a.Prev != nil && lost == Right && a.Prev.RightPath != "":
			back.DstPath = a.Prev.RightPath
		}
		out.Actions = append(out.Actions, back)
	}
	return out
}

// DirKind is what a directory action does.
type DirKind int

// Directories only ever appear or disappear; they have no content to compare.
const (
	MakeDir DirKind = iota
	RemoveDir
	RecordDir // already on both sides, only the record needs writing
)

func (k DirKind) String() string {
	switch k {
	case MakeDir:
		return "mkdir"
	case RemoveDir:
		return "rmdir"
	default:
		return "record"
	}
}

// DirAction is one directory to create, remove or merely record.
type DirAction struct {
	Kind    DirKind
	Path    string // matching key
	DstPath string // the name to operate on, on the destination side
	Dst     Side
	Reason  Reason

	// LeftPath and RightPath are the names each side ends up holding.
	LeftPath  string
	RightPath string
}

// Removes reports whether the action takes a folder off a side, rather than the
// record of one gone on both.
func (d DirAction) Removes() bool { return d.Kind == RemoveDir && d.DstPath != "" }

// BuildDirs compares the directory listings the same way files are compared.
// It matters for empty directories, which no file implies. Removal goes
// through Rmdir rather than a recursive delete, so a directory that still
// holds anything refuses to go and the refusal is reported.
func BuildDirs(left, right *scan.Listing, prev map[string]state.Dir) []DirAction {
	if left.Dirs == nil || right.Dirs == nil {
		return nil
	}

	keys := make(map[string]struct{}, len(left.Dirs)+len(right.Dirs)+len(prev))
	for k := range left.Dirs {
		keys[k] = struct{}{}
	}
	for k := range right.Dirs {
		keys[k] = struct{}{}
	}
	for k := range prev {
		keys[k] = struct{}{}
	}

	ordered := make([]string, 0, len(keys))
	for k := range keys {
		ordered = append(ordered, k)
	}
	sort.Strings(ordered)

	var out []DirAction
	for _, k := range ordered {
		lName, onLeft := left.Dirs[k]
		rName, onRight := right.Dirs[k]
		_, known := prev[k]

		switch {
		case onLeft && onRight:
			out = append(out, DirAction{Kind: RecordDir, Path: k, LeftPath: lName, RightPath: rName, Reason: because("dirBoth")})
		case onLeft && !known:
			out = append(out, DirAction{Kind: MakeDir, Path: k, DstPath: lName, Dst: Right,
				LeftPath: lName, RightPath: lName, Reason: because("dirNewOnSide", "side", "left")})
		case onRight && !known:
			out = append(out, DirAction{Kind: MakeDir, Path: k, DstPath: rName, Dst: Left,
				LeftPath: rName, RightPath: rName, Reason: because("dirNewOnSide", "side", "right")})
		case onLeft && known:
			out = append(out, DirAction{Kind: RemoveDir, Path: k, DstPath: lName, Dst: Left, Reason: because("dirRemovedOnSide", "side", "right")})
		case onRight && known:
			out = append(out, DirAction{Kind: RemoveDir, Path: k, DstPath: rName, Dst: Right, Reason: because("dirRemovedOnSide", "side", "left")})
		default:
			// Known before, gone from both sides. Only the record is left.
			out = append(out, DirAction{Kind: RemoveDir, Path: k, Reason: because("dirGoneBoth")})
		}
	}

	// Create shallow directories first and remove deep ones first, since Rmdir
	// refuses a directory that still has a child.
	sort.SliceStable(out, func(i, j int) bool {
		ri, rj := out[i].Kind == RemoveDir, out[j].Kind == RemoveDir
		if ri != rj {
			return !ri
		}
		if ri {
			return depth(out[i].Path) > depth(out[j].Path)
		}
		return depth(out[i].Path) < depth(out[j].Path)
	})
	return out
}

func depth(p string) int { return strings.Count(p, "/") }
