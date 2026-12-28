package web

// Pairing, as in KnightLoader and BombVault: one instance makes a phrase of
// twelve words, the others enter it, and from then on they call each other's
// API, directly on one network and over the relay elsewhere, sealed under a
// key only the phrase gives and signed with a key of each instance's own.
// Every instance approves every other one before it is served, and one taken
// out of the group has its key revoked on every instance. The kit's group does
// all of that; this file is what ArrowLoop puts around it.

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/hmac"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	kitfortress "github.com/junkerderprovinz/parleyport/kit/fortress"
	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/lan"
	"github.com/junkerderprovinz/parleyport/kit/member"
	"github.com/junkerderprovinz/parleyport/kit/phrase"
	"github.com/junkerderprovinz/parleyport/kit/relay"

	"github.com/junkerderprovinz/arrowloop/internal/direct"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/shares"
)

// pairingRoutes registers what the Pairing tile and the overview ask.
func (s *Server) pairingRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/connect", s.readConnect)
	mux.HandleFunc("PUT /api/connect", s.renameInstance)
	mux.HandleFunc("DELETE /api/connect", s.leaveGroup)
	mux.HandleFunc("POST /api/connect/activate", s.activateGroup)
	mux.HandleFunc("POST /api/connect/join", s.joinGroup)
	mux.HandleFunc("POST /api/connect/reveal", s.revealPhrase)
	mux.HandleFunc("DELETE /api/connect/members/{id}", s.removeMember)
	mux.HandleFunc("POST /api/connect/devices/{id}/approve", s.approveMember)
	mux.HandleFunc("POST /api/connect/devices/{id}/refuse", s.refuseMember)
	mux.HandleFunc("GET /api/relay/config", s.readRelay)
	mux.HandleFunc("PUT /api/relay/config", s.writeRelay)
	// Open like a relay of its own: the relay key in the first frame is the
	// credential, and nothing but the keys of this instance's groups get in.
	mux.HandleFunc("GET "+servedRelayPath, s.serveRelay)
	mux.HandleFunc("GET "+servedBridgePath, s.serveBridge)
	mux.HandleFunc("GET /api/instances", s.listInstances)
	mux.HandleFunc("POST /api/instances/{id}/jobs/{name}/{action}", s.instanceJob)
	mux.HandleFunc("GET /api/instances/{id}/jobs/{name}/config", s.instanceJobConfig)
	mux.HandleFunc("PUT /api/instances/{id}/jobs/{name}/config", s.instanceJobConfig)
	mux.HandleFunc("GET /api/instances/{id}/places", s.instancePlaces)
	mux.HandleFunc("GET /api/instances/{id}/browse", s.instanceBrowse)
	mux.HandleFunc("GET /api/instances/{id}/shares", s.instanceShares)
}

// StartPairing joins the group this instance is in. Call it once the server
// is set up; without a pairing store it does nothing.
func (s *Server) StartPairing() {
	if s.Pairing == nil {
		return
	}
	s.groupMu.Lock()
	defer s.groupMu.Unlock()
	s.stopped = false
	s.openGroupLocked()
}

// StopPairing leaves the relay and the network.
func (s *Server) StopPairing() {
	s.groupMu.Lock()
	defer s.groupMu.Unlock()
	s.stopped = true
	s.closeGroupLocked()
	s.liveMu.Lock()
	r := s.route
	s.route = nil
	s.liveMu.Unlock()
	if r != nil {
		if err := r.Close(); err != nil {
			s.logf("pairing: could not close the port the group called: %v", err)
		}
	}
}

// routeCheck is how often an app looks whether its address on the network
// changed.
var routeCheck = 30 * time.Second

// openRouteLocked opens the app's own port for the group, once.
func (s *Server) openRouteLocked() {
	if s.OpenRoute == nil || s.ownRoute() != nil {
		return
	}
	r, err := s.OpenRoute(http.HandlerFunc(s.serveDirect))
	if err != nil {
		s.trouble("pairing: could not listen on the network, so the others of the group reach this instance over the relay alone: %v", err)
		return
	}
	s.liveMu.Lock()
	s.route = r
	s.liveMu.Unlock()
	r.Follow(routeCheck, s.routeMoved)
}

// routeMoved announces the route afresh on the network as it is now and opens
// the group again on it, since the kit takes the network only when a group
// opens.
func (s *Server) routeMoved() {
	s.groupMu.Lock()
	defer s.groupMu.Unlock()
	r := s.ownRoute()
	if r == nil {
		return
	}
	s.closeGroupLocked()
	r.Reannounce()
	s.openGroupLocked()
}

func (s *Server) ownRoute() *direct.Route {
	s.liveMu.Lock()
	defer s.liveMu.Unlock()
	return s.route
}

// network is where the instances of the group on this network find this
// one, nil where they do not.
func (s *Server) network() *lan.Service {
	if r := s.ownRoute(); r != nil {
		return r.LAN()
	}
	return s.LAN
}

// directURL is where the others on the network reach this instance, "" where
// nothing does until a browser shows the address.
func (s *Server) directURL() string {
	if r := s.ownRoute(); r != nil {
		url, _ := r.URLs()
		return url
	}
	return s.DirectURL
}

// wideURL is where the others beyond this network reach this instance.
func (s *Server) wideURL() string {
	if r := s.ownRoute(); r != nil {
		_, wide := r.URLs()
		return wide
	}
	return s.WideURL
}

// relayTimeout bounds what the interface waits for another instance.
const relayTimeout = 15 * time.Second

// joined is the group this instance is in, nil outside one.
func (s *Server) joined() *group.Group {
	s.liveMu.Lock()
	defer s.liveMu.Unlock()
	return s.live
}

// generation counts the groups opened, so a group that heard this instance
// was taken out acts only while it is still the one in use.
func (s *Server) generation() uint64 {
	s.liveMu.Lock()
	defer s.liveMu.Unlock()
	return s.liveGen
}

// applyGroup opens the group again on what is stored now. The kit takes the
// name and the relay only when a group opens.
func (s *Server) applyGroup() {
	s.groupMu.Lock()
	defer s.groupMu.Unlock()
	if s.stopped {
		return
	}
	s.closeGroupLocked()
	s.openGroupLocked()
}

func (s *Server) closeGroupLocked() {
	if s.closeFortressLocked() {
		return
	}
	s.liveMu.Lock()
	g := s.live
	s.live = nil
	s.liveGen++
	s.liveMu.Unlock()
	if g == nil {
		return
	}
	defer s.groupChanged()
	if err := g.Close(); err != nil {
		s.trouble("pairing: could not save the group on leaving it: %v", err)
	}
}

