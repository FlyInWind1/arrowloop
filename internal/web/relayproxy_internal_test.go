package web

import (
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
)

func TestOnlyAnOwnRelayGoesThroughTheProxy(t *testing.T) {
	st := pairing.State{RelayMode: pairing.ModeOwn, RelayURL: "https://cellar.example.org", RelayProxy: " socks5h://127.0.0.1:9050 "}
	if got := relayProxyOf(st); got != "socks5h://127.0.0.1:9050" {
		t.Errorf("the own relay goes through %q", got)
	}
	st.RelayMode = pairing.ModeProject
	if got := relayProxyOf(st); got != "" {
		t.Errorf("the project relay goes through %q, which the kit refuses", got)
	}
}
