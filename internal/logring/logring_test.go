package logring

import (
	"errors"
	"log"
	"strings"
	"testing"
)

func TestTheRingKeepsTheNewestLinesWithinItsSize(t *testing.T) {
	r := New(16)
	for _, s := range []string{"alpha\n", "bravo\n", "charlie\n", "delta\n", "echo\n"} {
		if _, err := r.Write([]byte(s)); err != nil {
			t.Fatalf("write: %v", err)
		}
	}
	got := r.String()
	if len(got) > 16 {
		t.Fatalf("the ring grew to %d bytes", len(got))
	}
	if !strings.HasSuffix(got, "echo\n") || strings.Contains(got, "alpha") {
		t.Errorf("the ring holds %q, want the newest lines", got)
	}
}

func TestAWriteLargerThanTheRingLeavesItsEnd(t *testing.T) {
	r := New(16)
	if _, err := r.Write([]byte(strings.Repeat("x", 40) + "END")); err != nil {
		t.Fatalf("write: %v", err)
	}
	if got := r.String(); len(got) != 16 || !strings.HasSuffix(got, "END") {
		t.Errorf("the ring holds %q, want the last 16 bytes", got)
	}
}

func TestAFreshRingIsEmpty(t *testing.T) {
	if got := New(64).String(); got != "" {
		t.Errorf("a fresh ring holds %q", got)
	}
}

func TestARingOfNoSizeTakesWritesAndKeepsNothing(t *testing.T) {
	r := New(0)
	if n, err := r.Write([]byte("hello\n")); n != 6 || err != nil {
		t.Fatalf("write = %d, %v", n, err)
	}
	if got := r.String(); got != "" {
		t.Errorf("the ring holds %q", got)
	}
}

type noConsole struct{}

func (noConsole) Write([]byte) (int, error) { return 0, errors.New("the handle is invalid") }

func TestTheRingKeepsTheLogOfAProgramWithoutAConsole(t *testing.T) {
	r := New(64)
	log.New(r.Tee(noConsole{}), "", 0).Print("the server did not answer")
	if got := r.String(); got != "the server did not answer\n" {
		t.Fatalf("the ring holds %q, want the line", got)
	}
}