// openGroupLocked joins the stored group, if any. A relay that cannot be
// reached is no error here; the group keeps trying in the background.
func (s *Server) openGroupLocked() {
	// Members admitted under a group this instance left, or before the switch
	// went off, would otherwise stay on until they drop.
	s.servedRelay().Revoke()
	st := s.Pairing.Get()
	if st.Secret == nil {
		return
	}
	id, ok := s.identity()
	if !ok {
		return
	}
	s.openRouteLocked()
	mode, relayURL := relayOf(st)
	gen := s.generation()
	s.openFortressLocked(st, id, mode, relayURL, gen)
}

// relayOf is the relay mode and address st gives the kit.
func relayOf(st pairing.State) (group.RelayMode, string) {
	switch st.Mode() {
	case pairing.ModeOwn:
		return group.RelayOwn, strings.TrimSpace(st.RelayURL)
	}
	return group.RelayProject, ""
}

// relayProxyOf is the proxy st reaches its relay through. The kit takes one
// for an own relay alone, so a proxy kept while the project relay is chosen
// stays out of the group.
func relayProxyOf(st pairing.State) string {
	if st.Mode() != pairing.ModeOwn {
		return ""
	}
	return strings.TrimSpace(st.RelayProxy)
}

// GroupChanged is the phase of an event on the stream that says the group
// changed: somebody came, went, waits or was approved, or the relay came or
// went. It names no job.
const GroupChanged = "group"

// WatchGroup returns a channel that receives whenever the group changes, and
// the function that ends the watch. A burst of changes may arrive as one.
func (s *Server) WatchGroup() (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)
	s.watchMu.Lock()
	if s.watchers == nil {
		s.watchers = map[chan struct{}]struct{}{}
	}
	s.watchers[ch] = struct{}{}
	s.watchMu.Unlock()
	return ch, func() {
		s.watchMu.Lock()
		delete(s.watchers, ch)
		s.watchMu.Unlock()
	}
}

func (s *Server) groupChanged() {
	s.watchMu.Lock()
	defer s.watchMu.Unlock()
	for ch := range s.watchers {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

// self is what the other members see of this instance.
func (s *Server) self(st pairing.State) group.Self {
	self := group.Self{Name: s.instanceName(st), Deployment: s.Deployment, DirectURL: s.directURL(), WideURL: s.wideURL()}
	if s.serving(st) && st.RelayServeURL != "" {
		self.ServedRelay = strings.TrimRight(st.RelayServeURL, "/") + servedRelayPath
	}
	// The other apps of a fortress name a member by GlimStone's forms, where
	// the phone app is "android".
	if st.Fortress && self.Deployment == "phone" {
		self.Deployment = "android"
	}
	return self
}

// groupPorts are where the instances of the group take calls, for an address
// the group learned rather than one announced.
func (s *Server) groupPorts() []int {
	if len(s.Ports) > 0 {
		return s.Ports
	}
	return direct.Ports
}

// noteMemberSeen records when another instance first showed up in the group,
// for the Pairing tile, as soon as the group of generation gen sees one.
func (s *Server) noteMemberSeen(gen uint64) {
	st := s.Pairing.Get()
	if st.JoinedAt.IsZero() || !st.MemberSeenAt.IsZero() || s.generation() != gen {
		return
	}
	for _, m := range s.instances() {
		if m.Online() {
			now := time.Now()
			if err := s.Pairing.Update(func(stored *pairing.State) error { stored.MemberSeenAt = now; return nil }); err != nil {
				s.trouble("pairing: could not record the first member of the group: %v", err)
			}
			return
		}
	}
}

// identity is the key this instance signs its calls to the group with, minted
// the first time it is needed. It belongs to one group: entering another
// mints a new one. ok is false outside a group.
func (s *Server) identity() (member.Identity, bool) {
	s.memberMu.Lock()
	defer s.memberMu.Unlock()
	st := s.Pairing.Get()
	if st.Secret == nil {
		return member.Identity{}, false
	}
	if len(st.Member) == ed25519.SeedSize {
		id, err := member.FromSeed(member.KindInstance, st.Member)
		return id, err == nil
	}
	id, err := member.NewIdentity(member.KindInstance)
	if err == nil {
		err = s.Pairing.Update(func(st *pairing.State) error { st.Member = id.Seed(); return nil })
	}
	if err != nil {
		s.trouble("pairing: no member key, so the group refuses this instance's calls until one can be made: %v", err)
		return member.Identity{}, false
	}
	return id, true
}

// groupID is the id the group knows this instance by, "" outside a group.
func (s *Server) groupID() string {
	if id, ok := s.identity(); ok {
		return id.ID()
	}
	return ""
}

// instances is every other instance of the group this one knows.
func (s *Server) instances() []group.Member {
	if g := s.joined(); g != nil {
		return g.Members()
	}
	return nil
}

func (s *Server) relayConnected() bool {
	g := s.joined()
	return g != nil && g.RelayConnected()
}

// connectInfo is what GET /api/connect answers. It never carries the phrase,
// which only the reveal route hands out.
type connectInfo struct {
	// Active is whether this instance is in a group at all, and Connected
	// whether its relay socket is up right now.
	Active    bool `json:"active"`
	Connected bool `json:"connected"`
	// PasswordSet is whether showing the phrase again asks for the password.
	PasswordSet bool `json:"passwordSet"`
	// RelayMode is "project" or "own", RelayURL the relay dialled now,
	// "" when none, and ProjectRelayURL the project's in every mode.
	RelayMode       string `json:"relayMode"`
	RelayURL        string `json:"relayUrl"`
	ProjectRelayURL string `json:"projectRelayUrl"`
	// Name is what the other instances see this one as, and Deployment what
	// it tells them it is.
	Name       string `json:"name"`
	Deployment string `json:"deployment"`
	// Members is the other instances reachable now, and Away the approved
	// ones that are not.
	Members []groupMember `json:"members"`
	Away    []awayMember  `json:"away"`
	// JoinedAgo is how many seconds ago this instance made or entered its
	// phrase, and MemberSeen whether another instance has shown up since.
	// Together they tell a group waiting for its second instance from one
	// that never forms.
	JoinedAgo  int64 `json:"joinedAgo"`
	MemberSeen bool  `json:"memberSeen"`
	// Pending is every instance whose key waits for approval here, and
	// Awaiting whether another instance said lately that this one waits there.
	Pending  []pendingMember `json:"pending"`
	Awaiting bool            `json:"awaiting"`
	// Behind is every instance paired here before the fortress that had not
	// followed into it when the group from before closed.
	Behind []behindMember `json:"behind"`
	// Fingerprint is this instance's own key as the others list it while it
	// waits for approval there, "" outside a group.
	Fingerprint string `json:"fingerprint"`
}

type groupMember struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Deployment string `json:"deployment"`
	Address    string `json:"address,omitempty"`
	// Approved is whether this instance let the member in, and Reached
	// whether any call of it ever arrived here. One listed by the relay
	// whose calls never arrive cannot wait for approval yet.
	Approved bool `json:"approved"`
	Reached  bool `json:"reached"`
	// Route is how files to it travel now: "lan", "yggdrasil" or "relay".
	Route string `json:"route"`
}

// routeOf is the way files to m take: across this network, over a
// Yggdrasil link punched past the relay, or through the relay itself.
func routeOf(m group.Member) string {
	switch {
	case m.Direct:
		return "lan"
	case m.Linked:
		return "yggdrasil"
	}
	return "relay"
}

type awayMember struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Deployment string `json:"deployment"`
	Address    string `json:"address,omitempty"`
	// LastSeen is Unix seconds.
	LastSeen int64 `json:"lastSeen"`
}

