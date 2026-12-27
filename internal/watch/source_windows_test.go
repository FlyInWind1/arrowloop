package watch

import (
	"encoding/binary"
	"path/filepath"
	"testing"
	"time"
	"unicode/utf16"

	"github.com/fsnotify/fsnotify"
	"golang.org/x/sys/windows"
)

// record lays out one change of name the way Windows does, with the fields a
// file server could fill in wrong left to the caller.
func record(name string, next, nameLength uint32) []byte {
	b := binary.LittleEndian.AppendUint32(nil, next)
	b = binary.LittleEndian.AppendUint32(b, windows.FILE_ACTION_MODIFIED)
	b = binary.LittleEndian.AppendUint32(b, nameLength)
	for _, u := range utf16.Encode([]rune(name)) {
		b = binary.LittleEndian.AppendUint16(b, u)
	}
	return b
}

// reported returns the names report hands on for the records in b.
func reported(t *testing.T, root string, b []byte) []string {
	t.Helper()
	tree := &subtrees{events: make(chan fsnotify.Event, 8), done: make(chan struct{})}
	r := &reader{dir: root, buf: append(b, make([]byte, 1024)...), quit: make(chan struct{})}
	ended := make(chan struct{})
	go func() {
		tree.report(r, uint32(len(b)))
		close(ended)
	}()
	select {
	case <-ended:
	case <-time.After(5 * time.Second):
		close(tree.done)
		t.Fatal("the records were read in a circle")
	}
	close(tree.events)
	var names []string
	for ev := range tree.events {
		names = append(names, ev.Name)
	}
	return names
}

func TestEveryChangeInABatchIsReported(t *testing.T) {
	root := t.TempDir()
	got := reported(t, root, append(record("ab", 16, 4), record("cd", 0, 4)...))
	if len(got) != 2 || got[0] != filepath.Join(root, "ab") || got[1] != filepath.Join(root, "cd") {
		t.Errorf("reported %q, want ab and cd", got)
	}
}

func TestABatchThatDoesNotAddUpCountsAsAChangeAtTheRoot(t *testing.T) {
	root := t.TempDir()
	for name, b := range map[string][]byte{
		"a name longer than the batch":          record("ab", 0, 400),
		"a next record past the end":            record("ab", 400, 4),
		"a next record inside this one":         record("ab", 4, 4),
		"a next record that leads back":         append(record("ab", 16, 4), record("cd", 1<<32-16, 4)...),
		"a batch shorter than a record's start": record("ab", 0, 4)[:8],
	} {
		t.Run(name, func(t *testing.T) {
			got := reported(t, root, b)
			if len(got) == 0 || got[len(got)-1] != root {
				t.Errorf("reported %q, want a change at %s last", got, root)
			}
		})
	}
}
