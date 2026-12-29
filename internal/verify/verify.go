// Package verify holds the record up against both sides and reports where the
// two accounts disagree.
//
// A state row says the two sides agreed on a file. When each side still
// matches its half of a row, the engine treats the file as unchanged, so a row
// claiming an agreement that never happened hides a real difference from every
// later run. The apply stage refuses to write such a row, but a record restored
// from a backup, copied to another machine, edited by hand or cut short by a
// crash bypasses that guard.
//
// The check repairs nothing, so the diagnosis can be read before anybody acts
// on it. Directories are left out: they have no content to disagree about.
package verify

import (
	"context"
	"errors"
	"fmt"
	"os"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/hash"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/pathid"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
	"github.com/junkerderprovinz/arrowloop/internal/state"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
)

// Finding is one path where the record and the two sides do not agree. It is
// shaped like precheck.Finding, with Invisible in place of Fatal, since none of
// these findings stops a run.
type Finding struct {
	Code string `json:"code"`

	// Path is the matching key the record uses; the vars carry each side's
	// real name where it differs.
	Path string `json:"path"`

	// Side names the one end a finding is about, and is empty for a finding
	// about a path as a whole.
	Side string `json:"side,omitempty"`

	Vars map[string]string `json:"vars,omitempty"`
	Text string            `json:"text"`

	// Invisible says that no future run will notice this on its own, as with
	// a row both sides still match while they differ from each other. A file
	// the record has never heard of is not invisible, because the next run
	// writes its row.
	Invisible bool `json:"invisible"`
}

// findingText is the English wording of every finding this package gives. An
// interface carries the same set keyed by the same codes.
var findingText = map[string]string{
	"agreedButDiffer":           "the record says both sides agreed on this file, each side still matches what was recorded for it, and the two versions are not the same; no run will notice this by itself",
	"contentChanged":            "the content of this file on the {side} side changed while its size and time stayed as recorded; no run will notice this by itself",
	"unreadable":                "the {side} side holds this file and it cannot be read: {error}",
	"recordDisagreesWithItself": "the record's own two halves describe different files, so this row never stood for an agreement between the sides",
	"recordedButOnNeitherSide":  "the record has a row for this file and it is on neither side",
	"onBothSidesUnrecorded":     "this file is on both sides and the record has never heard of it",
	"recordedButOnOneSideOnly":  "the record says both sides held this file and only the {side} side still does",
}

// Report is everything one check learned about one job. The counts tell an
// empty report that compared everything apart from one that compared nothing.
type Report struct {
	Job string `json:"job"`

	// Checksums says whether file content was compared. See Opts.Checksums.
	Checksums bool `json:"checksums"`

	// Known is how many rows the record holds for paths this job can see,
	// LeftFiles and RightFiles what each side listed, and Checked how many
	// distinct paths were compared.
	Known      int `json:"known"`
	LeftFiles  int `json:"leftFiles"`
	RightFiles int `json:"rightFiles"`
	Checked    int `json:"checked"`

	// Collisions is how many keys were left out because one side holds two
	// files whose names the other side could not tell apart.
	Collisions int `json:"collisions"`

	// Found is how many findings the check produced and Returned how many are
	// in the list, which is bounded. Truncated saves the screen comparing them.
	Found     int  `json:"found"`
	Returned  int  `json:"returned"`
	Truncated bool `json:"truncated"`

	Findings []Finding `json:"findings"`
}

// Opts is what a caller can vary about the check.
type Opts struct {
	// Checksums compares the content of every file instead of size and
	// modification time, reading every byte of both trees.
	//
	// Without it the comparison is the engine's own rule, so it proves that no
	// run will notice a difference, but two files of the same length written
	// in the same second look equal. With it a reported difference is a real
	// one; a backend that cannot hash still falls back to size and time.
	Checksums bool

	// Limit bounds the list of findings. Zero means DefaultLimit and anything
	// above MaxLimit is cut to it. The counts always cover every finding.
	Limit int
}

// DefaultLimit and MaxLimit bound the list of findings.
const (
	DefaultLimit = 500
	MaxLimit     = 5000
)

