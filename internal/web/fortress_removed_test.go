package web_test

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
)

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
