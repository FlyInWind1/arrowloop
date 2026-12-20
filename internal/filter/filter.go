// Package filter decides which paths a job is allowed to see at all.
//
// An excluded path has not been deleted. If it were only dropped from the
// listings, the engine would read a newly excluded file as a deletion and
// remove it on the other side, so the same exclusion is applied to the record
// and to both sides.
package filter

import (
	"encoding/json"
	"fmt"
	"regexp"
	"slices"
	"strings"

	"golang.org/x/text/unicode/norm"
)

// InProgress are the names programs use while they are still writing a file.
// They are excluded by default: they exist for seconds and mean nothing on
// another machine.
var InProgress = []string{
	"~$*",       // Microsoft Office owner files
	".~lock.*#", // LibreOffice lock files
	"*.tmp",
	"*.temp",
	"*.partial",
	"*.part",       // wget, curl and most download managers
	"*.crdownload", // Chrome
	"*.download",   // Safari
	".pending-*",   // Android's media store
}

// Binned are the names a system gives a file it holds for deletion inside the
// folder the file was in. They are excluded by default: a sync would copy the
// bin to the other side, and emptying it would then read as a mass deletion.
var Binned = []string{
	".trashed-*", // Android's media store, which keeps them thirty days
}

// Set is a compiled list of exclude patterns, and of include patterns where a
// job takes only some of the files.
type Set struct {
	patterns []string
	res      []*regexp.Regexp
	// trees holds, for a pattern ending in "/**", the part before it, which
	// names directories whose whole contents are excluded. It is nil for any
	// other pattern.
	trees []*regexp.Regexp

	only    []string
	onlyRes []*regexp.Regexp
	// none hides every file, for a job whose include patterns all came from
	// lists that are empty.
	none bool
}

// isNote reports whether a pattern entry is a note the person left beside the
// patterns rather than a pattern: a line that is blank, or one that starts
// with "#" and a space the way .gitignore and rclone filters do. "#" followed
// by anything else stays a pattern, because swap and lock files are spelled
// with one: "#*#" catches the files Emacs saves while you type.
func isNote(p string) bool {
	line := strings.TrimSpace(p)
	if line == "" {
		return true
	}
	return strings.HasPrefix(line, "#") && (len(line) == 1 || line[1] == ' ' || line[1] == '\t')
}

// New compiles a set of glob patterns.
//
// A pattern without a slash matches the file name anywhere in the tree, the way
// .gitignore behaves, so "*.tmp" catches "a/b/c.tmp". A pattern with a slash is
// matched against the whole relative path, so a leading slash ties a single
// name to the top of the job. "**" spans directory separators,
// "*" and "?" do not, and "**/" also matches no directory at all.
//
// A line that is blank, or that starts with "#" and a space, is a note the
// person left beside the patterns, and compiles into nothing; "#*#" still
// compiles, because Emacs swap files are spelled that way.
func New(patterns []string) (*Set, error) {
	// Names are compared composed on both ends, since a Mac and the service
	// it uploads to may spell the same accent differently.
	s := &Set{}
	for _, p := range patterns {
		if isNote(p) {
			continue
		}
		s.patterns = append(s.patterns, folderPattern(norm.NFC.String(p)))
	}
	for _, p := range s.patterns {
		re, err := compile(p)
		if err != nil {
			return nil, fmt.Errorf("exclude pattern %q: %w", p, err)
		}
		s.res = append(s.res, re)

		var tree *regexp.Regexp
		if head, ok := strings.CutSuffix(p, "/**"); ok && head != "" {
			if tree, err = compile(head); err != nil {
				return nil, fmt.Errorf("exclude pattern %q: %w", p, err)
			}
		}
		s.trees = append(s.trees, tree)
	}
	return s, nil
}

// Only returns a copy of the set that also hides every file matching none of
// patterns. They match the way exclude patterns do, and an exclusion still
// wins over them. Notes and blank lines compile into nothing here too, so a
// shared list used for includes reads the same as one used for excludes.
func (s *Set) Only(patterns []string) (*Set, error) {
	n := *s
	n.only, n.onlyRes = nil, nil
	for _, p := range patterns {
		if isNote(p) {
			continue
		}
		p = folderPattern(norm.NFC.String(p))
		re, err := compile(p)
		if err != nil {
			return nil, fmt.Errorf("include pattern %q: %w", p, err)
		}
		n.only = append(n.only, p)
		n.onlyRes = append(n.onlyRes, re)
	}
	return &n, nil
}

// Nothing returns a copy of the set that hides every file. An empty list of
// include patterns means every file to Only, which is the wrong answer when
// the job asked for lists that turned out empty.
func (s *Set) Nothing() *Set {
	n := *s
	n.none = true
	return &n
}

// Narrows reports whether the set takes only the files its include patterns
// match.
func (s *Set) Narrows() bool {
	return s != nil && (len(s.only) > 0 || s.none)
}

// Patterns returns the patterns this set was built from, for reporting.
func (s *Set) Patterns() []string {
	if s == nil {
		return nil
	}
	return s.patterns
}

// rulesSig is the on-disk form of the rules that could touch a subtree: the
// include and exclude patterns that mayReach says can affect dir. It is plain
// JSON with a fixed field order, so callers compare it as a string and can see
// exactly which rules changed when it differs.
type rulesSig struct {
	Include []string `json:"include"`
	Exclude []string `json:"exclude"`
}