// sides is the order every loop here goes in.
var sides = [...]plan.Side{plan.Left, plan.Right}

// Check compares both sides of one job against its record. Unlike precheck it
// returns an error when a side or the record cannot be read, since an empty
// list would then look like a clean result.
func Check(ctx context.Context, j job.Job, opt Opts) (Report, error) {
	// Findings starts as an empty list so the report returned beside an error
	// does not encode it as null.
	rep := Report{Job: j.Name, Checksums: opt.Checksums, Findings: []Finding{}}

	limit := opt.Limit
	if limit <= 0 {
		limit = DefaultLimit
	}
	if limit > MaxLimit {
		limit = MaxLimit
	}

	p, err := gather(ctx, j)
	defer p.close(ctx)
	if err != nil {
		return rep, err
	}
	rep.Known = len(p.rows)
	rep.LeftFiles = len(p.files[plan.Left])
	rep.RightFiles = len(p.files[plan.Right])
	rep.Collisions = p.collisions

	ctx = engine.Configure(ctx, p.settings)
	how := p.how
	how.checksums = opt.Checksums
	for _, key := range p.keys {
		rep.Checked++
		row, hasRow, byName := p.row(key)
		if byName {
			continue
		}
		found, ok := judge(ctx, key, p.files[plan.Left][key], p.files[plan.Right][key], row, hasRow, how)
		if !ok {
			continue
		}
		rep.Found++
		if len(rep.Findings) < limit {
			rep.Findings = append(rep.Findings, found)
		}
	}

	rep.Returned = len(rep.Findings)
	rep.Truncated = rep.Found > rep.Returned
	return rep, nil
}

// pairs is both sides of a job and its record, lined up to be compared.
type pairs struct {
	settings engine.Options
	how      rules
	ends     map[plan.Side]rclonefs.Fs
	files    map[plan.Side]scan.Side
	rows     map[string]state.Entry

	// keys is every path to compare, sorted, so that a bounded list holds the
	// same findings on every check and one that stopped can go on.
	keys []string

	collisions int

	// common is the checksums both sides offer, and free which sides can be
	// read without a download. Only a check of the content fills them in.
	common []hash.Type
	free   map[plan.Side]bool
}

func (p *pairs) close(ctx context.Context) {
	apply.Ends{Left: p.ends[plan.Left], Right: p.ends[plan.Right]}.Close(context.WithoutCancel(ctx))
}

// row is what the record says about a path in the terms the job compares by.
// byName is set for a pair that goes by its name, whose content may differ.
func (p *pairs) row(key string) (row state.Entry, hasRow, byName bool) {
	row, hasRow = p.rows[key]
	if hasRow && p.files[plan.Left][key] != nil && p.files[plan.Right][key] != nil {
		if p.how.by == plan.CompareName {
			return row, true, true
		}
		hasRow = !row.NameOnly
	}
	// A job that goes by the size does not notice a changed checksum, so a
	// run would leave the pair as it is.
	if p.how.by == plan.CompareSize {
		row.LeftHash, row.RightHash = "", ""
	}
	return row, hasRow, false
}

