package appdata

import (
	"cmp"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

	"github.com/pkg/sftp"
)

// handler maps SFTP requests onto the folder below root. The process may run
// as root, so nothing it touches may lead out of the folder of the app a path
// belongs to: every request goes through an os.Root on that folder, and the
// last part of a path is never followed as a link. Otherwise an app could leave
// a link in its own folder and read another app's private data through us.
type handler struct {
	root     string
	readOnly bool
	adopt    bool

	// appOf is the app that owns a file, if one does.
	appOf func(fs.FileInfo) (id int, ok bool)
}

func newHandler(root string, readOnly, adopt bool) (*handler, error) {
	real, err := filepath.EvalSymlinks(root)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(real)
	if err != nil {
		return nil, err
	}
	if !info.IsDir() {
		return nil, errors.New(root + " is not a folder")
	}
	return &handler{root: real, readOnly: readOnly, adopt: adopt, appOf: appOf}, nil
}

var errDenied = sftp.ErrSSHFxPermissionDenied

// spot is where a request path leads: name below dir, which nothing done to name
// leaves. path is the same place spelled out, for what has to be asked by path.
type spot struct {
	dir  *os.Root
	name string
	path string
	// app is the first level below the root, empty for the root itself and
	// for the app folders, which only Android creates.
	app string
}

func (s spot) Close() error { return s.dir.Close() }

func (h *handler) find(p string) (spot, error) {
	rel := strings.TrimPrefix(path.Clean("/"+p), "/")
	if filepath.Dir(h.root) == h.root {
		return h.onDisk(rel)
	}
	first, rest, _ := strings.Cut(rel, "/")
	root, err := os.OpenRoot(h.root)
	if err != nil {
		return spot{}, err
	}
	at := filepath.Join(h.root, filepath.FromSlash(rel))
	if rest == "" {
		return spot{dir: root, name: cmp.Or(first, "."), path: at}, nil
	}
	defer root.Close()
	app, err := root.OpenRoot(first)
	if err != nil {
		return spot{}, err
	}
	return spot{dir: app, name: filepath.FromSlash(rest), path: at, app: first}, nil
}

// onDisk finds a path of the whole disk.
func (h *handler) onDisk(rel string) (spot, error) {
	if rel == "" {
		dir, err := os.OpenRoot(h.root)
		return spot{dir: dir, name: ".", path: h.root}, err
	}
	dir, at, err := h.follow(path.Dir(rel))
	if err != nil {
		return spot{}, err
	}
	name := path.Base(rel)
	return spot{dir: dir, name: name, path: filepath.Join(at, name)}, nil
}

// maxLinks is how many links one path may lead through, as many as Linux allows.
const maxLinks = 40

// follow opens the folder rel of the whole disk one part at a time and returns
// where it is. The links of Android's own folders lead anywhere, but an app can
// put one into its folder too, and that may only lead to what the app owns or
// into the shared storage.
func (h *handler) follow(rel string) (*os.Root, string, error) {
	dir, err := os.OpenRoot(h.root)
	if err != nil {
		return nil, "", err
	}
	w := walk{handler: h, dir: dir, at: h.root, linkers: map[int]bool{}}
	for left := parts(rel); len(left) > 0; {
		if left, err = w.step(left[0], left[1:]); err != nil {
			w.dir.Close()
			return nil, "", err
		}
	}
	if !w.allowed() {
		w.dir.Close()
		return nil, "", errDenied
	}
	return w.dir, w.at, nil
}

// walk is how far follow has come: the folder it stands in and where that is.
type walk struct {
	*handler
	dir *os.Root
	at  string

	links int
	// linkers are the apps that own a link on the way.
	linkers map[int]bool
	// single says the walk is below the folder that keeps those of single apps
	// in the shared storage.
	single bool
}

