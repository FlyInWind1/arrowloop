// Package mediastore tells the phone app which files the engine wrote, moved
// or removed, so the app can have Android scan them. Android keeps a file
// written by path pending until then, and gallery apps do not see it before
// the phone restarts or Android gets around to it by itself.
package mediastore

import (
	"encoding/json"
	"io"
	"log"
	"net"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/ownsocket"
)

const (
	// settle gathers the files of a run into a few messages.
	settle = time.Second
	// most keeps a message short enough to be read at once.
	most = 500
	// patience is how long the app gets to take a message. It only queues the
	// paths, so one that needs longer is not listening.
	patience = 5 * time.Second
)

var app teller

// UseSocket names the socket the phone app listens on. Without one there is no
// media store to tell, and Changed does nothing.
func UseSocket(socket string) {
	app.connect(func() (net.Conn, error) { return ownsocket.Dial(socket) })
}

// Changed notes files of f that were written, moved or removed. Only a local
// side is in the media store.
func Changed(f fs.Fs, remotes ...string) {
	if f.Name() != "local" {
		return
	}
	for _, remote := range remotes {
		ChangedPath(filepath.Join(f.Root(), filepath.FromSlash(remote)))
	}
}

// ChangedPath is Changed for a path on this machine.
func ChangedPath(path string) { app.add(path) }

// Flush sends what was noted so far. The app stops the engine soon after a
// run, before the timer would.
func Flush() { app.flush() }

type teller struct {
	// sending keeps the messages in order and makes Flush wait for one that
	// is on its way.
	sending sync.Mutex

	mu    sync.Mutex
	dial  func() (net.Conn, error)
	paths []string
	noted map[string]bool
	due   *time.Timer
}

func (t *teller) connect(dial func() (net.Conn, error)) {
	t.mu.Lock()
	defer t.mu.Unlock()
	t.dial = dial
}

func (t *teller) add(path string) {
	// Android leaves hidden folders out of the media store, the trash among
	// them.
	if strings.Contains(filepath.ToSlash(path), "/.") {
		return
	}
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.dial == nil || t.noted[path] {
		return
	}
	if t.noted == nil {
		t.noted = map[string]bool{}
		t.due = time.AfterFunc(settle, t.flush)
	}
	t.noted[path] = true
	t.paths = append(t.paths, path)
}

func (t *teller) flush() {
	t.sending.Lock()
	defer t.sending.Unlock()
	t.mu.Lock()
	dial, paths := t.dial, t.paths
	if t.due != nil {
		t.due.Stop()
	}
	t.paths, t.noted, t.due = nil, nil, nil
	t.mu.Unlock()

	for len(paths) > 0 {
		n := min(most, len(paths))
		if err := tell(dial, paths[:n]); err != nil {
			log.Printf("media store: could not tell the app of %d changed files: %v", len(paths), err)
			return
		}
		paths = paths[n:]
	}
}

// tell sends one message, a JSON list of paths, and waits for the app to close
// the connection, which it does once it has them. See Gallery.kt.
func tell(dial func() (net.Conn, error), paths []string) error {
	conn, err := dial()
	if err != nil {
		return err
	}
	defer conn.Close()
	if err := conn.SetDeadline(time.Now().Add(patience)); err != nil {
		return err
	}
	if err := json.NewEncoder(conn).Encode(paths); err != nil {
		return err
	}
	_, err = io.Copy(io.Discard, conn)
	return err
}
