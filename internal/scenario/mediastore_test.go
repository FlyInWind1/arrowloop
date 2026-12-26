package scenario

import (
	"encoding/json"
	"net"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/mediastore"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// phone takes the changed files the way the phone app does.
type phone struct {
	mu    sync.Mutex
	paths []string
}

var listening = sync.OnceValues(func() (*phone, error) {
	dir, err := os.MkdirTemp("", "al-media")
	if err != nil {
		return nil, err
	}
	socket := filepath.Join(dir, "s")
	ln, err := net.Listen("unix", socket)
	if err != nil {
		return nil, err
	}
	mediastore.UseSocket(socket)
	p := &phone{}
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			var paths []string
			if json.NewDecoder(conn).Decode(&paths) == nil {
				p.mu.Lock()
				p.paths = append(p.paths, paths...)
				p.mu.Unlock()
			}
			conn.Close()
		}
	}()
	return p, nil
})

// told returns the files below root the phone heard of since the last call.
func told(t *testing.T, root string) []string {
	t.Helper()
	p, err := listening()
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	mediastore.Flush()
	p.mu.Lock()
	defer p.mu.Unlock()
	var here []string
	for _, path := range p.paths {
		// rclone gives its local paths this prefix on Windows.
		path = strings.TrimPrefix(path, `\\?\`)
		if rel, err := filepath.Rel(root, path); err == nil && !strings.HasPrefix(rel, "..") {
			here = append(here, filepath.ToSlash(rel))
		}
	}
	p.paths = nil
	slices.Sort(here)
	return slices.Compact(here)
}

func wantTold(t *testing.T, root string, want ...string) {
	t.Helper()
	if got := told(t, root); !slices.Equal(got, want) {
		t.Fatalf("the media store heard of %q, want %q", got, want)
	}
}

func TestTheMediaStoreHearsOfEveryFileARunChanges(t *testing.T) {
	j := newJob(t, quick())
	told(t, j.right)

	write(t, j.left, "DCIM/one.jpg", "first")
	write(t, j.left, "DCIM/two.jpg", "second")
	j.sync(t)
	wantTold(t, j.right, "DCIM/one.jpg", "DCIM/two.jpg")

	j.sync(t)
	wantTold(t, j.right)

	write(t, j.left, "DCIM/one.jpg", "first, edited")
	j.sync(t)
	wantTold(t, j.right, "DCIM/one.jpg")

	if err := os.Rename(filepath.Join(j.left, "DCIM", "two.jpg"), filepath.Join(j.left, "DCIM", "three.jpg")); err != nil {
		t.Fatal(err)
	}
	j.sync(t)
	wantTold(t, j.right, "DCIM/three.jpg", "DCIM/two.jpg")

	if err := os.Remove(filepath.Join(j.left, "DCIM", "three.jpg")); err != nil {
		t.Fatal(err)
	}
	j.sync(t)
	wantTold(t, j.right, "DCIM/three.jpg")
}

func TestTheMediaStoreHearsOfBothVersionsOfAConflict(t *testing.T) {
	told(t, "")
	j := keptBoth(t)
	open := openConflicts(t, j)
	if len(open) != 1 {
		t.Fatalf("open conflicts: %d", len(open))
	}
	heard := told(t, j.right)
	for _, name := range []string{"docs/notes.txt", open[0].Copy} {
		if !slices.Contains(heard, name) {
			t.Fatalf("heard of %q, not of %s", heard, name)
		}
	}

	decide(t, j, apply.Decision{Copy: open[0].Copy, Keep: plan.KeepLeft})
	wantTold(t, j.right, open[0].Copy, "docs/notes.txt")
}
