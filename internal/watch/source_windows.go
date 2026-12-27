package watch

import (
	"fmt"
	"path/filepath"
	"sync"
	"unsafe"

	"github.com/fsnotify/fsnotify"
	"golang.org/x/sys/windows"
)

// newSource watches each root with one ReadDirectoryChangesW call that covers
// the whole subtree. A handle per folder, which is what fsnotify keeps, stops
// anybody renaming or moving a folder with subfolders in it, because Windows
// refuses that while anything below the folder is open.
func newSource() (*source, error) {
	t := &subtrees{
		events: make(chan fsnotify.Event, 64),
		errors: make(chan error, 8),
		done:   make(chan struct{}),
		roots:  map[string]*subtree{},
	}
	return &source{
		events:    t.events,
		errors:    t.errors,
		add:       t.add,
		remove:    t.remove,
		close:     t.close,
		recursive: true,
	}, nil
}

// changes is what a watch is told about: everything that can make a sync
// worth running.
const changes = windows.FILE_NOTIFY_CHANGE_FILE_NAME |
	windows.FILE_NOTIFY_CHANGE_DIR_NAME |
	windows.FILE_NOTIFY_CHANGE_ATTRIBUTES |
	windows.FILE_NOTIFY_CHANGE_SIZE |
	windows.FILE_NOTIFY_CHANGE_LAST_WRITE |
	windows.FILE_NOTIFY_CHANGE_CREATION

type subtrees struct {
	events chan fsnotify.Event
	errors chan error
	done   chan struct{}

	mu     sync.Mutex
	roots  map[string]*subtree
	closed bool
	wg     sync.WaitGroup
}

// subtree is one watched root. Its reader is nil while the drive under it is
// being removed.
type subtree struct {
	t      *subtrees
	dir    string
	r      *reader
	notify windows.Handle
}

// reader is the open handle on a root and the read pending on it. The buffer
// and the overlapped structure are written by the system while a read is
// pending, so they live on the heap, which the collector does not move.
type reader struct {
	dir   string
	dirH  windows.Handle
	ready windows.Handle
	stop  windows.Handle
	ov    windows.Overlapped
	buf   []byte
	// quit is closed with stop, for a reader waiting to hand on an event.
	quit  chan struct{}
	ended chan struct{}
}

func (t *subtrees) add(dir string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return fmt.Errorf("the watcher is closed")
	}
	if _, ok := t.roots[dir]; ok {
		return nil
	}
	r, err := open(dir)
	if err != nil {
		return err
	}
	s := &subtree{t: t, dir: dir}
	t.roots[dir] = s
	t.start(s, r)
	return nil
}

// start reads a root through r. A drive that cannot tell about its removal,
// such as a network share, is watched all the same.
func (t *subtrees) start(s *subtree, r *reader) {
	s.r = r
	s.notify, _ = removals.watch(r.dirH, s)
	t.wg.Add(1)
	go t.read(s, r)
}

func open(dir string) (*reader, error) {
	p, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return nil, err
	}
	dirH, err := windows.CreateFile(p, windows.FILE_LIST_DIRECTORY,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE,
		nil, windows.OPEN_EXISTING, windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OVERLAPPED, 0)
	if err != nil {
		return nil, err
	}
	ready, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		windows.CloseHandle(dirH)
		return nil, err
	}
	stop, err := windows.CreateEvent(nil, 1, 0, nil)
	if err != nil {
		windows.CloseHandle(dirH)
		windows.CloseHandle(ready)
		return nil, err
	}
	r := &reader{dir: dir, dirH: dirH, ready: ready, stop: stop, buf: make([]byte, 64<<10),
		quit: make(chan struct{}), ended: make(chan struct{})}
	// The system only starts recording changes with the first read, so it is
	// asked for here: a change made as soon as this returns is not lost.
	if err := r.listen(); err != nil {
		r.closeHandles()
		return nil, err
	}
	return r, nil
}

// halt ends a reader. It is only called under the lock while the reader is
// its root's, so its handles are still open.
func (r *reader) halt() {
	windows.SetEvent(r.stop)
	close(r.quit)
}

func (r *reader) closeHandles() {
	windows.CloseHandle(r.dirH)
	windows.CloseHandle(r.ready)
	windows.CloseHandle(r.stop)
}

// remove stops watching a root. Folders below a root have no watch of their
// own to remove.
func (t *subtrees) remove(dir string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	s, ok := t.roots[dir]
	if !ok {
		return fmt.Errorf("%s is not a watched root", dir)
	}
	t.forget(s)
	return nil
}

// forget drops a root and ends its reader, under the lock.
func (t *subtrees) forget(s *subtree) {
	delete(t.roots, s.dir)
	removals.unwatch(s.notify)
	s.notify = 0
	if s.r != nil {
		s.r.halt()
		s.r = nil
	}
}

func (t *subtrees) close() error {
	t.mu.Lock()
	if t.closed {
		t.mu.Unlock()
		return nil
	}
	t.closed = true
	close(t.done)
	for _, s := range t.roots {
		t.forget(s)
	}
	t.mu.Unlock()

	t.wg.Wait()
	close(t.events)
	close(t.errors)
	return nil
}

// release closes the root's handle and waits until it is closed, since
// Windows goes on with the removal once the answer is given.
func (s *subtree) release() {
	t := s.t
	t.mu.Lock()
	r := s.r
	if r == nil || t.roots[s.dir] != s {
		t.mu.Unlock()
		return
	}
	s.r = nil
	r.halt()
	t.mu.Unlock()
	<-r.ended
}