// behindMember carries no address, since the owner finds the device by name.
type behindMember struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Deployment string `json:"deployment"`
}

type pendingMember struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Fingerprint string `json:"fingerprint"`
}

func (s *Server) readConnect(w http.ResponseWriter, r *http.Request) {
	s.noteAddress(r)
	writeJSON(w, http.StatusOK, s.connectInfo())
}

// noteAddress tells the group the address a signed-in browser reached this
// instance at, which is where the others on the network reach it too. From
// inside a container nothing else tells it. A phone and the desktop app take
// the group's calls on a port of their own, which no browser address names.
func (s *Server) noteAddress(r *http.Request) {
	if g := s.joined(); g != nil && s.canServe() {
		g.NoteAddress(r)
	}
}

func (s *Server) connectInfo() connectInfo {
	st := s.Pairing.Get()
	now := time.Now()
	info := connectInfo{
		Active:          st.Secret != nil,
		Connected:       s.relayConnected(),
		PasswordSet:     s.SignIn != nil && !s.SignIn.Anyone(),
		RelayMode:       st.Mode(),
		RelayURL:        relayTarget(st),
		ProjectRelayURL: relay.DefaultURL,
		Name:            s.instanceName(st),
		Deployment:      s.Deployment,
		Members:         []groupMember{},
		Away:            []awayMember{},
		Pending:         []pendingMember{},
		Behind:          []behindMember{},
	}
	behind := map[string]bool{}
	if f := s.fortressNow(); f != nil {
		for _, m := range f.Behind() {
			behind[m.ID] = true
			info.Behind = append(info.Behind, behindMember{ID: m.ID, Name: m.Name, Deployment: m.Deployment})
		}
	}
	for _, m := range s.instances() {
		info.Awaiting = info.Awaiting || m.Awaiting
		if m.State == group.StatePending {
			info.Pending = append(info.Pending, pendingMember{ID: m.ID, Name: m.Name, Fingerprint: member.Fingerprint(m.Key)})
		}
		switch {
		case behind[m.ID]:
		case m.Online():
			info.Members = append(info.Members, groupMember{ID: m.ID, Name: m.Name, Deployment: m.Deployment, Address: m.Address, Approved: m.State == group.StateApproved, Reached: m.State != group.StateUnknown, Route: routeOf(m)})
		case m.State == group.StateApproved:
			info.Away = append(info.Away, awayMember{ID: m.ID, Name: m.Name, Deployment: m.Deployment, Address: m.Address, LastSeen: m.LastSeen.Unix()})
		}
	}
	sort.Slice(info.Pending, func(i, j int) bool { return info.Pending[i].ID < info.Pending[j].ID })
	if !st.JoinedAt.IsZero() {
		info.JoinedAgo = max(int64(now.Sub(st.JoinedAt).Seconds()), 0)
	}
	info.MemberSeen = !st.MemberSeenAt.IsZero()
	if id, ok := s.identity(); ok {
		info.Fingerprint = member.Fingerprint(id.Public())
	}
	return info
}

// DeviceNameEnv carries the name the phone goes by in Android's settings. The
// hostname Go sees on Android is always "localhost".
const DeviceNameEnv = "ARROWLOOP_DEVICE_NAME"

// instanceName is what the other instances see this one as: the name given on
// the Pairing tile, else the machine's. A container's own hostname is its id,
// so on Unraid the server's name comes from HOST_HOSTNAME, which Unraid sets
// on every container.
func (s *Server) instanceName(st pairing.State) string {
	for _, name := range []string{st.Name, os.Getenv(DeviceNameEnv), os.Getenv("HOST_HOSTNAME")} {
		if name = strings.TrimSpace(name); name != "" {
			return name
		}
	}
	host, _ := os.Hostname()
	return host
}

// maxInstanceName keeps a name inside what the relay lets an announce carry.
const maxInstanceName = 64

func (s *Server) renameInstance(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Name string `json:"name"`
	}
	if !readBody(w, r, &req) {
		return
	}
	name := strings.TrimSpace(req.Name)
	if len([]rune(name)) > maxInstanceName {
		writeError(w, http.StatusBadRequest, fmt.Errorf("a name has at most %d characters", maxInstanceName))
		return
	}
	if err := s.Pairing.Update(func(st *pairing.State) error { st.Name = name; return nil }); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if g := s.joined(); g != nil {
		g.SetSelf(s.self(s.Pairing.Get()))
	}
	writeJSON(w, http.StatusOK, s.connectInfo())
}

func (s *Server) activateGroup(w http.ResponseWriter, r *http.Request) {
	// Replacing a secret would leave every instance joined to the old phrase
	// behind; leaving is a DELETE of its own.
	if s.Pairing.Get().Secret != nil {
		writeJSON(w, http.StatusConflict, map[string]string{
			"code":  "phraseExists",
			"error": "this instance already has a phrase; leave the group first to start a new one",
		})
		return
	}
	secret, words, err := phrase.New()
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	if err := s.enterGroup(secret); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"phrase": words, "code": s.pairingCode(words), "info": s.connectInfo()})
}

