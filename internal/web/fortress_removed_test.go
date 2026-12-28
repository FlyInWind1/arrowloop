package web_test

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/fortress"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

func TestTheServedRelayDropsThePhraseFromBeforeOnceTheMoveEnds(t *testing.T) {
	web.ShortenMoveWait(t, 100*time.Millisecond)
	url := testRelay(t)
	a, b := newNode(t, url), newNode(t, url)
	pair(t, a, b)
	own := a.server.Pairing.Get().Secret
	b.server.StopPairing()
	a.saveRelay(t, `{"serve":true}`)
	a.join(t, newWords(t))
	old := dialServed(t, a, pairing.Domain.GroupKey(own))
	eventually(t, "the member on the served relay", func() bool { return a.relay(t).ServeClients == 1 })

	a.server.BackdateMove(t, 30*24*time.Hour+time.Minute)
	eventually(t, "the move to end", func() bool { return a.server.Pairing.Get().MoveFrom == nil })
	if !closed(old) {
		t.Error("the served relay kept a connection of the phrase from before the fortress")
	}
}

func TestTheServedRelayDropsTheOldFortressPhraseAfterThirtyDays(t *testing.T) {
	n, _, secret := inFortressOnRelay(t)
	n.saveRelay(t, `{"serve":true}`)
	n.changePhrase(t)
	old := dialServed(t, n, fortress.Domain.GroupKey(secret))
	eventually(t, "the member on the served relay", func() bool { return n.relay(t).ServeClients == 1 })

	n.server.BackdatePhraseChange(t, 30*24*time.Hour+time.Hour)
	if !closed(old) {
		t.Error("the served relay kept a connection of the phrase before the change")
	}
}

func TestARelayNamedByACodeReplacesTheOneTakenOverBefore(t *testing.T) {
	n := newNode(t, "")
	own := testRelay(t)
	if err := n.server.Pairing.Update(func(st *pairing.State) error {
		st.RelayMode, st.RelayURL, st.RelayFrom, st.RelayChosen = pairing.ModeOwn, "wss://old.example.org", "cellar", time.Now()
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	body, err := json.Marshal(map[string]string{"phrase": newWords(t) + "\n" + own})
	if err != nil {
		t.Fatal(err)
	}
	if status, answer := n.send(t, http.MethodPost, "/api/connect/join", string(body)); status != http.StatusOK {
		t.Fatalf("join = %d %s", status, answer)
	}
	if v := n.relay(t); v.Mode != pairing.ModeOwn || v.RelayURL != own || v.From != "" {
		t.Errorf("after joining with a code the relay is %+v, want the one the code names", v)
	}
}
