package web_test

import (
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"sync"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/fortress"
	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/member"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// pairedOnly is an instance in the pairing of a phrase and not in its
// fortress. It answers every call with 404 and keeps what it was asked.
type pairedOnly struct {
	*group.Group
	id string

	mu     sync.Mutex
	bodies map[string][]byte
}

func openPairedOnly(t *testing.T, relayURL, name string, secret []byte, id member.Identity) *pairedOnly {
	t.Helper()
	p := &pairedOnly{id: id.ID(), bodies: map[string][]byte{}}
	g, err := group.Open(group.Config{
		Domain: pairing.Domain, Secret: secret, Identity: id, Self: group.Self{Name: name, Deployment: "server"},
		Relay: group.RelayOwn, RelayURL: relayURL, Store: &memStore{}, Kinds: []member.Kind{member.KindInstance},
	}, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		p.mu.Lock()
		p.bodies[r.URL.Path] = body
		p.mu.Unlock()
		http.NotFound(w, r)
	}))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = g.Close() })
	p.Group = g
	return p
}

func newIdentity(t *testing.T) member.Identity {
	t.Helper()
	id, err := member.NewIdentity(member.KindInstance)
	if err != nil {
		t.Fatal(err)
	}
	return id
}

func (p *pairedOnly) trust(t *testing.T, id string) {
	t.Helper()
	eventually(t, "the other instance to be let in", func() bool { return p.Approve(id) == nil })
}

func (n *node) approve(t *testing.T, p *pairedOnly) {
	t.Helper()
	eventually(t, "the instance to wait for approval", func() bool {
		return slices.ContainsFunc(n.connect(t).Pending, func(m struct {
			ID string `json:"id"`
		}) bool {
			return m.ID == p.id
		})
	})
	if status, body := n.send(t, http.MethodPost, "/api/connect/devices/"+p.id+"/approve", "{}"); status != http.StatusNoContent {
		t.Fatalf("approve = %d %s", status, body)
	}
	own, err := member.FromSeed(member.KindInstance, n.server.Pairing.Get().Member)
	if err != nil {
		t.Fatal(err)
	}
	p.trust(t, own.ID())
	eventually(t, "the instance to answer", func() bool {
		return slices.ContainsFunc(n.instances(t), func(r instanceRow) bool { return r.ID == p.id && r.State == "error" })
	})
}

func (n *node) takeOut(t *testing.T, id string) {
	t.Helper()
	if status, body := n.send(t, http.MethodDelete, "/api/connect/members/"+id, ""); status != http.StatusNoContent {
		t.Fatalf("take the instance out = %d %s", status, body)
	}
}

func TestAnInstanceTakenOutOfThePairingAloneClosesTheFortressToNewKeys(t *testing.T) {
	for _, tc := range []struct {
		what string
		out  func(t *testing.T, n *node, p *pairedOnly)
	}{
		{"removed", func(t *testing.T, n *node, p *pairedOnly) {
			n.approve(t, p)
			n.takeOut(t, p.id)
		}},
		{"refused", func(t *testing.T, n *node, p *pairedOnly) {
			eventually(t, "the instance to wait for approval", func() bool { return len(n.connect(t).Pending) == 1 })
			if status, body := n.send(t, http.MethodPost, "/api/connect/devices/"+p.id+"/refuse", "{}"); status != http.StatusNoContent {
				t.Fatalf("refuse = %d %s", status, body)
			}
		}},
	} {
		t.Run(tc.what, func(t *testing.T) {
			n, url, secret := inFortressOnRelay(t)
			p := openPairedOnly(t, url, "Attic", secret, newIdentity(t))
			tc.out(t, n, p)

			back, backID := openFortress(t, url, nil, "arrowloop", "Attic", func(c *fortress.Config) { c.Secret = secret })
			eventually(t, "the phrase alone to be turned away", back.ShutOut)
			if n.approvedIn(t, backID) {
				t.Error("the phrase alone brought the instance back into the pairing")
			}
		})
	}
}

func TestAnInstanceThatSteppedOutFollowsItsPairingAndStaysOut(t *testing.T) {
	url := testRelay(t)
	a, b := newNode(t, url), newNode(t, url)
	aID, bID := pair(t, a, b)
	eventually(t, "the two to meet in the fortress", func() bool { return meets(t, a, bID) && meets(t, b, aID) })
	b.post(t, "/api/fortress/step-out")
	eventually(t, "the pairing to go on", func() bool { return a.approvedIn(t, bID) && b.approvedIn(t, aID) })

	words := newWords(t)
	a.join(t, words)
	eventually(t, "the instance that stepped out to take the phrase", func() bool { return b.fortress(t).Phrase })
	eventually(t, "the pairing to go on under it", func() bool { return a.approvedIn(t, bID) && b.approvedIn(t, aID) })
	if v := b.standing(t); v.Joined || !v.SteppedOut {
		t.Errorf("after following the pairing = %+v, want still stepped out", v)
	}
	if v := b.post(t, "/api/fortress/rejoin"); !v.Joined || v.SteppedOut {
		t.Errorf("after rejoining = %+v, want in", v)
	}
	if got := b.shownPhrase(t); got != words {
		t.Errorf("after rejoining it holds %q, want the fortress phrase", got)
	}
}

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