func (s *Server) joinGroup(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Phrase string `json:"phrase"`
	}
	if !readBody(w, r, &req) {
		return
	}
	// A code read from another instance's QR names its own relay on a second
	// line, and the words come first.
	words, own, _ := strings.Cut(strings.TrimSpace(req.Phrase), "\n")
	secret, err := phrase.Decode(words)
	if err != nil {
		// The reason and its details rather than a sentence, so the interface
		// can explain the mistyped word in the reader's language.
		var de *phrase.DecodeError
		if errors.As(err, &de) {
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"error": de.Error(),
				"code":  string(de.Reason),
				"values": map[string]string{
					"word": de.Word, "position": strconv.Itoa(de.Position), "count": strconv.Itoa(de.Count),
				},
			})
			return
		}
		writeError(w, http.StatusBadRequest, err)
		return
	}
	if own = strings.TrimSpace(own); own != "" {
		if err := checkRelayURL(own); err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
		if err := s.Pairing.Update(func(st *pairing.State) error {
			st.RelayMode, st.RelayURL = pairing.ModeOwn, own
			st.RelayFrom, st.RelayChosen = "", time.Time{}
			return nil
		}); err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
	}
	if err := s.enterGroup(secret); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, s.connectInfo())
}

// revealPhrase shows the phrase again. Any session is not enough once anyone
// can sign in: it may have been left open on a screen nobody watches, and the
// phrase reaches every instance of the group. So it wants a sign-in from
// moments ago, and the interface asks for the password once more.
func (s *Server) revealPhrase(w http.ResponseWriter, r *http.Request) {
	if !s.signedInMoments(w, r) {
		return
	}
	secret := s.Pairing.Get().Secret
	if secret == nil {
		writeError(w, http.StatusNotFound, errors.New("this instance is in no group"))
		return
	}
	words, err := phrase.Encode(secret)
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"phrase": words, "code": s.pairingCode(words)})
}

