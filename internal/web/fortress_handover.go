package web

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"slices"
	"sync"
	"time"

	"filippo.io/age"

	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/member"
)

// changedPhrasePath is where an instance of the pairing takes the phrase the
// fortress changed to when the fortress did not reach it, such as one that
// took the phrase moments before and is not there yet. It answers in the
// pairing and, while its instances move, under the app's own phrase. A member
// taken out still knows the phrase those calls are sealed under, so the new
// one is sealed once more for a key the receiver makes at changedPhraseKeyPath.
const (
	changedPhrasePath    = "/api/fortress/changed-phrase"
	changedPhraseKeyPath = changedPhrasePath + "/key"
)

// changedPhrase carries the phrase the fortress changed from as well, which
// shows that the sender held the one it replaces, so that no sibling can turn
// an instance back to an older phrase or into another fortress.
type changedPhrase struct {
	From   []byte `json:"from"`
	Secret []byte `json:"secret"`
}

// sealedChange is a changedPhrase as it travels. An instance older than
// changedPhraseKeyPath sends the two phrases as they are.
type sealedChange struct {
	changedPhrase
	Sealed []byte `json:"sealed"`
}

type changeKey struct {
	Recipient string `json:"recipient"`
}

// changeKeys holds the key each instance about to hand over a phrase was
// given to seal it for. A key opens one phrase.
type changeKeys struct {
	mu     sync.Mutex
	byFrom map[string]offeredKey
}

type offeredKey struct {
	key   *age.HybridIdentity
	until time.Time
}

func (k *changeKeys) offer(from string) (string, error) {
	key, err := age.GenerateHybridIdentity()
	if err != nil {
		return "", err
	}
	k.mu.Lock()
	defer k.mu.Unlock()
	if k.byFrom == nil {
		k.byFrom = map[string]offeredKey{}
	}
	k.byFrom[from] = offeredKey{key: key, until: time.Now().Add(relayTimeout)}
	return key.Recipient().String(), nil
}

func (k *changeKeys) open(from string, sealed []byte) (changedPhrase, error) {
	k.mu.Lock()
	offered, ok := k.byFrom[from]
	delete(k.byFrom, from)
	k.mu.Unlock()
	if !ok || time.Now().After(offered.until) {
		return changedPhrase{}, errors.New("the key for this phrase ran out, so ask for another one")
	}
	r, err := age.Decrypt(bytes.NewReader(sealed), offered.key)
	if err != nil {
		return changedPhrase{}, err
	}
	var change changedPhrase
	err = json.NewDecoder(r).Decode(&change)
	return change, err
}

func (c changedPhrase) seal(recipient string) ([]byte, error) {
	to, err := age.ParseHybridRecipient(recipient)
	if err != nil {
		return nil, err
	}
	plain, err := json.Marshal(c)
	if err != nil {
		return nil, err
	}
	var out bytes.Buffer
	w, err := age.Encrypt(&out, to)
	if err != nil {
		return nil, err
	}
	if _, err := w.Write(plain); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	return json.Marshal(map[string][]byte{"sealed": out.Bytes()})
}

// hand gives c to instance id of g and reports whether it took it. One that
// offers no key gets nothing, and its owner enters the new words there.
func (c changedPhrase) hand(ctx context.Context, g *group.Group, id string) bool {
	ctx, cancel := context.WithTimeout(ctx, relayTimeout)
	defer cancel()
	status, raw, err := g.Call(ctx, id, http.MethodPost, changedPhraseKeyPath, nil)
	var key changeKey
	if err != nil || status != http.StatusOK || json.Unmarshal(raw, &key) != nil {
		return false
	}
	body, err := c.seal(key.Recipient)
	if err != nil {
		return false
	}
	status, _, err = g.Call(ctx, id, http.MethodPost, changedPhrasePath, body)
	return err == nil && status == http.StatusNoContent
}

// metBeforeRemoval lists the members of g, without those first met after
// somebody was taken out since. Whoever was taken out still holds the phrase
// and may be back under another key.
func metBeforeRemoval(g *group.Group, since time.Time) []group.Member {
	var removed time.Time
	for _, at := range g.Roster().Removed {
		if at.After(since) && at.After(removed) {
			removed = at
		}
	}
	members := g.Members()
	if removed.IsZero() {
		return members
	}
	return slices.DeleteFunc(members, func(m group.Member) bool { return m.Met.IsZero() || !m.Met.Before(removed) })
}

// handsOnPhrase is the instance a call about a changed phrase comes from, or
// false after refusing the call. The group from before the fortress hears
// late who was taken out, so the pairing is asked as well.
func (s *Server) handsOnPhrase(w http.ResponseWriter, r *http.Request) (string, bool) {
	if c, ok := group.CallerOf(r.Context()); ok && c.Kind == member.KindInstance {
		if g := s.joined(); g != nil {
			if _, out := g.Roster().Removed[c.ID]; !out {
				return c.ID, true
			}
		}
	}
	writeError(w, http.StatusForbidden, errors.New("only an instance of the group hands on a phrase"))
	return "", false
}

func (s *Server) offerChangeKey(w http.ResponseWriter, r *http.Request) {
	from, ok := s.handsOnPhrase(w, r)
	if !ok {
		return
	}
	recipient, err := s.changeKeys.offer(from)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, changeKey{Recipient: recipient})
}