// RulesSig returns the deterministic JSON signature of the rules that could
// touch dir's subtree. The incremental scanner stores this per directory and
// rescans whenever it differs from the rules now in force, so a rule change
// (an include widened, an exclude lifted) cannot be masked by an unchanged
// server etag.
//
// A pattern that cannot reach dir's subtree cannot change what is found there,
// so leaving it out keeps unrelated rule edits from forcing a rescan. Both
// lists are sorted so the signature depends on the rule set, not the order the
// patterns were written in. Empty slices marshal to [] rather than null, so
// "no matching rules" has one stable encoding.
func (s *Set) RulesSig(dir string) string {
	sig := rulesSig{Include: []string{}, Exclude: []string{}}
	if s != nil {
		dir = norm.NFC.String(dir)
		for _, p := range s.only {
			if mayReach(p, dir) {
				sig.Include = append(sig.Include, p)
			}
		}
		for _, p := range s.patterns {
			if mayReach(p, dir) {
				sig.Exclude = append(sig.Exclude, p)
			}
		}
		slices.Sort(sig.Include)
		slices.Sort(sig.Exclude)
	}
	b, err := json.Marshal(sig)
	if err != nil {
		// rulesSig holds only []string, so marshalling cannot fail. Keeping the
		// error branch honest avoids a silent empty signature if that changes.
		return "{}"
	}
	return string(b)
}

// Excluded reports whether a relative path is hidden from the job.
func (s *Set) Excluded(rel string) bool {
	if s == nil {
		return false
	}
	rel = norm.NFC.String(rel)
	if s.hides(rel) {
		return true
	}
	return s.none || s.Narrows() && !matchesAny(s.only, s.onlyRes, rel)
}

// HidesFolder reports whether the exclude patterns hide a folder and all it
// holds. Include patterns name files, so they hide no folder.
func (s *Set) HidesFolder(rel string) bool {
	return s != nil && s.hides(norm.NFC.String(rel))
}

// hides reports whether an exclude pattern takes rel. A pattern ending in
// "/**" takes the folder it names as well, or a job carrying empty folders
// would recreate that folder, empty, on the other side.
func (s *Set) hides(rel string) bool {
	if matchesAny(s.patterns, s.res, rel) {
		return true
	}
	for _, tree := range s.trees {
		if tree != nil && tree.MatchString(rel) {
			return true
		}
	}
	return false
}

func matchesAny(patterns []string, res []*regexp.Regexp, rel string) bool {
	base := rel
	if i := strings.LastIndex(rel, "/"); i >= 0 {
		base = rel[i+1:]
	}
	for i, re := range res {
		subject := base
		if strings.Contains(patterns[i], "/") {
			subject = rel
		}
		if re.MatchString(subject) {
			return true
		}
		// A pattern naming a directory takes everything under it.
		if strings.HasPrefix(rel, strings.TrimPrefix(patterns[i], "/")+"/") || inFolderNamed(rel, patterns[i]) {
			return true
		}
	}
	return false
}

// inFolderNamed reports whether rel lies inside a folder called name at any
// depth. Only a plain name counts: "*.tmp" describes files, and a folder that
// happens to match it is still synced.
func inFolderNamed(rel, name string) bool {
	if strings.ContainsAny(name, "/*?") {
		return false
	}
	return strings.Contains("/"+rel, "/"+name+"/")
}

// ExcludesTree reports whether every path below the directory dir is
// excluded, so a listing need not open it at all.
func (s *Set) ExcludesTree(dir string) bool {
	if s == nil {
		return false
	}
	if s.none {
		return true
	}
	dir = norm.NFC.String(dir)
	for i, p := range s.patterns {
		rooted := strings.TrimPrefix(p, "/")
		if dir == rooted || strings.HasPrefix(dir, rooted+"/") || inFolderNamed(dir+"/", p) {
			return true
		}
		if s.trees[i] != nil && s.trees[i].MatchString(dir) {
			return true
		}
	}
	return s.Narrows() && !slices.ContainsFunc(s.only, func(p string) bool { return mayReach(p, dir) })
}

// mayReach reports whether an include pattern could match a path below dir.
// Only a pattern tied to the top by a slash rules a folder out, by a leading
// name without wildcards that dir does not share.
func mayReach(pattern, dir string) bool {
	if !strings.Contains(pattern, "/") {
		return true
	}
	names := strings.Split(strings.TrimPrefix(pattern, "/"), "/")
	for i, name := range strings.Split(dir, "/") {
		if i == len(names) || strings.ContainsAny(names[i], "*?") {
			return true
		}
		if name != names[i] {
			return false
		}
	}
	return true
}

// folderPattern reads a trailing slash the way .gitignore does: the pattern
// names a folder and everything in it, at any depth unless another slash ties
// it to the top.
func folderPattern(p string) string {
	head, ok := strings.CutSuffix(p, "/")
	if !ok || head == "" {
		return p
	}
	if !strings.Contains(head, "/") {
		head = "**/" + head
	}
	return head + "/**"
}

// compile turns one glob into an anchored regular expression. path.Match has
// no pattern that spans directory separators, so it cannot express "**".
func compile(glob string) (*regexp.Regexp, error) {
	pattern := []rune(strings.TrimPrefix(glob, "/"))
	var b strings.Builder
	b.WriteString("(?s)^")
	for i := 0; i < len(pattern); i++ {
		c := pattern[i]
		switch c {
		case '*':
			if i+1 < len(pattern) && pattern[i+1] == '*' {
				wholeName := i == 0 || pattern[i-1] == '/'
				i++
				if wholeName && i+1 < len(pattern) && pattern[i+1] == '/' {
					b.WriteString("(?:.*/)?")
					i++
					continue
				}
				b.WriteString(".*")
				continue
			}
			b.WriteString("[^/]*")
		case '?':
			b.WriteString("[^/]")
		default:
			b.WriteString(regexp.QuoteMeta(string(c)))
		}
	}
	b.WriteString("$")
	return regexp.Compile(b.String())
}