func (s *Server) leaveGroup(w http.ResponseWriter, _ *http.Request) {
	s.tellLeaving()
	if err := s.enterGroup(nil); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// tellLeaving tells the members in reach that this instance leaves, so they
// drop it rather than list it as away. Closing the group waits until that
// went out.
func (s *Server) tellLeaving() {
	if f := s.fortressNow(); f != nil {
		f.Leave()
	} else if g := s.joined(); g != nil {
		g.Leave()
	}
}

// pairingCode is the text of the QR code beside a phrase, naming this
// instance's own relay when it dials one (relay.PairingCode).
func (s *Server) pairingCode(words string) string {
	st := s.Pairing.Get()
	own := ""
	if st.Mode() == pairing.ModeOwn {
		own = st.RelayURL
	}
	return relay.PairingCode(words, own)
}

// enterGroup stores secret as this instance's group, or leaves the group with
// nil. Either way the group starts over with nobody seen in it and nobody
// approved, under a new member key, which the others pin as a new instance.
func (s *Server) enterGroup(secret []byte) error {
	s.groupMu.Lock()
	defer s.groupMu.Unlock()
	return s.enterGroupLocked(secret)
}

func (s *Server) enterGroupLocked(secret []byte) error {
	// Closed first, so the group cannot save its members over the fresh start.
	s.closeGroupLocked()
	joined := time.Time{}
	if secret != nil {
		joined = time.Now()
	}
	err := s.Pairing.Update(func(st *pairing.State) error {
		st.Secret, st.Member, st.Fortress = secret, nil, false
		st.JoinedAt, st.MemberSeenAt = joined, time.Time{}
		return nil
	})
	s.openGroupLocked()
	return err
}

// onlineInstances is the approved instances of the group that can be called
// now, but for except.
func (s *Server) onlineInstances(except string) []string {
	var out []string
	for _, m := range s.instances() {
		if m.ID != except && m.State == group.StateApproved && m.Online() {
			out = append(out, m.ID)
		}
	}
	return out
}

// removeMember takes another instance out of the group on every instance of
// it: its key is revoked, it hears it and leaves, and it comes back as a new
// instance waiting for approval when the phrase is entered there again.
func (s *Server) removeMember(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	g := s.joined()
	switch {
	case id == s.groupID():
		writeError(w, http.StatusBadRequest, errors.New("to leave the group, use DELETE /api/connect"))
		return
	case g == nil:
		writeError(w, http.StatusBadRequest, errors.New("this instance is in no group"))
		return
	}
	tell := s.onlineInstances("")
	if err := takeOut(s.fortressNow(), g, id); err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	go s.passOn(g, tell, http.MethodDelete, "/api/connect/members/"+url.PathEscape(id), nil)
	w.WriteHeader(http.StatusNoContent)
}

// memberDecision is what an approval carries on the routes instances without
// the kit pass decisions on: the key approved and the kind it signs as.
type memberDecision struct {
	Key  []byte `json:"key,omitempty"`
	Kind string `json:"kind,omitempty"`
}

func (s *Server) approveMember(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	g := s.joined()
	if g == nil {
		writeError(w, http.StatusNotFound, errors.New("this instance is in no group"))
		return
	}
	if !answerApproval(w, g.Approve(id)) {
		return
	}
	for _, m := range s.instances() {
		if m.ID == id {
			body, _ := json.Marshal(memberDecision{Key: m.Key, Kind: string(m.Kind)})
			go s.passOn(g, s.onlineInstances(id), http.MethodPost, "/api/connect/devices/"+url.PathEscape(id)+"/approve", body)
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) refuseMember(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	g := s.joined()
	if g == nil {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	tell := s.onlineInstances(id)
	if err := takeOut(s.fortressNow(), g, id); err != nil && !errors.Is(err, group.ErrNoSuchMember) {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	go s.passOn(g, tell, http.MethodPost, "/api/connect/devices/"+url.PathEscape(id)+"/refuse", []byte("{}"))
	w.WriteHeader(http.StatusNoContent)
}

// answerApproval answers a failed approval and reports whether there was
// none.
func answerApproval(w http.ResponseWriter, err error) bool {
	switch {
	case err == nil:
		return true
	case errors.Is(err, group.ErrNoSuchMember):
		writeError(w, http.StatusNotFound, err)
	case errors.Is(err, group.ErrRemoved):
		writeError(w, http.StatusGone, err)
	default:
		writeError(w, http.StatusInternalServerError, err)
	}
	return false
}

// passOn hands a decision the owner made here to the instances in to, on the
// route ArrowLoop used before the kit. The group passes it on over its own
// route as well, but an instance that has not taken the update yet hears it
// only here; one that has answers it without acting twice. A 404 is such an
// instance that does not know the member yet and takes it from the group.
func (s *Server) passOn(g *group.Group, to []string, method, path string, body []byte) {
	ctx, cancel := context.WithTimeout(context.Background(), 2*relayTimeout)
	defer cancel()
	for _, id := range to {
		status, _, err := g.Call(ctx, id, method, path, body)
		if err != nil || (status >= 300 && status != http.StatusNotFound) {
			s.trouble("pairing: could not pass %s %s on to %s: status %d, %v", method, path, id, status, err)
		}
	}
}

// relayView is what the relay routes answer.
type relayView struct {
	Mode            string `json:"mode"`
	RelayURL        string `json:"relayUrl"`
	RelayProxy      string `json:"relayProxy"`
	ProjectRelayURL string `json:"projectRelayUrl"`
	Connected       bool   `json:"connected"`
	// Serve is whether this instance runs the relay of its group, and
	// ServeClients how many connections it holds at the moment, this
	// instance's own included. An instance has one for the pairing and one
	// for the fortress. CanServe is false where nobody else reaches the
	// instance: on a phone and in the desktop app.
	Serve        bool   `json:"serve"`
	ServeURL     string `json:"serveUrl"`
	ServeClients int    `json:"serveClients"`
	CanServe     bool   `json:"canServe"`
	// Follows names the instance of the group whose served relay this one
	// is connected to and calls over first, "" while it calls over its own.
	Follows string `json:"follows,omitempty"`
	// From names the instance whose own relay this one took over.
	From string `json:"from,omitempty"`
	// Usage is how much the relay carried for the group today, left out
	// until the relay has said so. Daily is 0 when it names no limit.
	Usage *relayUsage `json:"usage,omitempty"`
}

type relayUsage struct {
	Used  int64 `json:"used"`
	Daily int64 `json:"daily"`
}

func (s *Server) relayView() relayView {
	st := s.Pairing.Get()
	v := relayView{
		Mode: st.Mode(), RelayURL: st.RelayURL, RelayProxy: st.RelayProxy, ProjectRelayURL: relay.DefaultURL, Connected: s.relayConnected(),
		Serve: st.RelayServe, ServeURL: st.RelayServeURL, CanServe: s.canServe(), From: s.relayFrom(st),
	}
	// Sockets admitted before the switch went off are dropped when the group
	// opens again, so the count only means something while it is on.
	if s.serving(st) {
		v.ServeClients = s.servedRelay().Len()
	}
	if g := s.joined(); g != nil {
		if use, ok := g.RelayUsage(); ok {
			v.Usage = &relayUsage{Used: use.Used, Daily: use.Daily}
		}
		if !v.Serve {
			v.Follows = followedBy(g)
		}
	}
	return v
}

// followedBy names the member serving the relay g follows, while g is
// connected there. A member without a name goes by the relay's host.
func followedBy(g *group.Group) string {
	addr, connected := g.Following()
	if addr == "" || !connected {
		return ""
	}
	for _, m := range g.Members() {
		if m.ServedRelay == addr && m.Name != "" {
			return m.Name
		}
	}
	if u, err := url.Parse(addr); err == nil && u.Host != "" {
		return u.Hostname()
	}
	return addr
}

func (s *Server) readRelay(w http.ResponseWriter, r *http.Request) {
	v := s.relayView()
	if proxy, err := url.Parse(v.RelayProxy); err == nil && fromGuest(r) {
		v.RelayProxy = proxy.Redacted()
	}
	writeJSON(w, http.StatusOK, v)
}

func (s *Server) writeRelay(w http.ResponseWriter, r *http.Request) {
	// Pointers, so a save from one control does not carry the other back.
	var req struct {
		Mode       *string `json:"mode"`
		RelayURL   *string `json:"relayUrl"`
		RelayProxy *string `json:"relayProxy"`
		Serve      *bool   `json:"serve"`
		ServeURL   *string `json:"serveUrl"`
	}
	if !readBody(w, r, &req) {
		return
	}
	if req.Mode != nil && !pairing.ValidMode(*req.Mode) {
		writeError(w, http.StatusBadRequest, errors.New("the relay mode is project or own"))
		return
	}
	if req.Serve != nil && *req.Serve && !s.canServe() {
		writeError(w, http.StatusBadRequest, errors.New("only an instance the others can reach serves a relay, and a phone or the desktop app is not one"))
		return
	}
	for _, raw := range []*string{req.RelayURL, req.ServeURL} {
		if raw != nil && strings.TrimSpace(*raw) != "" {
			if err := checkRelayURL(*raw); err != nil {
				writeError(w, http.StatusBadRequest, err)
				return
			}
		}
	}
	if req.RelayProxy != nil && strings.TrimSpace(*req.RelayProxy) != "" {
		if err := checkRelayProxy(*req.RelayProxy); err != nil {
			writeError(w, http.StatusBadRequest, err)
			return
		}
	}
	chosen := false
	if err := s.Pairing.Update(func(st *pairing.State) error {
		before := *st
		if req.Mode != nil {
			st.RelayMode = *req.Mode
		}
		if req.RelayURL != nil {
			st.RelayURL = strings.TrimSpace(*req.RelayURL)
		}
		if req.RelayProxy != nil {
			st.RelayProxy = strings.TrimSpace(*req.RelayProxy)
		}
		if req.Serve != nil {
			st.RelayServe = *req.Serve
		}
		if req.ServeURL != nil {
			st.RelayServeURL = strings.TrimSpace(*req.ServeURL)
		}
		if chosen = handChosen(before, *st); chosen {
			st.RelayFrom, st.RelayChosen = "", time.Now()
		}
		return nil
	}); err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return
	}
	// Told on the relay the others are on now, before this instance leaves it.
	if g := s.joined(); chosen && g != nil {
		s.toldMu.Lock()
		s.toldRelay = nil
		s.toldMu.Unlock()
		ctx, cancel := context.WithTimeout(r.Context(), 2*relayTimeout)
		st := s.Pairing.Get()
		if word, ok := relayToTell(st); ok && s.relayAnswers(ctx, st) {
			s.tellRelay(ctx, g, word)
		}
		cancel()
	}
	s.applyGroup()
	writeJSON(w, http.StatusOK, s.relayView())
}

// checkRelayURL refuses an address the relay client could not dial.
func checkRelayURL(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || u.Host == "" {
		return fmt.Errorf("%q is not a relay address", raw)
	}
	switch u.Scheme {
	case "http", "https", "ws", "wss":
		return nil
	}
	return fmt.Errorf("%q has to start with https:// or wss://", raw)
}

// checkRelayProxy refuses a proxy the kit could not dial through.
func checkRelayProxy(raw string) error {
	u, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || (u.Scheme != "socks5" && u.Scheme != "socks5h") {
		return fmt.Errorf("%q has to start with socks5:// or socks5h://", raw)
	}
	if u.Hostname() == "" || u.Port() == "" {
		return fmt.Errorf("%q needs a host and a port", raw)
	}
	return nil
}

// relayTarget is the relay this instance dials, "" for an own relay without
// an address, which dials nothing rather than falling back to the project's.
func relayTarget(st pairing.State) string {
	if st.Mode() == pairing.ModeOwn {
		return strings.TrimSpace(st.RelayURL)
	}
	return relay.DefaultURL
}

// servedRelayPath is where an instance that serves the relay of its group
// answers, on the address it already has. The relay client puts it behind an
// address that has no path, so members may enter the bare address.
const servedRelayPath = "/relay/connect"

// servedBridgePath is where the served relay joins two members for a stream
// or an upload, beside the socket, where the kit looks for it.
const servedBridgePath = "/relay/bridge"

// canServe reports whether the others can reach this instance at all. The
// phone's engine answers only the app that started it, and the desktop app's
// only its own window.
func (s *Server) canServe() bool {
	return s.Deployment != "phone" && s.Deployment != "desktop"
}

// serving reports whether this instance runs the relay of its group: the
// switch is on and there is a group whose key could get in.
func (s *Server) serving(st pairing.State) bool {
	return st.RelayServe && st.Secret != nil && s.canServe()
}

// servedRelay is the relay this instance serves. It lives as long as the
// process and reads the switch and the key on every connection, so saving
// an unrelated setting does not drop the members on it.
func (s *Server) servedRelay() *relay.Server {
	s.servedOnce.Do(func() {
		srv := relay.New()
		srv.Admit = func(key string) bool {
			st := s.Pairing.Get()
			if !s.serving(st) {
				return false
			}
			admitted := false
			for _, k := range servedKeys(st) {
				// Constant time, because the caller controls the guess.
				admitted = hmac.Equal([]byte(key), []byte(k)) || admitted
			}
			return admitted
		}
		srv.TrustedProxies = s.trustedProxies
		s.served = srv
	})
	return s.served
}

// servedKeys are the relay keys of every group the paired instances dial: the
// pairing and the fortress of its phrase, the pairing under the app's own
// phrase while its instances move in, and the fortress on its phrase before a
// change while the kit still answers there.
func servedKeys(st pairing.State) []string {
	keys := []string{pairing.Domain.GroupKey(st.Secret), kitfortress.Domain.GroupKey(st.Secret)}
	if st.MoveFrom != nil {
		keys = append(keys, pairing.Domain.GroupKey(st.MoveFrom))
	}
	if st.FortressPrevious != nil {
		keys = append(keys, kitfortress.Domain.GroupKey(st.FortressPrevious))
	}
	return keys
}

// serveRelay is the relay socket while this instance serves one. With the
// switch off it answers like a version without the feature.
func (s *Server) serveRelay(w http.ResponseWriter, r *http.Request) {
	if !s.serving(s.Pairing.Get()) {
		writeError(w, http.StatusNotFound, fmt.Errorf("no such address: %s", r.URL.Path))
		return
	}
	s.servedRelay().ServeHTTP(w, r)
}

// serveBridge is the served relay's bridge, there exactly while its socket is.
func (s *Server) serveBridge(w http.ResponseWriter, r *http.Request) {
	if !s.serving(s.Pairing.Get()) {
		writeError(w, http.StatusNotFound, fmt.Errorf("no such address: %s", r.URL.Path))
		return
	}
	s.servedRelay().ServeBridge(w, r)
}

// serveDirect takes the calls other instances on this network make here.
// Outside a group it answers like a version without the feature.
func (s *Server) serveDirect(w http.ResponseWriter, r *http.Request) {
	if f := s.fortressNow(); f != nil {
		s.liveMu.Lock()
		movers := s.movers
		s.liveMu.Unlock()
		f.DirectHandler(movers).ServeHTTP(w, r)
		return
	}
	g := s.joined()
	if g == nil {
		writeError(w, http.StatusNotFound, fmt.Errorf("no such address: %s", r.URL.Path))
		return
	}
	g.DirectHandler().ServeHTTP(w, r)
}

// groupRoute is one call another member of the group may make here.
type groupRoute struct {
	pattern string
	handle  func(s *Server, w http.ResponseWriter, r *http.Request)
	// steers says the route shows or changes the jobs here, so an instance
	// anybody reaches gets no answer while this one has a password.
	steers bool
}

// legacyHelloPath is where instances without the kit greet the others.
const legacyHelloPath = "/api/group/hello"

// groupRoutes is everything another member of the group may ask. Settings,
// the targets themselves, adding or removing a job, the trash and the phrase
// stay with the owner, and a route the main router gains stays out of reach
// until it is listed here. The one way past that is a window the owner opens
// on this instance from another one they approved, which shows the whole
// interface through remoteCallPath. The group answers its own routes before
// these.
//
// The shared folders do not steer: the owner opened each of them to the group,
// and the jobs of the others run on them. The window's routes look at who asks
// themselves.
func groupRoutes() []groupRoute {
	return []groupRoute{
		{pattern: "GET " + legacyHelloPath, handle: (*Server).groupHello},
		{pattern: "PUT " + takeRelayPath, handle: (*Server).groupTakeRelay},
		{pattern: "GET /api/jobs", handle: (*Server).listJobs, steers: true},
		{pattern: "GET /api/versions", handle: (*Server).versions},
		{pattern: "POST /api/jobs/{name}/run", handle: (*Server).groupRunJob, steers: true},
		{pattern: "POST /api/jobs/{name}/stop", handle: (*Server).groupStopJob, steers: true},
		{pattern: "GET /api/jobs/{name}/config", handle: (*Server).groupReadJob, steers: true},
		{pattern: "PUT /api/jobs/{name}/config", handle: (*Server).groupSaveJob, steers: true},
		{pattern: "GET /api/places", handle: (*Server).groupPlaces, steers: true},
		{pattern: "GET /api/browse", handle: (*Server).groupBrowse, steers: true},
		{pattern: "DELETE /api/connect/members/{id}", handle: (*Server).groupRemoveMember},
		{pattern: "POST /api/connect/devices/{id}/approve", handle: (*Server).groupApproveMember},
		{pattern: "POST /api/connect/devices/{id}/refuse", handle: (*Server).groupRefuseMember},
		{pattern: "POST " + changedPhraseKeyPath, handle: (*Server).offerChangeKey},
		{pattern: "POST " + changedPhrasePath, handle: (*Server).takeChangedPhrase},
		{pattern: "GET " + shares.CallPath + "shares", handle: (*Server).peerCall},
		{pattern: "GET " + shares.CallPath + "list", handle: (*Server).peerCall},
		{pattern: "GET " + shares.CallPath + "stat", handle: (*Server).peerCall},
		{pattern: "POST " + shares.CallPath + "mkdir", handle: (*Server).peerCall},
		{pattern: "POST " + shares.CallPath + "rmdir", handle: (*Server).peerCall},
		{pattern: "POST " + shares.CallPath + "delete", handle: (*Server).peerCall},
		{pattern: "POST " + shares.CallPath + "mtime", handle: (*Server).peerCall},
		{pattern: "POST " + shares.CallPath + "move", handle: (*Server).peerCall},
		{pattern: "GET " + remoteCallPath, handle: (*Server).groupRemoteCall},
		{pattern: "POST " + remoteCallPath, handle: (*Server).groupRemoteCall},
		{pattern: "GET " + remoteFeedPath, handle: (*Server).groupRemoteFeed},
		{pattern: "POST " + remoteFeedPath, handle: (*Server).groupRemoteFeed},
	}
}

// groupHandler serves groupRoutes and answers 404 to everything else.
func (s *Server) groupHandler() http.Handler {
	s.groupOnce.Do(func() {
		mux := http.NewServeMux()
		for _, route := range groupRoutes() {
			mux.HandleFunc(route.pattern, func(w http.ResponseWriter, r *http.Request) {
				if route.steers && s.unguardedMember(r) {
					refuseUnguarded(w)
					return
				}
				route.handle(s, w, r)
			})
		}
		mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
			writeError(w, http.StatusNotFound, fmt.Errorf("no such address for the group: %s %s", r.Method, r.URL.Path))
		})
		s.group = mux
	})
	return s.group
}

// guardedParam tells the other instance whether this one is guarded.
const guardedParam = "guarded"

// sayGuarded adds that to path, the path and query of a call to it.
func (s *Server) sayGuarded(path string) string {
	sep := "?"
	if strings.Contains(path, "?") {
		sep = "&"
	}
	return path + sep + guardedParam + "=" + strconv.FormatBool(s.guarded())
}

// unguardedMember reports whether a call comes from an instance anybody reaches
// without signing in while this one has a sign-in. One that does not say counts
// as such, as a window does, except for a phone or a desktop app: those are
// always guarded, and may take an update much later than the server.
func (s *Server) unguardedMember(r *http.Request) bool {
	if s.open() {
		return false
	}
	switch r.URL.Query().Get(guardedParam) {
	case "true":
		return false
	case "false":
		return true
	}
	c, _ := group.CallerOf(r.Context())
	for _, m := range s.instances() {
		if m.ID == c.ID {
			return m.Deployment != "phone" && m.Deployment != "android" && m.Deployment != "desktop"
		}
	}
	return true
}

func (s *Server) groupHello(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"name": s.instanceName(s.Pairing.Get())})
}

