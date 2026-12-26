package mediastore

import (
	"encoding/json"
	"errors"
	"net"
	"reflect"
	"strconv"
	"testing"
)

// listen connects t to an app that takes every message, and returns the
// messages in the order they came.
func listen(t *teller) <-chan []string {
	got := make(chan []string, 10)
	t.connect(func() (net.Conn, error) {
		engine, app := net.Pipe()
		go func() {
			defer app.Close()
			var paths []string
			if json.NewDecoder(app).Decode(&paths) == nil {
				got <- paths
			}
		}()
		return engine, nil
	})
	return got
}

func TestEachChangedFileIsToldOnce(t *testing.T) {
	var s teller
	got := listen(&s)
	s.add("/storage/emulated/0/Pictures/a.jpg")
	s.add("/storage/emulated/0/Pictures/b\n.jpg")
	s.add("/storage/emulated/0/Pictures/a.jpg")
	s.flush()
	want := []string{"/storage/emulated/0/Pictures/a.jpg", "/storage/emulated/0/Pictures/b\n.jpg"}
	if told := <-got; !reflect.DeepEqual(told, want) {
		t.Fatalf("told %q, want %q", told, want)
	}
	s.flush()
	if len(got) != 0 {
		t.Fatalf("told again: %q", <-got)
	}
}

func TestChangesAreToldWithoutAFlush(t *testing.T) {
	var s teller
	got := listen(&s)
	s.add("/storage/emulated/0/Pictures/a.jpg")
	if told := <-got; len(told) != 1 {
		t.Fatalf("told %q", told)
	}
}

func TestHiddenFilesAreNotTold(t *testing.T) {
	var s teller
	got := listen(&s)
	s.add("/storage/emulated/0/Pictures/.arrowloop/trash/20261226/a.jpg")
	s.add("/storage/emulated/0/Pictures/.nomedia")
	s.flush()
	if len(got) != 0 {
		t.Fatalf("told %q", <-got)
	}
}

func TestManyFilesGoInSeveralMessages(t *testing.T) {
	var s teller
	got := listen(&s)
	for i := range most + 1 {
		s.add("/storage/emulated/0/Pictures/" + strconv.Itoa(i) + ".jpg")
	}
	s.flush()
	if first, second := <-got, <-got; len(first) != most || len(second) != 1 {
		t.Fatalf("messages of %d and %d files", len(first), len(second))
	}
}

func TestNothingIsKeptWithoutAnApp(t *testing.T) {
	var s teller
	s.add("/home/me/a.jpg")
	if len(s.paths) != 0 {
		t.Fatalf("kept %q", s.paths)
	}
}

func TestAnAppThatIsGoneHoldsNothingUp(t *testing.T) {
	var s teller
	s.connect(func() (net.Conn, error) { return nil, errors.New("connection refused") })
	s.add("/storage/emulated/0/Pictures/a.jpg")
	s.flush()
	if len(s.paths) != 0 {
		t.Fatalf("kept %q", s.paths)
	}
}