// gather opens and lists both sides and reads the record. What it opened is
// in the result even beside an error, for the caller to close.
func gather(ctx context.Context, j job.Job) (*pairs, error) {
	p := &pairs{ends: map[plan.Side]rclonefs.Fs{}, files: map[plan.Side]scan.Side{}}
	if j.Left == "" || j.Right == "" {
		return p, errors.New("this job has not been given both sides yet, so there is nothing to compare")
	}
	settings, err := j.Options()
	if err != nil {
		return p, fmt.Errorf("this job's own settings cannot be read: %w", err)
	}
	p.settings = settings
	// The sides are opened with the job's settings, as a run opens them.
	ctx = engine.Configure(ctx, settings)

	prev, folds, err := recordOf(ctx, j.State)
	if err != nil {
		return p, err
	}

	// Both sides are resolved before either is opened, as the runner does, so
	// a drive letter now given to another disk is not compared.
	for _, side := range sides {
		resolved, err := volume.Resolve(sideOf(j, side))
		if err != nil {
			return p, fmt.Errorf("the drive the %s side lives on is not attached: %s", side, volume.Describe(sideOf(j, side)))
		}
		f, err := engine.Open(ctx, job.Narrow(resolved))
		if err != nil {
			return p, fmt.Errorf("the %s side could not be opened: %w", side, err)
		}
		p.ends[side] = f
	}

	// Names are matched exactly as a run matches them, or files would be
	// reported missing that the engine sees fine.
	scanOpt := scan.Options{FoldCase: foldCase(p.ends, settings, folds), Exclude: settings.Exclude}
	listings := map[plan.Side]*scan.Listing{}
	for _, side := range sides {
		listing, err := scan.List(ctx, p.ends[side], scanOpt)
		if err != nil {
			return p, fmt.Errorf("the %s side could not be listed: %w", side, err)
		}
		listings[side] = listing
		p.files[side] = listing.Files
	}
	left, right := listings[plan.Left], listings[plan.Right]

	// The record is filtered as the sides are, or newly excluded paths would
	// be reported as on neither side.
	visible := make(map[string]state.Entry, len(prev))
	excluded := scan.LeaveOutExcluded(scanOpt.FoldCase, left, right)
	for key, entry := range prev {
		if settings.Exclude.Excluded(entry.LeftPath) || settings.Exclude.Excluded(entry.RightPath) {
			continue
		}
		if excluded(entry.LeftPath) || excluded(entry.RightPath) {
			continue
		}
		visible[key] = entry
	}
	p.rows = visible

	// A side that lists nothing while the record knows files gets the engine's
	// refusal rather than one finding per recorded path.
	if len(visible) > 0 {
		for _, side := range sides {
			if len(listings[side].Files) == 0 {
				return p, &plan.EmptySideError{Side: side, Known: len(visible)}
			}
		}
	}

	// The scanner drops a colliding key from its side's listing, so its row
	// would look like a file gone from that side. The preview reports
	// collisions with both names; the count is enough here.
	blocked := map[string]bool{}
	for _, side := range sides {
		for _, c := range listings[side].Collisions {
			blocked[c.Key] = true
		}
	}
	p.collisions = len(blocked)

	skip := leftOut(listings, scanOpt.FoldCase)

	keys := make(map[string]struct{}, len(left.Files)+len(right.Files)+len(visible))
	for _, side := range sides {
		for k := range listings[side].Files {
			keys[k] = struct{}{}
		}
	}
	for k := range visible {
		keys[k] = struct{}{}
	}

	for k := range keys {
		if !blocked[k] && !skip(k) {
			p.keys = append(p.keys, k)
		}
	}
	sort.Strings(p.keys)

	window := settings.Compare.ModWindow
	if settings.Compare.CompareBy != plan.CompareAuto {
		window = rclonefs.ModTimeNotSupported
	}
	p.how = rules{by: settings.Compare.CompareBy, window: window, across: plan.Across(window, p.ends[plan.Left], p.ends[plan.Right])}
	return p, nil
}

// leftOut returns whether a path lies in a folder a side could not read or
// keeps from ArrowLoop. Such a folder says nothing about what it holds, so its
// paths are left out as a run leaves them alone.
func leftOut(listings map[plan.Side]*scan.Listing, fold bool) func(key string) bool {
	var trees []string
	for _, side := range sides {
		l := listings[side]
		for _, u := range l.Unreadable {
			trees = append(trees, pathid.Key(u.Path, fold))
		}
		for _, dir := range slices.Concat(l.Sealed, l.Hidden, l.Kept) {
			trees = append(trees, pathid.Key(dir, fold))
		}
	}
	return func(key string) bool {
		for _, tree := range trees {
			if key == tree || strings.HasPrefix(key, tree+"/") {
				return true
			}
		}
		return false
	}
}

// rules are how a check compares: window holds a side to its own row, across
// one side to the other.
type rules struct {
	by             plan.CompareBy
	checksums      bool
	window, across time.Duration
}