// groupRunJob starts a whole run, as Run now does. A selection or a choice in
// a conflict is made at the instance itself, where the files are.
func (s *Server) groupRunJob(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if _, ok := s.Runner.Config().Find(name); !ok {
		writeError(w, http.StatusNotFound, fmt.Errorf("no job called %q", name))
		return
	}
	s.logf("pairing: %s started the job %q here", s.callerName(r), name)
	go func() {
		_, _ = s.Runner.RunChosen(context.Background(), name, nil, nil, nil, nil)
	}()
	writeJSON(w, http.StatusAccepted, map[string]string{"job": name, "status": "started"})
}

// groupStopJob cancels a run, as Cancel the run does here.
func (s *Server) groupStopJob(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("name")
	if s.Runner.Cancel(name) {
		s.logf("pairing: %s stopped the run of the job %q here", s.callerName(r), name)
		writeJSON(w, http.StatusOK, map[string]any{"stopped": true})
		return
	}
	s.stopJob(w, r)
}

// fromApprovedInstance reports whether a call from the group came from an
// instance. The group serves only members approved here, and only an
// instance decides who else is in it.
func fromApprovedInstance(r *http.Request) bool {
	c, ok := group.CallerOf(r.Context())
	return ok && c.Kind == member.KindInstance
}

