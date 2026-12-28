// Package ownfiles knows which files on this machine are ArrowLoop's own
// configuration. The commands that jobs and targets run are read from there,
// so a job may read those files but not change them, and a shared folder hands
// none of them out.
package ownfiles

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/hostpath"
	"github.com/rclone/rclone/fs/config"
)

// ErrOwn is the refusal of a change to one of ArrowLoop's own files.
var ErrOwn = errors.New("this belongs to ArrowLoop's own configuration, which a job may read but not change")

type place struct {
	file string
	// folder is the folder of file, or empty where other files live as well.
	folder string

	// free are the folders found since looked to hold none of ArrowLoop's own
	// files. Following the links above every single file would take Windows
	// longer than copying small ones.
	mu     sync.Mutex
	looked time.Time
	free   map[string]bool
	// settled are the answers of shows. They last, or a job that watches the
	// configuration folder would start on every marker its own run makes.
	settled map[string]bool
}

// freeFor is how long a folder counts as free before it is looked at again.
const freeFor = time.Second

var own atomic.Pointer[place]

// Keep guards the folder of the configuration at path from every job. Where
// that folder holds the user's home as well, only the configuration itself is
// guarded, since no job could write anywhere otherwise.
func Keep(path string) error {
	file, err := filepath.Abs(path)
	if err != nil {
		return fmt.Errorf("find the configuration %s: %w", path, err)
	}
	p := &place{file: file, folder: filepath.Dir(file), settled: map[string]bool{}}
	home, err := os.UserHomeDir()
	if filepath.Dir(p.folder) == p.folder || err == nil && Under(p.folder, home) {
		p.folder = ""
	}
	own.Store(p)
	return nil
}

// Check refuses a change to what is at path, or would be, when it is one of
// ArrowLoop's own files.
func Check(path string) error {
	p := own.Load()
	if p == nil {
		return nil
	}
	path, err := filepath.Abs(plain(path))
	if err != nil {
		return err
	}
	if p.owns(path) {
		return fmt.Errorf("%s: %w", path, ErrOwn)
	}
	return nil
}

// IsFolder reports whether dir is the folder of the configuration under any
// name. It asks for the configuration in dir first, since Check follows every
// link above dir and takes too long for each folder of a long list.
func IsFolder(dir string) bool {
	p := own.Load()
	if p == nil {
		return false
	}
	_, err := os.Lstat(filepath.Join(dir, filepath.Base(p.file)))
	return err == nil && Check(dir) != nil
}

func (p *place) owns(path string) bool {
	info, err := os.Lstat(path)
	if (err != nil || info.Mode().IsRegular()) && p.isFree(filepath.Dir(path)) {
		// A hard link gives a file a second name anywhere.
		return err == nil && slices.ContainsFunc(p.files(), func(file string) bool {
			i, err := os.Stat(file)
			return err == nil && os.SameFile(info, i)
		})
	}
	return p.inFolder(path) || p.isConfiguration(path)
}

func (p *place) inFolder(path string) bool {
	if p.folder == "" {
		return false
	}
	if Under(p.folder, path) {
		return true
	}
	for at := RealPath(path); ; at = filepath.Dir(at) {
		if p.shows(p.file, at) {
			return true
		}
		if at == filepath.Dir(at) {
			return false
		}
	}
}