// judge decides what one path has to say. It returns at most one finding, so
// the totals count paths.
func judge(ctx context.Context, key string, l, r *scan.Entry, row state.Entry, hasRow bool, how rules) (Finding, bool) {
	onLeft, onRight := l != nil, r != nil

	switch {
	case !hasRow && onLeft && onRight:
		// Two people saving the same attachment produce this, and so does a
		// wiped or outdated record. The next run writes the row either way.
		return finding("onBothSidesUnrecorded", key, "", false), true

	case !hasRow:
		// An ordinary new file, which the preview already lists.
		return Finding{}, false

	case !onLeft && !onRight:
		return finding("recordedButOnNeitherSide", key, "", false,
			"leftPath", row.LeftPath, "rightPath", row.RightPath), true

	case !onLeft || !onRight:
		// Could be a deletion the next run will propagate or a half-mounted
		// folder; one moment cannot tell them apart.
		side := plan.Left
		if !onLeft {
			side = plan.Right
		}
		return finding("recordedButOnOneSideOnly", key, side.String(), false, "side", side.String()), true
	}

	leftNow := factsOf(ctx, l, how.checksums)
	rightNow := factsOf(ctx, r, how.checksums)
	rowLeft, rowRight := halves(row)

	// A run that goes by content reads the changed file and carries it.
	if how.by != plan.CompareContent && passedOver(ctx, l, rowLeft, how) && passedOver(ctx, r, rowRight, how) {
		left, right := altered(leftNow.Hash, rowLeft), altered(rightNow.Hash, rowRight)
		if (left || right) && leftNow.Hash != rightNow.Hash {
			return changed(key, left, right, describe(leftNow, rightNow)), true
		}
	}

	// Each side matches its half of the row, so the engine calls both
	// unchanged, yet the sides differ. Such a side still holds what the run
	// took a checksum of, so that checksum stands in where this check reads
	// none, and copies agreed on by content are not told apart by their times.
	if plan.Same(leftNow, rowLeft, how.window) && plan.Same(rightNow, rowRight, how.window) && !agree(ctx, l, r, withRowHash(leftNow, rowLeft), withRowHash(rightNow, rowRight), how) {
		return finding("agreedButDiffer", key, "", true, describe(leftNow, rightNow)...), true
	}

	// The row's halves describe different files, which the apply stage would
	// never have written.
	if !plan.Same(rowLeft, rowRight, how.across) && !byBytes(rowLeft, rowRight) {
		return finding("recordDisagreesWithItself", key, "", false, describe(rowLeft, rowRight)...), true
	}

	return Finding{}, false
}

// halves is what a row says about each side.
func halves(row state.Entry) (left, right plan.Facts) {
	return plan.Facts{Size: row.LeftSize, Mod: row.LeftMod, Hash: row.LeftHash},
		plan.Facts{Size: row.RightSize, Mod: row.RightMod, Hash: row.RightHash}
}

// passedOver reports whether a run takes a side for unchanged without reading
// it: by size and time, and by the checksum where the backend has one at hand.
func passedOver(ctx context.Context, e *scan.Entry, row plan.Facts, how rules) bool {
	window := how.window
	if p, ok := e.TimePrecision(); ok && how.by == plan.CompareAuto {
		window = p
	}
	return plan.Same(plan.Facts{Size: e.Size, Mod: e.Mod, Hash: e.CheapHash(ctx)}, row, window)
}

// altered reports whether a side's checksum is another than its row holds.
func altered(sum string, row plan.Facts) bool {
	return sum != "" && row.Hash != "" && sum != row.Hash
}

// changed is the finding for a pair whose content differs. It names a side
// only where that side alone left its recorded checksum.
func changed(key string, left, right bool, facts []string) Finding {
	if left == right {
		return finding("agreedButDiffer", key, "", true, facts...)
	}
	side := plan.Left
	if right {
		side = plan.Right
	}
	return finding("contentChanged", key, side.String(), true, append(facts, "side", side.String())...)
}

