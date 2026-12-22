package web

import (
	"bytes"
	"testing"
	"time"

	kitfortress "github.com/junkerderprovinz/parleyport/kit/fortress"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
)

func servingWith(t *testing.T, st pairing.State) *Server {
	t.Helper()
	store, err := pairing.Open(t.TempDir(), bytes.Repeat([]byte{3}, 32))
	if err != nil {
		t.Fatal(err)
	}
	// Storing a new secret clears the phrases kept from before, so a second
	// update sets them.
	for range 2 {
		if err := store.Update(func(stored *pairing.State) error { *stored = st; return nil }); err != nil {
			t.Fatal(err)
		}
	}
	return &Server{Pairing: store}
}

func TestTheServedRelayAdmitsEveryGroupAFortressMemberDials(t *testing.T) {
	now, own, before := bytes.Repeat([]byte{1}, 16), bytes.Repeat([]byte{2}, 16), bytes.Repeat([]byte{4}, 16)
	s := servingWith(t, pairing.State{
		Secret: now, Fortress: true, RelayServe: true,
		MoveFrom: own, PairingPrevious: own, FortressPrevious: before,
	})
	admit := s.servedRelay().Admit
	for what, key := range map[string]string{
		"the pairing":                            pairing.Domain.GroupKey(now),
		"the fortress":                           kitfortress.Domain.GroupKey(now),
		"the pairing moving from its own phrase": pairing.Domain.GroupKey(own),
		"the fortress on its phrase before":      kitfortress.Domain.GroupKey(before),
	} {
		if !admit(key) {
			t.Errorf("the served relay turns away %s", what)
		}
	}
	for what, key := range map[string]string{
		"another group":                      pairing.Domain.GroupKey(bytes.Repeat([]byte{9}, 16)),
		"the pairing on the fortress before": pairing.Domain.GroupKey(before),
	} {
		if admit(key) {
			t.Errorf("the served relay admits %s", what)
		}
	}
}

func TestTheServedRelayOfAPairingAdmitsThePairingAlone(t *testing.T) {
	secret := bytes.Repeat([]byte{1}, 16)
	s := servingWith(t, pairing.State{Secret: secret, RelayServe: true})
	admit := s.servedRelay().Admit
	if !admit(pairing.Domain.GroupKey(secret)) {
		t.Error("the served relay turns away its own pairing")
	}
	if admit(kitfortress.Domain.GroupKey(secret)) {
		t.Error("the served relay of an instance in no fortress admits a fortress")
	}
}

func TestARoundAskedForDuringAnotherRunsAfterIt(t *testing.T) {
	var r rounds
	began, end, ran := make(chan struct{}), make(chan struct{}), make(chan string, 3)
	r.ask(func() {
		close(began)
		<-end
		ran <- "first"
	})
	<-began
	r.ask(func() { ran <- "second" })
	r.ask(func() { ran <- "third" })
	close(end)
	for _, want := range []string{"first", "third"} {
		select {
		case got := <-ran:
			if got != want {
				t.Fatalf("%s ran, want %s", got, want)
			}
		case <-time.After(10 * time.Second):
			t.Fatalf("the %s round never ran", want)
		}
	}
}