func refuseDecision(w http.ResponseWriter) {
	writeJSON(w, http.StatusForbidden, map[string]string{
		"code":  "decisionNotFromInstance",
		"error": "only an approved instance of the group passes an approval, a refusal or a removal on",
	})
}

// groupRemoveMember takes a removal an instance without the kit passed on.
func (s *Server) groupRemoveMember(w http.ResponseWriter, r *http.Request) {
	if !fromApprovedInstance(r) {
		refuseDecision(w)
		return
	}
	id := r.PathValue("id")
	if id == s.groupID() {
		// Answered before the relay socket closes under this call, and left
		// on a goroutine of its own, since leaving waits for this very call.
		w.WriteHeader(http.StatusNoContent)
		gen := s.generation()
		go func() {
			s.groupMu.Lock()
			defer s.groupMu.Unlock()
			if s.generation() != gen {
				return
			}
			if err := s.enterGroupLocked(nil); err != nil {
				s.trouble("pairing: did not leave the group after an instance of it took this one out: %v", err)
			}
		}()
		return
	}
	s.importDecision(w, group.Roster{Removed: map[string]time.Time{id: time.Now()}})
}

// importDecision takes a decision an instance without the kit passed on as
// the group takes one from its own route, without passing it on again.
func (s *Server) importDecision(w http.ResponseWriter, r group.Roster) {
	if g := s.joined(); g != nil {
		if err := g.Import(r); err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

// groupApproveMember takes an approval an instance without the kit passed on,
// with the key of the instance approved.
func (s *Server) groupApproveMember(w http.ResponseWriter, r *http.Request) {
	if !fromApprovedInstance(r) {
		refuseDecision(w)
		return
	}
	var passed memberDecision
	if !readBody(w, r, &passed) {
		return
	}
	id := r.PathValue("id")
	if member.Kind(passed.Kind) != member.KindInstance || member.ID(member.KindInstance, passed.Key) != id {
		writeError(w, http.StatusBadRequest, errors.New("an approval passed on carries the key and the kind of the instance approved"))
		return
	}
	for _, m := range s.instances() {
		if m.ID == id && m.Key != nil && !bytes.Equal(m.Key, passed.Key) {
			writeError(w, http.StatusConflict, errors.New("this instance pinned another key for that member"))
			return
		}
	}
	s.importDecision(w, group.Roster{Members: []group.Member{{ID: id, Kind: member.KindInstance, Key: passed.Key, State: group.StateApproved}}})
}

// groupRefuseMember takes a refusal an instance without the kit passed on.
func (s *Server) groupRefuseMember(w http.ResponseWriter, r *http.Request) {
	if !fromApprovedInstance(r) {
		refuseDecision(w)
		return
	}
	s.importDecision(w, group.Roster{Removed: map[string]time.Time{r.PathValue("id"): time.Now()}})
}

// instanceView is one other instance as the overview shows it.
type instanceView struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	Deployment string `json:"deployment"`
	// System is the system it runs on and Version its release, for one that
	// answers and says.
	System  string `json:"system,omitempty"`
	Version string `json:"version,omitempty"`
	Address string `json:"address,omitempty"`
	// State is "ok" with Jobs, "approve" while it waits for approval here,
	// "waiting" while this instance waits for approval there, "locked" when it
	// has a password and this one has none, "away" when neither the network nor
	// the relay reaches it, and "error" when it did not answer.
	State string    `json:"state"`
	Jobs  []jobView `json:"jobs,omitempty"`
	// LastSeen is Unix seconds, for an instance that is away.
	LastSeen int64  `json:"lastSeen,omitempty"`
	Error    string `json:"error,omitempty"`
}

// listInstances asks every other instance of the group for its jobs, its
// system and its release, side by side, so one that is slow does not hold up
// the others.
func (s *Server) listInstances(w http.ResponseWriter, r *http.Request) {
	s.noteAddress(r)
	g := s.joined()
	var online, away []instanceView
	var asks []int
	for _, m := range s.instances() {
		view := instanceView{ID: m.ID, Name: m.Name, Deployment: m.Deployment, Address: m.Address}
		switch {
		case m.Online() && m.State == group.StatePending:
			view.State = "approve"
		case m.Online():
			asks = append(asks, len(online))
		case m.State == group.StateApproved:
			view.State, view.LastSeen = "away", m.LastSeen.Unix()
			away = append(away, view)
			continue
		default:
			continue
		}
		online = append(online, view)
	}
	var wg sync.WaitGroup
	for _, i := range asks {
		wg.Go(func() {
			ctx, cancel := context.WithTimeout(r.Context(), relayTimeout)
			defer cancel()
			online[i].State, online[i].Jobs, online[i].Error = s.memberJobs(ctx, g, online[i].ID)
		})
		wg.Go(func() {
			ctx, cancel := context.WithTimeout(r.Context(), relayTimeout)
			defer cancel()
			online[i].System, online[i].Version = memberRelease(ctx, g, online[i].ID)
		})
	}
	wg.Wait()
	writeJSON(w, http.StatusOK, append(append([]instanceView{}, online...), away...))
}

// memberJobs is one member's job list, or why there is none.
func (s *Server) memberJobs(ctx context.Context, g *group.Group, id string) (string, []jobView, string) {
	status, body, err := g.Call(ctx, id, http.MethodGet, s.sayGuarded("/api/jobs"), nil)
	var untrusted *relay.UntrustedAnswer
	switch {
	case errors.As(err, &untrusted) && untrusted.Status == http.StatusForbidden && bytes.Contains(untrusted.Body, []byte(`"memberPending"`)):
		return "waiting", nil, ""
	case err != nil:
		return "error", nil, err.Error()
	case status == http.StatusForbidden && bytes.Contains(body, []byte(`"memberPending"`)):
		return "waiting", nil, ""
	case status == http.StatusForbidden && bytes.Contains(body, []byte(`"`+needsSignin+`"`)):
		return "locked", nil, ""
	case status != http.StatusOK:
		return "error", nil, fmt.Sprintf("it answered %d: %s", status, strings.TrimSpace(string(body)))
	}
	jobs, err := readJobs(body)
	if err != nil {
		return "error", nil, fmt.Sprintf("its job list does not read: %v", err)
	}
	return "ok", jobs, ""
}

// readJobs reads the job list of another instance and leaves out what is no
// job, which the page could not draw.
func readJobs(body []byte) ([]jobView, error) {
	var list []json.RawMessage
	if err := json.Unmarshal(body, &list); err != nil {
		return nil, err
	}
	jobs := []jobView{}
	for _, raw := range list {
		var j jobView
		if json.Unmarshal(raw, &j) != nil || j.Name == "" {
			continue
		}
		if j.Recent == nil {
			j.Recent = []history.Run{}
		}
		jobs = append(jobs, j)
	}
	return jobs, nil
}

// memberRelease is the system a member runs on and its release, each "" from
// one that does not say, such as a release before it could name its system.
func memberRelease(ctx context.Context, g *group.Group, id string) (system, version string) {
	status, body, err := g.Call(ctx, id, http.MethodGet, "/api/versions", nil)
	if err != nil || status != http.StatusOK {
		return "", ""
	}
	var v struct {
		System    string `json:"system"`
		ArrowLoop string `json:"arrowloop"`
	}
	if json.Unmarshal(body, &v) != nil {
		return "", ""
	}
	return v.System, v.ArrowLoop
}

// instanceJob starts or stops a job on another instance of the group.
func (s *Server) instanceJob(w http.ResponseWriter, r *http.Request) {
	action := r.PathValue("action")
	if action != "run" && action != "stop" {
		writeError(w, http.StatusNotFound, fmt.Errorf("a job on another instance can be run or stopped, not %q", action))
		return
	}
	s.toInstance(w, r, "/api/jobs/"+url.PathEscape(r.PathValue("name"))+"/"+action)
}
