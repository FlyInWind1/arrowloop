// Package shares serves the folders this instance shares with the other
// instances of its group: small calls that list and change what is in them,
// and the streams and uploads that carry their files. A caller sees each share
// as a folder of its own and can never reach past it.
package shares

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/member"
	"github.com/junkerderprovinz/parleyport/kit/relay"
	"github.com/rclone/rclone/lib/encoder"

	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
	"github.com/junkerderprovinz/arrowloop/internal/mediastore"
	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// CallPath is where the small calls live, FilesPath where a file is streamed
// or uploaded as FilesPath + share + "/" + path.
const (
	CallPath  = "/api/peer/v1/"
	FilesPath = "/files/"
)

// Wire is how a name travels: in rclone's standard form, and since JSON
// carries text alone, with a name that is not valid UTF-8, as a Linux file
// name may be, under stand-ins.
const Wire = encoder.Standard | encoder.EncodeInvalidUtf8

// NotEmpty is the code rmdir refuses a folder that still holds something with.
const NotEmpty = "notEmpty"

// Share is a folder this instance shares with its group.
type Share struct {
	// ID names the share on the wire and in a target's settings.
	ID   string `json:"id"`
	Name string `json:"name,omitempty"`
	Path string `json:"path"`
	// Write lets the other instances change what is in the share; without
	// it they only read.
	Write bool `json:"write,omitempty"`
}

// Shared is a share as the other instances see it, without where it lives.
type Shared struct {
	ID    string `json:"id"`
	Name  string `json:"name,omitempty"`
	Write bool   `json:"write,omitempty"`
}

// Entry is a file or folder in a share. ModTime is in Unix nanoseconds.
type Entry struct {
	Name    string `json:"name"`
	Dir     bool   `json:"dir,omitempty"`
	Size    int64  `json:"size"`
	ModTime int64  `json:"mtime"`
}