// step goes to part and returns what is left of the way behind it.
func (w *walk) step(part string, left []string) ([]string, error) {
	if part == ".." {
		up := strings.TrimPrefix(filepath.Dir(w.at), w.root)
		return append(parts(up), left...), w.restart()
	}
	info, err := w.dir.Lstat(part)
	if err != nil {
		return nil, err
	}
	if info.Mode()&fs.ModeSymlink != 0 {
		if w.links++; w.links > maxLinks {
			return nil, errDenied
		}
		if app, ok := w.appOf(info); ok {
			w.linkers[app] = true
		}
		target, err := w.dir.Readlink(part)
		if err == nil && filepath.IsAbs(target) {
			target = strings.TrimPrefix(target, filepath.VolumeName(target))
			err = w.restart()
		}
		return append(parts(target), left...), err
	}
	if android, err := w.dir.Lstat("Android"); err == nil && os.SameFile(android, info) {
		w.single = true
	}
	// A folder an app has swapped for a link since leads no further than the
	// one above it.
	next, err := w.dir.OpenRoot(part)
	if err != nil {
		return nil, err
	}
	w.enter(next, filepath.Join(w.at, part))
	return left, nil
}

func (w *walk) restart() error {
	top, err := os.OpenRoot(w.root)
	if err == nil {
		w.enter(top, w.root)
		w.single = false
	}
	return err
}

func (w *walk) enter(dir *os.Root, at string) {
	w.dir.Close()
	w.dir, w.at = dir, at
}

// allowed reports whether the links on the way may lead here.
func (w *walk) allowed() bool {
	if len(w.linkers) == 0 || !w.single && strings.HasPrefix(filepath.ToSlash(w.at)+"/", "/storage/") {
		return true
	}
	here, err := w.dir.Stat(".")
	if err != nil {
		return false
	}
	app, ok := w.appOf(here)
	return ok && len(w.linkers) == 1 && w.linkers[app]
}

// parts are the names in p, without those that lead nowhere.
func parts(p string) []string {
	return slices.DeleteFunc(strings.Split(filepath.ToSlash(p), "/"), func(s string) bool { return s == "" || s == "." })
}

// change finds a path that is to be changed.
func (h *handler) change(p string) (spot, error) {
	if h.readOnly {
		return spot{}, errDenied
	}
	at, err := h.find(p)
	if err != nil {
		return spot{}, err
	}
	if at.app == "" {
		at.Close()
		return spot{}, errDenied
	}
	return at, nil
}

func (h *handler) Fileread(r *sftp.Request) (io.ReaderAt, error) {
	at, err := h.find(r.Filepath)
	if err != nil {
		return nil, err
	}
	defer at.Close()
	// Only a plain file is read. Opening a pipe waits for a writer, and opening
	// a device can make it act, as a watchdog does by arming itself.
	info, err := at.dir.Lstat(at.name)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || madeUp(at.path) {
		return nil, errDenied
	}
	return openPlain(at, os.O_RDONLY)
}

// openPlain opens a file that is there. The name may have been swapped since it
// was looked at, so the open file is looked at again.
func openPlain(at spot, mode int) (*os.File, error) {
	f, err := at.dir.OpenFile(at.name, mode|noFollow|nonBlock, 0)
	if err != nil {
		return nil, err
	}
	if info, err := f.Stat(); err != nil || !info.Mode().IsRegular() {
		f.Close()
		return nil, errDenied
	}
	return f, nil
}

func (h *handler) Filewrite(r *sftp.Request) (io.WriterAt, error) {
	return h.open(r, os.O_WRONLY)
}

// OpenFile answers an open for reading and writing at once.
func (h *handler) OpenFile(r *sftp.Request) (sftp.WriterAtReaderAt, error) {
	return h.open(r, os.O_RDWR)
}

func (h *handler) open(r *sftp.Request, mode int) (*os.File, error) {
	at, err := h.change(r.Filepath)
	if err != nil {
		return nil, err
	}
	defer at.Close()
	flags := r.Pflags()
	mode |= noFollow
	if flags.Creat {
		mode |= os.O_CREATE
	}
	if flags.Trunc {
		mode |= os.O_TRUNC
	}
	if flags.Excl {
		mode |= os.O_EXCL
	}
	if flags.Append {
		mode |= os.O_APPEND
	}
	info, statErr := at.dir.Lstat(at.name)
	if statErr == nil && info.Mode()&fs.ModeSymlink != 0 {
		return nil, errDenied
	}
	created := errors.Is(statErr, fs.ErrNotExist)
	f, err := at.dir.OpenFile(at.name, mode, 0o660)
	if err != nil {
		return nil, err
	}
	if created {
		if err := h.handOver(f, at.dir, false); err != nil {
			f.Close()
			return nil, err
		}
	}
	return f, nil
}