// agree reports whether two sides hold the same file. Size and time cannot
// call a pair different that the apply stage agreed on by reading both files,
// so only a check that reads content reads them again.
func agree(ctx context.Context, l, r *scan.Entry, left, right plan.Facts, how rules) bool {
	if plan.Same(left, right, how.across) {
		return true
	}
	return byBytes(left, right) && (!how.checksums || l.SameBytes(ctx, r))
}

// byBytes reports whether the apply stage settles a pair by reading both files
// to the end: one of the same size that lacks a checksum on a side.
func byBytes(a, b plan.Facts) bool {
	return a.Size == b.Size && a.Size >= 0 && (a.Hash == "" || b.Hash == "")
}

// factsOf is what one side holds right now. The hash is only read when asked
// for; an empty hash makes the comparison use size and time.
func factsOf(ctx context.Context, e *scan.Entry, checksums bool) plan.Facts {
	f := plan.Facts{Size: e.Size, Mod: e.Mod}
	if checksums {
		f.Hash = e.Hash(ctx)
	}
	return f
}

func withRowHash(now, row plan.Facts) plan.Facts {
	if now.Hash == "" {
		now.Hash = row.Hash
	}
	return now
}

// describe puts both versions into the finding's values, with hashes only
// when both were read.
func describe(a, b plan.Facts) []string {
	out := []string{
		"leftSize", strconv.FormatInt(a.Size, 10),
		"rightSize", strconv.FormatInt(b.Size, 10),
		"leftMod", a.Mod.UTC().Format(time.RFC3339),
		"rightMod", b.Mod.UTC().Format(time.RFC3339),
	}
	if a.Hash != "" && b.Hash != "" {
		out = append(out, "leftHash", a.Hash, "rightHash", b.Hash)
	}
	return out
}

// recordOf reads the job's record. It refuses a missing one rather than let
// state.Open create it: an empty record would report every file on both sides.
// folds is whether its keys ignore case.
func recordOf(ctx context.Context, path string) (prev map[string]state.Entry, folds bool, err error) {
	if _, err := os.Stat(path); err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, false, fmt.Errorf("this job has no record yet at %s, so there is nothing to hold the two sides up against; it has never run", path)
		}
		return nil, false, fmt.Errorf("the record at %s cannot be read: %w", path, err)
	}
	db, err := state.Open(ctx, path)
	if err != nil {
		return nil, false, fmt.Errorf("the record at %s cannot be read: %w", path, err)
	}
	defer db.Close()

	prev, err = db.All(ctx)
	if err == nil {
		folds, err = db.FoldsCase(ctx)
	}
	if err != nil {
		return nil, false, fmt.Errorf("the record at %s cannot be read: %w", path, err)
	}
	return prev, folds, nil
}

// foldCase decides whether names are matched case-insensitively, the same way
// the engine's unexported recordedFoldCase does.
func foldCase(ends map[plan.Side]rclonefs.Fs, opt engine.Options, folds bool) bool {
	if opt.ForceFoldCase != nil {
		return *opt.ForceFoldCase
	}
	for _, side := range sides {
		f := ends[side]
		if f == nil {
			continue
		}
		if features := f.Features(); features != nil && features.CaseInsensitive {
			return true
		}
	}
	return folds
}

func sideOf(j job.Job, s plan.Side) string {
	if s == plan.Left {
		return j.Left
	}
	return j.Right
}

func finding(code, path, side string, invisible bool, pairs ...string) Finding {
	vars := make(map[string]string, len(pairs)/2)
	for i := 0; i+1 < len(pairs); i += 2 {
		vars[pairs[i]] = pairs[i+1]
	}
	if len(vars) == 0 {
		vars = nil
	}
	// An unworded code falls back to the code itself rather than a blank.
	template, worded := findingText[code]
	if !worded || template == "" {
		template = code
	}
	return Finding{
		Code:      code,
		Path:      path,
		Side:      side,
		Vars:      vars,
		Text:      fill(template, vars),
		Invisible: invisible,
	}
}

// fill substitutes {name} for the value of name.
func fill(template string, vars map[string]string) string {
	out := template
	for name, value := range vars {
		out = strings.ReplaceAll(out, "{"+name+"}", value)
	}
	return out
}
