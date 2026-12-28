package web_test

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/fortress"
	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/member"
	"github.com/junkerderprovinz/parleyport/kit/phrase"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

const changedPhrase = "/api/fortress/changed-phrase"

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

// asked reports whether p was called at a path below path, and with what.
func (p *pairedOnly) asked(path string) (bool, []byte) {
	p.mu.Lock()
	defer p.mu.Unlock()
	var all []byte
	found := false
	for at, body := range p.bodies {
		if strings.HasPrefix(at, path) {
			found, all = true, append(all, body...)
		}
	}
	return found, all
}

// trust lets instance id in on p, which answers and hears nobody else.
func (p *pairedOnly) trust(t *testing.T, id string) {
	t.Helper()
	eventually(t, "the other instance to be let in", func() bool { return p.Approve(id) == nil })
}

// approve lets p and n in on each other.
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

func TestANewPhraseGoesOnlyToInstancesMetBeforeTheLastRemoval(t *testing.T) {
	n, url, secret := inFortressOnRelay(t)
	early := openPairedOnly(t, url, "Attic", secret, newIdentity(t))
	n.approve(t, early)
	_, otherID := openFortress(t, url, nil, "firesquire", "Tower", func(c *fortress.Config) { c.Secret = secret })
	eventually(t, "the other app to be listed", func() bool { return meets(t, n, otherID) })
	if status, body := n.send(t, http.MethodDelete, "/api/fortress/members/"+otherID, ""); status != http.StatusOK {
		t.Fatalf("remove = %d %s", status, body)
	}
	late := openPairedOnly(t, url, "Shed", secret, newIdentity(t))
	n.approve(t, late)

	_, left := n.changePhrase(t)
	if asked, _ := early.asked(changedPhrase); !asked {
		t.Error("an instance met before the removal was not offered the new phrase")
	}
	if asked, _ := late.asked(changedPhrase); asked {
		t.Error("an instance met after the removal was offered the new phrase")
	}
	if !slices.Contains(left, "Shed") {
		t.Errorf("the change left %v on the old phrase, want Shed among them", left)
	}
}

func TestANewPhraseNeverTravelsUnderTheOldOneAlone(t *testing.T) {
	n, url, secret := inFortressOnRelay(t)
	p := openPairedOnly(t, url, "Attic", secret, newIdentity(t))
	n.approve(t, p)

	words, left := n.changePhrase(t)
	next, err := phrase.Decode(words)
	if err != nil {
		t.Fatal(err)
	}
	_, sent := p.asked(changedPhrase)
	var plain struct{ Secret []byte }
	if _ = json.Unmarshal(sent, &plain); bytes.Equal(plain.Secret, next) {
		t.Error("the new phrase went out to an instance that offered no key for it")
	}
	if !slices.Contains(left, "Attic") {
		t.Errorf("the change left %v on the old phrase, want Attic among them", left)
	}
}

func TestAnInstanceOutsideTheFortressTakesTheNewPhraseThroughThePairing(t *testing.T) {
	url := testRelay(t)
	a, b := newNode(t, url), newNode(t, url)
	aID, bID := pair(t, a, b)
	a.join(t, newWords(t))
	eventually(t, "the two to meet in the fortress", func() bool { return meets(t, a, bID) && meets(t, b, aID) })
	b.post(t, "/api/fortress/step-out")
	eventually(t, "the pairing to go on", func() bool {
		rows := a.instances(t)
		return len(rows) == 1 && rows[0].State == "ok" && !meets(t, a, bID)
	})

	words, left := a.changePhrase(t)
	if len(left) != 0 {
		t.Errorf("the change left %v on the old phrase", left)
	}
	if got := b.shownPhrase(t); got != words {
		t.Errorf("the instance that stepped out holds %q, want the new phrase", got)
	}
	if v := b.standing(t); v.Joined || !v.SteppedOut {
		t.Errorf("after the change = %+v, want still stepped out", v)
	}
}

func TestAnInstanceTakenOutDuringTheMoveNeitherHandsOnNorHearsAPhrase(t *testing.T) {
	url := testRelay(t)
	a, b := newNode(t, url), newNode(t, url)
	aID, bID := pair(t, a, b)
	own := b.server.Pairing.Get()
	id, err := member.FromSeed(member.KindInstance, own.Member)
	if err != nil {
		t.Fatal(err)
	}
	b.server.StopPairing()
	a.join(t, newWords(t))
	taken := openPairedOnly(t, url, "Attic", own.Secret, id)
	taken.trust(t, aID)
	eventually(t, "the group from before to answer", func() bool {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		status, _, err := taken.Call(ctx, aID, http.MethodGet, "/", nil)
		return err == nil && status == http.StatusNotFound
	})
	a.takeOut(t, bID)

	held := a.server.Pairing.Get().Secret
	body, err := json.Marshal(map[string][]byte{"from": held, "secret": bytes.Repeat([]byte{7}, phrase.SecretLen)})
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	for _, path := range []string{changedPhrase + "/key", changedPhrase} {
		if status, answer, err := taken.Call(ctx, aID, http.MethodPost, path, body); err == nil && status < 300 {
			t.Errorf("%s from an instance taken out = %d %s", path, status, answer)
		}
	}
	if !bytes.Equal(a.server.Pairing.Get().Secret, held) {
		t.Fatal("an instance taken out changed the fortress phrase")
	}

	a.changePhrase(t)
	if asked, _ := taken.asked(changedPhrase); asked {
		t.Error("an instance taken out was offered the new phrase")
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