// rewatch opens a released root again. The registration ended with the
// handle it was made for, so the new handle gets one of its own.
func (s *subtree) rewatch() {
	t := s.t
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed || t.roots[s.dir] != s || s.r != nil {
		return
	}
	removals.unwatch(s.notify)
	s.notify = 0
	r, err := open(s.dir)
	if err != nil {
		t.forget(s)
		t.lost(fmt.Errorf("watch %s again: %w", s.dir, err))
		return
	}
	t.start(s, r)
}

// gone forgets a root whose drive was removed. A drive pulled out without
// asking leaves the handle open, so it is closed here as well.
func (s *subtree) gone() {
	s.release()
	t := s.t
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.roots[s.dir] != s {
		return
	}
	t.forget(s)
	t.lost(fmt.Errorf("%s: its drive was removed", s.dir))
}

// lost reports an ended watch without waiting, under the lock, so the
// channel is not closed meanwhile. A full channel already says the watch
// ended.
func (t *subtrees) lost(err error) {
	if t.closed {
		return
	}
	select {
	case t.errors <- err:
	default:
	}
}

// read reports the changes under one root until it is stopped or the root
// can no longer be read, as when it was deleted.
func (t *subtrees) read(s *subtree, r *reader) {
	defer t.wg.Done()
	defer t.drop(s, r)

	for {
		which, err := windows.WaitForMultipleObjects([]windows.Handle{r.ready, r.stop}, false, windows.INFINITE)
		if err != nil || which != windows.WAIT_OBJECT_0 {
			var n uint32
			windows.CancelIoEx(r.dirH, &r.ov)
			windows.GetOverlappedResult(r.dirH, &r.ov, &n, true)
			return
		}
		var n uint32
		err = windows.GetOverlappedResult(r.dirH, &r.ov, &n, false)
		switch {
		case err == windows.ERROR_NOTIFY_ENUM_DIR || (err == nil && n == 0):
			// More changed than the buffer holds.
			if !t.sendRoot(r) {
				return
			}
		case err != nil:
			t.fail(r, fmt.Errorf("watch %s: %w", r.dir, err))
			return
		default:
			if !t.report(r, n) {
				return
			}
		}
		if err := r.listen(); err != nil {
			t.fail(r, err)
			return
		}
	}
}

// listen asks for the next batch of changes under the root.
func (r *reader) listen() error {
	r.ov = windows.Overlapped{HEvent: r.ready}
	if err := windows.ReadDirectoryChanges(r.dirH, &r.buf[0], uint32(len(r.buf)), true, changes, nil, &r.ov, 0); err != nil {
		return fmt.Errorf("watch %s: %w", r.dir, err)
	}
	return nil
}

// drop closes a reader whose reading has ended, and forgets its root when the
// reader ended on its own.
func (t *subtrees) drop(s *subtree, r *reader) {
	t.mu.Lock()
	if s.r == r && t.roots[s.dir] == s {
		t.forget(s)
	}
	t.mu.Unlock()
	r.closeHandles()
	close(r.ended)
}

// recordHead is where the name starts in a record.
const recordHead = uint32(unsafe.Offsetof(windows.FileNotifyInformation{}.FileName))

// report turns the records the system wrote into events. On a network share
// the file server fills them in, so one that does not fit into the n bytes
// counts as a change at the root.
func (t *subtrees) report(r *reader, n uint32) bool {
	for off := uint32(0); ; {
		left := n - off
		if left < recordHead {
			return t.sendRoot(r)
		}
		info := (*windows.FileNotifyInformation)(unsafe.Pointer(&r.buf[off]))
		next := info.NextEntryOffset
		if info.FileNameLength > left-recordHead || next != 0 && (next < recordHead || next > left) {
			return t.sendRoot(r)
		}
		name := windows.UTF16ToString(unsafe.Slice(&info.FileName, info.FileNameLength/2))
		ev := fsnotify.Event{Name: filepath.Join(r.dir, name)}
		switch info.Action {
		case windows.FILE_ACTION_ADDED, windows.FILE_ACTION_RENAMED_NEW_NAME:
			ev.Op = fsnotify.Create
		case windows.FILE_ACTION_REMOVED:
			ev.Op = fsnotify.Remove
		case windows.FILE_ACTION_RENAMED_OLD_NAME:
			ev.Op = fsnotify.Rename
		default:
			ev.Op = fsnotify.Write
		}
		if !t.send(r, ev) {
			return false
		}
		if next == 0 {
			return true
		}
		off += next
	}
}

// sendRoot reports one change at the root. The run lists the whole tree
// anyway, so that says enough.
func (t *subtrees) sendRoot(r *reader) bool {
	return t.send(r, fsnotify.Event{Name: r.dir, Op: fsnotify.Write})
}

// send hands one event on, and reports false once the watcher is closing or
// the reader is stopped.
func (t *subtrees) send(r *reader, ev fsnotify.Event) bool {
	select {
	case t.events <- ev:
		return true
	case <-t.done:
		return false
	case <-r.quit:
		return false
	}
}

func (t *subtrees) fail(r *reader, err error) {
	select {
	case t.errors <- err:
	case <-t.done:
	case <-r.quit:
	}
}
