package web

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/relay"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
)

// An own relay chosen by hand on one instance goes to every instance of the
// group, which takes it over and remembers where it came from. An instance on
// its own relay is gone from ParleyPort, so a member that only learned the
// address while running would lose it with its next start, and a phone could
// not find the group again away from home.

// takeRelayPath is where a member hears the own relay another one chose.
const takeRelayPath = "/api/group/relay"

// relayWord is what a member is told: the relay chosen by hand, "" for
// ParleyPort, and when.
type relayWord struct {
	RelayURL string    `json:"relayUrl"`
	Chosen   time.Time `json:"chosen"`
}

// chosenBefore stands for when an own relay was chosen on a release that did
// not keep the time: later than nothing, earlier than any choice it keeps.
var chosenBefore = time.Unix(1, 0)

// relayToTell is what this instance tells the others, and false while it
// follows another instance or nobody ever chose a relay here.
func relayToTell(st pairing.State) (relayWord, bool) {
	chosen := st.RelayChosen
	if chosen.IsZero() && st.Mode() == pairing.ModeOwn && st.RelayFrom == "" {
		chosen = chosenBefore
	}
	if st.RelayFrom != "" || chosen.IsZero() {
		return relayWord{}, false
	}
	w := relayWord{Chosen: chosen}
	if st.Mode() == pairing.ModeOwn {
		w.RelayURL = strings.TrimSpace(st.RelayURL)
	}
	return w, true
}

// ownRelayWait bounds how long a save waits for the own relay it names.
var ownRelayWait = 10 * time.Second

// relayAnswers reports whether the relay st names takes this instance in. A
// member reached over the relay alone could not be called back from an address
// nobody answers on, so the group hears of an own relay only after this.
func (s *Server) relayAnswers(ctx context.Context, st pairing.State) bool {
	if st.Mode() != pairing.ModeOwn {
		return true
	}
	id, ok := s.identity()
	target := relayTarget(st)
	if !ok || target == "" {
		return false
	}
	var proxy *url.URL
	if raw := relayProxyOf(st); raw != "" {
		var err error
		if proxy, err = url.Parse(raw); err != nil {
			return false
		}
	}
	turned := make(chan struct{}, 1)
	c, err := relay.NewClient(relay.ClientOptions{
		URL:      target,
		Key:      pairing.Domain.GroupKey(st.Secret),
		FrameKey: pairing.Domain.FrameKey(st.Secret),
		Signing:  pairing.Domain.Signing(),
		Self:     relay.Announce{Name: s.instanceName(st), Deployment: s.Deployment},
		Identity: &id,
		Proxy:    proxy,
		OnChange: func() {
			select {
			case turned <- struct{}{}:
			default:
			}
		},
	})
	if err != nil {
		return false
	}
	c.Start()
	defer func() { _ = c.Close() }()
	ctx, cancel := context.WithTimeout(ctx, ownRelayWait)
	defer cancel()
	for !c.Connected() {
		select {
		case <-turned:
		case <-ctx.Done():
			return false
		}
	}
	return true
}

// tellRelay passes word on to the approved instances in reach that have not
// heard it yet. A member that answers keeps it in s.toldRelay, so one in reach
// later hears it then.
func (s *Server) tellRelay(ctx context.Context, g *group.Group, word relayWord) {
	body, err := json.Marshal(word)
	if err != nil {
		return
	}
	for _, id := range s.onlineInstances("") {
		s.toldMu.Lock()
		told := s.toldRelay[id] == word
		s.toldMu.Unlock()
		if told {
			continue
		}
		status, _, err := g.Call(ctx, id, http.MethodPut, takeRelayPath, body)
		if err != nil || status >= 300 {
			continue
		}
		s.toldMu.Lock()
		if s.toldRelay == nil {
			s.toldRelay = map[string]relayWord{}
		}
		s.toldRelay[id] = word
		s.toldMu.Unlock()
	}
}

// tellRelayLater runs tellRelay in the background, for a member that came into
// reach. dialed is the relay the group was opened on: one still open on the
// relay before a change says nothing of whether the new one answers.
func (s *Server) tellRelayLater(dialed string) {
	word, ok := relayToTell(s.Pairing.Get())
	if !ok || word.RelayURL != dialed {
		return
	}
	s.telling.ask(func() {
		g := s.joined()
		if g == nil || word.RelayURL != "" && !g.RelayConnected() {
			return
		}
		ctx, cancel := context.WithTimeout(context.Background(), 2*relayTimeout)
		defer cancel()
		s.tellRelay(ctx, g, word)
	})
}

// rounds runs one round at a time in the background. Of those asked for while
// one is going, the last runs after it, since the one going may already be
// past what they are about.
type rounds struct {
	mu    sync.Mutex
	going bool
	next  func()
}

func (r *rounds) ask(round func()) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.going {
		r.next = round
		return
	}
	r.going = true
	go func() {
		for round != nil {
			round()
			r.mu.Lock()
			round, r.next = r.next, nil
			r.going = round != nil
			r.mu.Unlock()
		}
	}()
}

// groupTakeRelay takes over the relay a member chose by hand. Any approved
// member may move this one, as it may open its whole interface.
func (s *Server) groupTakeRelay(w http.ResponseWriter, r *http.Request) {
	c, ok := group.CallerOf(r.Context())
	if !ok {
		writeError(w, http.StatusForbidden, errors.New("only a member of the group passes a relay on"))
		return
	}
	var word relayWord
	if !readBody(w, r, &word) {
		return
	}
	if word.RelayURL != "" {
		if err := checkRelayURL(word.RelayURL); err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
	}
	if pairing.Ahead(word.Chosen) {
		s.logf("pairing: %s passed its relay on with a time in the future, so it is not taken; one of the two clocks is wrong", s.callerName(r))
		writeError(w, http.StatusBadRequest, errors.New("this relay was chosen in the future, so set the clocks of both instances and choose it again"))
		return
	}
	changed := false
	if err := s.Pairing.Update(func(st *pairing.State) error {
		changed = st.TakeRelay(c.ID, strings.TrimSpace(word.RelayURL), word.Chosen)
		return nil
	}); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
	if changed {
		s.logf("pairing: %s passed its relay on, so this instance follows it", s.callerName(r))
		// The group answers this call, so it is opened again once the answer
		// is on its way.
		go s.applyGroup()
	}
}

// relayFrom names the member whose relay this instance took over, by its
// name, or its id while that is unknown.
func (s *Server) relayFrom(st pairing.State) string {
	if st.RelayFrom == "" {
		return ""
	}
	for _, m := range s.instances() {
		if m.ID == st.RelayFrom && m.Name != "" {
			return m.Name
		}
	}
	return st.RelayFrom
}

// handChosen reports whether a save of the relay card changed the relay this
// instance meets its group on.
func handChosen(before, after pairing.State) bool {
	return before.Mode() != after.Mode() || before.Mode() == pairing.ModeOwn && !relay.SameRelay(before.RelayURL, after.RelayURL)
}