// Check reports what is wrong with a list of shares, if anything.
func Check(list []Share) error {
	seen := map[string]bool{}
	for _, sh := range list {
		switch {
		case sh.ID == "" || sh.ID == "." || sh.ID == ".." || strings.ContainsAny(sh.ID, `/\`):
			return fmt.Errorf("a shared folder needs an id that is not empty and holds no slash, not %q", sh.ID)
		case seen[sh.ID]:
			return fmt.Errorf("two shared folders are both called %q", sh.ID)
		case !filepath.IsAbs(sh.Path):
			return fmt.Errorf("shared folder %q needs a full path, not %q", sh.ID, sh.Path)
		}
		seen[sh.ID] = true
	}
	return nil
}

// Server answers the other instances of the group for the shares list gives.
type Server struct {
	list func() []Share
	// CallerOf names who a request came from, group.CallerOf unless a test
	// stands in for the group.
	CallerOf func(context.Context) (group.Caller, bool)
}

// New returns a server for the shares list returns at the time of each call,
// so a change in the settings counts at once.
func New(list func() []Share) *Server {
	return &Server{list: list, CallerOf: group.CallerOf}
}

// Handler answers the small calls under CallPath, for the handler the group
// serves.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+CallPath+"shares", s.shares)
	mux.HandleFunc("GET "+CallPath+"list", s.listDir)
	mux.HandleFunc("GET "+CallPath+"stat", s.stat)
	mux.HandleFunc("POST "+CallPath+"mkdir", s.mkdir)
	mux.HandleFunc("POST "+CallPath+"rmdir", s.rmdir)
	mux.HandleFunc("POST "+CallPath+"delete", s.remove)
	mux.HandleFunc("POST "+CallPath+"mtime", s.mtime)
	mux.HandleFunc("POST "+CallPath+"move", s.move)
	return s.admit(mux)
}

// Stream sends files, for group.Config.Stream. The query may say an offset to
// start at.
func (s *Server) Stream() http.Handler { return s.admit(http.HandlerFunc(s.read)) }

// Upload takes files, for group.Config.Upload. The query may give the file's
// modification time in Unix nanoseconds as mtime.
func (s *Server) Upload() http.Handler { return s.admit(http.HandlerFunc(s.write)) }

// admit lets through the instances of the group and nobody else. The group
// only hands on calls from members approved here, so the caller's kind is all
// that is left to check: a phone of the group has no business in the shares.
func (s *Server) admit(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if c, ok := s.CallerOf(r.Context()); !ok || c.Kind != member.KindInstance {
			answer(w, &refusal{http.StatusForbidden, "notInstance", "only an instance of the group reaches the shared folders"})
			return
		}
		next.ServeHTTP(w, r)
	})
}

// refusal is an answer other than success, with a code a program can test.
type refusal struct {
	status     int
	code, text string
}

func (r *refusal) Error() string { return r.text }

var (
	errNoShare     = &refusal{http.StatusNotFound, "noShare", "no folder is shared under that id"}
	errReadOnly    = &refusal{http.StatusForbidden, "readOnly", "this folder is shared for reading only"}
	errBadPath     = &refusal{http.StatusBadRequest, "badPath", "the path has an empty part"}
	errShareItself = &refusal{http.StatusForbidden, "shareItself", "the shared folder itself cannot be removed or moved"}
	errNotFound    = &refusal{http.StatusNotFound, "notFound", "nothing is there"}
	errIsDir       = &refusal{http.StatusConflict, "isDir", "that is a folder"}
	errNotDir      = &refusal{http.StatusConflict, "notDir", "that is no folder"}
	errNotFile     = &refusal{http.StatusConflict, "notFile", "that is no plain file"}
	errNotEmpty    = &refusal{http.StatusConflict, NotEmpty, "the folder is not empty"}
	errOwn         = &refusal{http.StatusForbidden, "ownFiles", "that belongs to the configuration of the instance that shares it"}
)

// answer writes err as a refusal, a missing file as 404 and anything else as
// a failure of this instance.
func answer(w http.ResponseWriter, err error) {
	var r *refusal
	switch {
	case errors.As(err, &r):
	case errors.Is(err, fs.ErrNotExist):
		r = errNotFound
	case errors.Is(err, fs.ErrPermission):
		r = &refusal{http.StatusForbidden, "denied", err.Error()}
	default:
		r = &refusal{http.StatusInternalServerError, "failed", err.Error()}
	}
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(r.status)
	_, _ = w.Write(relay.RefusalBody(r.code, r.text))
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(v)
}

func (s *Server) find(id string) (Share, error) {
	for _, sh := range s.list() {
		if sh.ID == id {
			return sh, nil
		}
	}
	return Share{}, errNoShare
}

// open opens the share id names. Every path is then taken relative to the
// root, which refuses to follow anything, a link included, out of it.
func (s *Server) open(id string, writing bool) (*os.Root, error) {
	sh, err := s.find(id)
	if err != nil {
		return nil, err
	}
	if writing && !sh.Write {
		return nil, errReadOnly
	}
	root, err := os.OpenRoot(sh.Path)
	if err != nil {
		// The error would name the folder, which stays with this instance.
		return nil, &refusal{http.StatusNotFound, "shareMissing", "the shared folder is not there right now"}
	}
	return root, nil
}

// local turns a path as it travels into one on this system. Each part is
// encoded the way rclone's local backend does, so a name this system cannot
// store, or one that reads as "..", lands under a stand-in and comes back as
// it was sent.
func local(p string) (string, error) {
	p = strings.Trim(p, "/")
	if p == "" {
		return ".", nil
	}
	parts := strings.Split(p, "/")
	for i, part := range parts {
		if part == "" {
			return "", errBadPath
		}
		parts[i] = encoder.OS.FromStandardName(Wire.ToStandardName(part))
	}
	return filepath.Join(parts...), nil
}

func entry(info fs.FileInfo) Entry {
	e := Entry{Name: Wire.FromStandardName(encoder.OS.ToStandardName(info.Name())), Dir: info.IsDir(), ModTime: info.ModTime().UnixNano()}
	if !e.Dir {
		e.Size = info.Size()
	}
	return e
}

// listed reports whether a listing shows info. Links are left out, as are
// devices, pipes and sockets, which hold nothing to copy, and uploads that
// are not whole yet.
func listed(info fs.FileInfo) bool {
	return (info.Mode().IsRegular() || info.IsDir()) && !strings.HasPrefix(info.Name(), scan.UploadPrefix)
}

func (s *Server) shares(w http.ResponseWriter, _ *http.Request) {
	out := []Shared{}
	for _, sh := range s.list() {
		out = append(out, Shared{ID: sh.ID, Name: sh.Name, Write: sh.Write})
	}
	reply(w, out)
}

// at opens the share and path a GET call names in its query. ArrowLoop's own
// files, which hold every login of this instance, are not there for a caller.
func (s *Server) at(r *http.Request) (*os.Root, string, error) {
	q := r.URL.Query()
	rel, err := local(q.Get("path"))
	if err != nil {
		return nil, "", err
	}
	root, err := s.open(q.Get("share"), false)
	if err == nil && ownfiles.Check(filepath.Join(root.Name(), rel)) != nil {
		_ = root.Close()
		return nil, "", errNotFound
	}
	return root, rel, err
}

func (s *Server) listDir(w http.ResponseWriter, r *http.Request) {
	root, rel, err := s.at(r)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	info, err := root.Lstat(rel)
	if err != nil {
		answer(w, err)
		return
	}
	if !info.IsDir() {
		answer(w, errNotDir)
		return
	}
	dir, err := root.Open(rel)
	if err != nil {
		answer(w, err)
		return
	}
	defer dir.Close()
	found, err := dir.ReadDir(-1)
	if err != nil {
		answer(w, err)
		return
	}
	// A directory reads in the file system's own order, which differs between
	// ext4, APFS and NTFS.
	slices.SortFunc(found, func(a, b fs.DirEntry) int { return strings.Compare(a.Name(), b.Name()) })
	out := []Entry{}
	for _, d := range found {
		info, err := d.Info()
		if err != nil || !listed(info) {
			continue
		}
		path := filepath.Join(root.Name(), rel, d.Name())
		if d.IsDir() && ownfiles.IsFolder(path) || !d.IsDir() && ownfiles.Check(path) != nil {
			continue
		}
		out = append(out, entry(info))
	}
	reply(w, out)
}

func (s *Server) stat(w http.ResponseWriter, r *http.Request) {
	root, rel, err := s.at(r)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	info, err := root.Lstat(rel)
	if err == nil && !listed(info) {
		err = errNotFound
	}
	if err != nil {
		answer(w, err)
		return
	}
	reply(w, entry(info))
}

// change is the body of a call that changes something in a share.
type change struct {
	Share   string `json:"share"`
	Path    string `json:"path"`
	From    string `json:"from"`
	To      string `json:"to"`
	ModTime int64  `json:"mtime"`
}

// changing opens the share a POST call names for writing and returns the
// body with Path, From and To on this system.
func (s *Server) changing(r *http.Request) (*os.Root, change, error) {
	var c change
	if err := json.NewDecoder(r.Body).Decode(&c); err != nil {
		return nil, c, &refusal{http.StatusBadRequest, "badCall", "the call is not the JSON it should be"}
	}
	for _, p := range []*string{&c.Path, &c.From, &c.To} {
		rel, err := local(*p)
		if err != nil {
			return nil, c, err
		}
		*p = rel
	}
	root, err := s.open(c.Share, true)
	if err != nil {
		return nil, c, err
	}
	for _, rel := range []string{c.Path, c.From, c.To} {
		if ownfiles.Check(filepath.Join(root.Name(), rel)) != nil {
			_ = root.Close()
			return nil, c, errOwn
		}
	}
	return root, c, nil
}

func (s *Server) mkdir(w http.ResponseWriter, r *http.Request) {
	root, c, err := s.changing(r)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	if err := root.MkdirAll(c.Path, 0o777); err != nil {
		if info, serr := root.Lstat(c.Path); serr == nil && !info.IsDir() {
			err = errNotDir
		}
		answer(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) rmdir(w http.ResponseWriter, r *http.Request) {
	root, c, err := s.changing(r)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	if c.Path == "." {
		answer(w, errShareItself)
		return
	}
	info, err := root.Lstat(c.Path)
	switch {
	case err != nil:
	case !info.IsDir():
		err = errNotDir
	case !empty(root, c.Path):
		err = errNotEmpty
	default:
		err = root.Remove(c.Path)
	}
	if err != nil {
		answer(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func empty(root *os.Root, dir string) bool {
	f, err := root.Open(dir)
	if err != nil {
		return false
	}
	defer f.Close()
	_, err = f.ReadDir(1)
	return errors.Is(err, io.EOF)
}

func (s *Server) remove(w http.ResponseWriter, r *http.Request) {
	root, c, err := s.changing(r)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	info, err := root.Lstat(c.Path)
	switch {
	case err != nil:
	case info.IsDir():
		err = errIsDir
	default:
		err = root.Remove(c.Path)
	}
	if err != nil {
		answer(w, err)
		return
	}
	mediastore.ChangedPath(filepath.Join(root.Name(), c.Path))
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) mtime(w http.ResponseWriter, r *http.Request) {
	root, c, err := s.changing(r)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	info, err := root.Lstat(c.Path)
	if err == nil && !listed(info) {
		// A time set on a link would land on what it points to.
		err = errNotFile
	}
	if err == nil {
		t := time.Unix(0, c.ModTime)
		err = root.Chtimes(c.Path, t, t)
	}
	if err == nil {
		// The file system keeps the time only as finely as it can.
		info, err = root.Lstat(c.Path)
	}
	if err != nil {
		answer(w, err)
		return
	}
	reply(w, entry(info))
}

func (s *Server) move(w http.ResponseWriter, r *http.Request) {
	root, c, err := s.changing(r)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	if c.From == "." || c.To == "." {
		answer(w, errShareItself)
		return
	}
	if _, err := root.Lstat(c.From); err != nil {
		answer(w, err)
		return
	}
	if ownfiles.In(filepath.Join(root.Name(), c.From)) {
		answer(w, errOwn)
		return
	}
	if err := root.MkdirAll(filepath.Dir(c.To), 0o777); err != nil {
		answer(w, err)
		return
	}
	if err := root.Rename(c.From, c.To); err != nil {
		answer(w, err)
		return
	}
	mediastore.ChangedPath(filepath.Join(root.Name(), c.From))
	mediastore.ChangedPath(filepath.Join(root.Name(), c.To))
	info, err := root.Lstat(c.To)
	if err != nil {
		answer(w, err)
		return
	}
	reply(w, entry(info))
}

// file splits a path under FilesPath into its share and the path inside it.
func file(p string) (string, string, error) {
	rest, _ := strings.CutPrefix(p, FilesPath)
	id, inside, _ := strings.Cut(rest, "/")
	rel, err := local(inside)
	return id, rel, err
}

func (s *Server) read(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	id, rel, err := file(r.URL.Path)
	if err != nil {
		answer(w, err)
		return
	}
	var offset int64
	if q := r.URL.Query().Get("offset"); q != "" {
		offset, err = strconv.ParseInt(q, 10, 64)
		if err != nil || offset < 0 {
			answer(w, &refusal{http.StatusBadRequest, "badOffset", "the offset is no number of bytes"})
			return
		}
	}
	root, err := s.open(id, false)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	if ownfiles.Check(filepath.Join(root.Name(), rel)) != nil {
		answer(w, errNotFound)
		return
	}
	f, size, err := openPlain(root, rel)
	if err != nil {
		answer(w, err)
		return
	}
	defer f.Close()
	if offset > size {
		answer(w, &refusal{http.StatusRequestedRangeNotSatisfiable, "badOffset", "the offset lies past the end of the file"})
		return
	}
	if _, err := f.Seek(offset, io.SeekStart); err != nil {
		answer(w, err)
		return
	}
	w.Header().Set("Content-Length", strconv.FormatInt(size-offset, 10))
	// A file that shrinks meanwhile ends the stream short, which the caller
	// sees as a broken one.
	_, _ = io.CopyN(w, f, size-offset)
}

// openPlain opens a plain file for reading and returns its size. Opening a
// pipe would wait for a writer and opening a device can make it act, so
// anything else is refused, before and after the open in case the path was
// swapped in between.
func openPlain(root *os.Root, rel string) (*os.File, int64, error) {
	info, err := root.Lstat(rel)
	switch {
	case err != nil:
		return nil, 0, err
	case info.IsDir():
		return nil, 0, errIsDir
	case !info.Mode().IsRegular():
		return nil, 0, errNotFile
	}
	f, err := root.Open(rel)
	if err != nil {
		return nil, 0, err
	}
	info, err = f.Stat()
	if err != nil || !info.Mode().IsRegular() {
		f.Close()
		return nil, 0, errNotFile
	}
	return f, info.Size(), nil
}

func (s *Server) write(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		w.WriteHeader(http.StatusMethodNotAllowed)
		return
	}
	id, rel, err := file(r.URL.Path)
	if err != nil {
		answer(w, err)
		return
	}
	if rel == "." {
		answer(w, errIsDir)
		return
	}
	var mtime time.Time
	if q := r.URL.Query().Get("mtime"); q != "" {
		ns, err := strconv.ParseInt(q, 10, 64)
		if err != nil {
			answer(w, &refusal{http.StatusBadRequest, "badTime", "the modification time is no number"})
			return
		}
		mtime = time.Unix(0, ns)
	}
	root, err := s.open(id, true)
	if err != nil {
		answer(w, err)
		return
	}
	defer root.Close()
	if ownfiles.Check(filepath.Join(root.Name(), rel)) != nil {
		answer(w, errOwn)
		return
	}
	info, err := keep(root, rel, r.Body, mtime)
	if err != nil {
		answer(w, err)
		return
	}
	mediastore.ChangedPath(filepath.Join(root.Name(), rel))
	reply(w, entry(info))
}

// keep writes body to rel, under a name of its own beside it until body was
// read to its end, so a file that arrives damaged or not at all leaves what
// was there before.
func keep(root *os.Root, rel string, body io.Reader, mtime time.Time) (fs.FileInfo, error) {
	dir := filepath.Dir(rel)
	if err := root.MkdirAll(dir, 0o777); err != nil {
		return nil, err
	}
	if info, err := root.Lstat(rel); err == nil && !info.Mode().IsRegular() {
		if info.IsDir() {
			return nil, errIsDir
		}
		return nil, errNotFile
	}
	tag := make([]byte, 8)
	_, _ = rand.Read(tag)
	tmp := filepath.Join(dir, scan.UploadPrefix+hex.EncodeToString(tag))
	f, err := root.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o666)
	if err != nil {
		return nil, err
	}
	_, err = io.Copy(f, body)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil && !mtime.IsZero() {
		err = root.Chtimes(tmp, mtime, mtime)
	}
	if err == nil {
		err = fsretry.Do(func() error { return root.Rename(tmp, rel) })
	}
	if err != nil {
		_ = root.Remove(tmp)
		return nil, err
	}
	return root.Lstat(rel)
}