func (p *place) isFree(dir string) bool {
	p.mu.Lock()
	if time.Since(p.looked) > freeFor {
		p.looked, p.free = time.Now(), map[string]bool{}
	}
	known := p.free[dir]
	p.mu.Unlock()
	if known {
		return true
	}
	// A dead network drive can hold this up, and other jobs go on meanwhile.
	real := RealPath(dir)
	if p.inFolder(dir) ||
		slices.ContainsFunc(p.files(), func(file string) bool { return p.liesIn(real, RealPath(file)) }) {
		return false
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	p.free[dir] = true
	return true
}

// files are the two files commands are read from.
func (p *place) files() []string {
	if conf := config.GetConfigPath(); conf != "" {
		return []string{p.file, conf}
	}
	return []string{p.file}
}

// liesIn reports whether dir is the folder of file. Both are real paths.
func (p *place) liesIn(dir, file string) bool {
	return same(dir, filepath.Dir(file)) || p.shows(file, dir)
}

// shows reports whether a new file beside file turns up in dir as well. That
// makes them one folder, even through two file systems that number it
// differently, such as /mnt/cache and /mnt/user on Unraid.
func (p *place) shows(file, dir string) bool {
	if _, err := os.Lstat(filepath.Join(dir, filepath.Base(file))); err != nil {
		return false
	}
	pair := file + "\n" + dir
	p.mu.Lock()
	shown, ok := p.settled[pair]
	p.mu.Unlock()
	if ok {
		return shown
	}
	marker, err := os.CreateTemp(filepath.Dir(file), ".arrowloop-*")
	if err != nil {
		// Counting it as the same folder would refuse every copy of one that
		// is read-only.
		return false
	}
	defer func() { _ = os.Remove(marker.Name()) }()
	_ = marker.Close()
	_, err = os.Lstat(filepath.Join(dir, filepath.Base(marker.Name())))
	p.mu.Lock()
	defer p.mu.Unlock()
	p.settled[pair] = err == nil
	return err == nil
}

// mounts is the mount table of this process.
var mounts = hostpath.Load

// depth is how far below a folder In looks for a second view of the
// configuration, enough for user/appdata/arrowloop below /mnt.
const depth = 3

// In reports whether dir holds the configuration or rclone.conf, so that
// moving or removing dir would take it along.
func In(dir string) bool {
	p := own.Load()
	if p == nil {
		return false
	}
	files := p.files()
	if slices.ContainsFunc(files, func(file string) bool { return Under(dir, file) }) {
		return true
	}
	dir = RealPath(dir)
	for _, file := range files {
		file = RealPath(file)
		if slices.ContainsFunc(views(dir, filepath.Dir(file)), func(view string) bool { return p.liesIn(view, file) }) {
			return true
		}
	}
	found := false
	_ = filepath.WalkDir(dir, func(path string, d fs.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if d.IsDir() {
			if rel, err := filepath.Rel(dir, path); err != nil || strings.Count(rel, string(filepath.Separator)) >= depth {
				return filepath.SkipDir
			}
			return nil
		}
		found = slices.ContainsFunc(files, func(file string) bool {
			file = RealPath(file)
			return strings.EqualFold(d.Name(), filepath.Base(file)) && p.liesIn(filepath.Dir(path), file)
		})
		if found {
			return filepath.SkipAll
		}
		return nil
	})
	return found
}

// views are where folder may turn up a second time below dir, at any depth,
// going by the mount table: a container often mounts one folder of the host as
// its /config and one far above that as well.
func views(dir, folder string) []string {
	table, err := mounts()
	if err != nil {
		return nil
	}
	folder = filepath.ToSlash(folder)
	onHost, longest := "", -1
	tops := []string{dir}
	for _, m := range table.Mounts {
		if rest, ok := strings.CutPrefix(folder+"/", strings.TrimSuffix(m.Point, "/")+"/"); ok && len(m.Point) > longest {
			onHost, longest = path.Join(m.Root, rest), len(m.Point)
		}
		if point := filepath.FromSlash(m.Point); Within(dir, point) {
			tops = append(tops, point)
		}
	}
	var out []string
	for rest := strings.Trim(onHost, "/"); rest != ""; {
		for _, top := range tops {
			out = append(out, filepath.Join(top, filepath.FromSlash(rest)))
		}
		_, rest, _ = strings.Cut(rest, "/")
	}
	return out
}

// IsConfiguration reports whether path is the configuration or rclone.conf.
// What a save or a copy writes beside one of them before it renames it into
// place starts with the same name and counts as well.
func IsConfiguration(path string) bool {
	p := own.Load()
	return p != nil && p.isConfiguration(path)
}

func (p *place) isConfiguration(path string) bool {
	real := RealPath(path)
	return slices.ContainsFunc(p.files(), func(file string) bool {
		file = RealPath(file)
		return same(real, file) ||
			strings.HasPrefix(strings.ToLower(filepath.Base(real)), strings.ToLower(filepath.Base(file))) &&
				p.liesIn(filepath.Dir(real), file)
	})
}

// Under reports whether p is dir or lies below it, through a link or a second
// mount as well. A container often sees its /config a second time inside a
// share that holds every app's data.
func Under(dir, p string) bool {
	real := RealPath(p)
	if Within(dir, p) || Within(RealPath(dir), real) {
		return true
	}
	info, err := os.Stat(dir)
	if err != nil {
		return false
	}
	for at := real; ; at = filepath.Dir(at) {
		if i, err := os.Stat(at); err == nil && os.SameFile(info, i) {
			return true
		}
		if at == filepath.Dir(at) {
			return false
		}
	}
}

// same reports whether two real paths are one file or folder.
func same(a, b string) bool {
	if FoldCase(a) == FoldCase(b) {
		return true
	}
	ia, errA := os.Stat(a)
	ib, errB := os.Stat(b)
	return errA == nil && errB == nil && os.SameFile(ia, ib)
}

// Within reports whether p is root or a folder below it, going by the two
// names alone.
func Within(root, p string) bool {
	rel, err := filepath.Rel(FoldCase(root), FoldCase(p))
	return err == nil && (rel == "." || filepath.IsLocal(rel))
}

// FoldCase is p as the system compares paths. Windows ignores case, and so
// does macOS unless a volume was set up otherwise.
func FoldCase(p string) string {
	if runtime.GOOS == "windows" || runtime.GOOS == "darwin" {
		return strings.ToLower(p)
	}
	return p
}

// RealPath is p with its links followed, as far as it exists.
func RealPath(p string) string {
	rest := ""
	for dir := p; ; {
		if real, err := filepath.EvalSymlinks(dir); err == nil {
			return filepath.Join(real, rest)
		}
		up := filepath.Dir(dir)
		if up == dir {
			return p
		}
		rest = filepath.Join(filepath.Base(dir), rest)
		dir = up
	}
}

// plain is p without the prefix rclone gives a long path on Windows, which
// hides from the rest that two paths are the same.
func plain(p string) string {
	if share, ok := strings.CutPrefix(p, `\\?\UNC\`); ok {
		return `\\` + share
	}
	return strings.TrimPrefix(p, `\\?\`)
}