func (h *handler) Filecmd(r *sftp.Request) error {
	at, err := h.change(r.Filepath)
	if err != nil {
		return err
	}
	defer at.Close()
	switch r.Method {
	case "Setstat":
		return setstat(at, r)
	case "Mkdir":
		return h.mkdir(at)
	case "Rmdir":
		return at.dir.Remove(at.name)
	case "Remove":
		info, err := at.dir.Lstat(at.name)
		if err != nil {
			return err
		}
		if info.IsDir() {
			return errDenied
		}
		return at.dir.Remove(at.name)
	case "Rename", "PosixRename":
		to, err := h.change(r.Target)
		if err != nil {
			return err
		}
		defer to.Close()
		// Ownership follows the app folder, so a move between two apps would
		// leave the file with the wrong one. rclone copies instead.
		if to.app != at.app {
			return errDenied
		}
		return at.dir.Rename(at.name, to.name)
	}
	return sftp.ErrSSHFxOpUnsupported
}

func (h *handler) mkdir(at spot) error {
	if err := at.dir.Mkdir(at.name, 0o770); err != nil {
		return err
	}
	made, err := at.dir.OpenFile(at.name, os.O_RDONLY|noFollow|nonBlock, 0)
	if err != nil {
		return err
	}
	defer made.Close()
	return h.handOver(made, at.dir, true)
}

func setstat(at spot, r *sftp.Request) error {
	info, err := at.dir.Lstat(at.name)
	if err != nil {
		return err
	}
	if info.Mode()&fs.ModeSymlink != 0 {
		return errDenied
	}
	flags := r.AttrFlags()
	attrs := r.Attributes()
	if flags.Size {
		f, err := openPlain(at, os.O_WRONLY)
		if err != nil {
			return err
		}
		err = f.Truncate(int64(attrs.Size))
		if err = errors.Join(err, f.Close()); err != nil {
			return err
		}
	}
	if flags.Acmodtime {
		if err := at.dir.Chtimes(at.name, attrs.AccessTime(), attrs.ModTime()); err != nil {
			return err
		}
	}
	// Owner and permissions stay as handOver set them.
	return nil
}

func (h *handler) Filelist(r *sftp.Request) (sftp.ListerAt, error) {
	at, err := h.find(r.Filepath)
	if err != nil {
		return nil, err
	}
	defer at.Close()
	here, err := at.dir.Lstat(at.name)
	if err != nil {
		return nil, err
	}
	switch r.Method {
	case "List":
		if here.Mode()&fs.ModeSymlink != 0 || madeUp(at.path) {
			return nil, errDenied
		}
		return list(at, here)
	case "Stat", "Lstat":
		return listing{here}, nil
	}
	return nil, sftp.ErrSSHFxOpUnsupported
}

// list reads the folder at, which here describes. Links are left out, since
// reading through one is refused anyway and following one can lead in circles.
// So are devices, pipes and sockets, which hold no file to copy.
func list(at spot, here fs.FileInfo) (listing, error) {
	dir, err := at.dir.OpenRoot(at.name)
	if err != nil {
		return nil, err
	}
	defer dir.Close()
	entries, err := fs.ReadDir(dir.FS(), ".")
	if err != nil {
		return nil, err
	}
	infos := make(listing, 0, len(entries))
	for _, e := range entries {
		info, err := dir.Lstat(e.Name())
		if err != nil || !info.Mode().IsRegular() && !info.IsDir() {
			continue
		}
		if info.IsDir() && mountPoint(here, info) && madeUp(filepath.Join(at.path, info.Name())) {
			continue
		}
		infos = append(infos, info)
	}
	return infos, nil
}

// listing pages a directory out to the client.
type listing []fs.FileInfo

func (l listing) ListAt(out []fs.FileInfo, offset int64) (int, error) {
	if offset >= int64(len(l)) {
		return 0, io.EOF
	}
	n := copy(out, l[offset:])
	if n < len(out) {
		return n, io.EOF
	}
	return n, nil
}
