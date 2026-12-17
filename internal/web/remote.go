package web

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os"
	"path"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/relay"
)

// The whole interface of another instance of the group, opened in a window
// here. The browser asks this instance under /remote/<id>/, and every request
// goes on to that member as a call of the group, sealed and signed like the
// others, on whatever way the group reaches it: the network, Yggdrasil or the
// relay. The member answers from its own routes as if the browser stood in
// front of it, since the owner trusts the instances they approved with
// everything there. Nothing new listens anywhere: the member serves approved
// instances alone. The window's page runs sandboxed, in an origin of its own,
// and gets in by a key in its path that a signed-in visitor here asked for, so
// the member's page never acts with this interface's session.

const (
	remotePrefix = "/remote/"
	// remoteCallPath takes one request of a window at the member, and
	// remoteFeedPath its event stream, which does not fit into one call.
	remoteCallPath   = "/api/remote/call"
	remoteFeedPath   = "/api/remote/feed"
	remoteEventsPath = "/api/events"

	// remoteTimeout bounds one request of a window, which may be a slow one
	// such as a job's preview.
	remoteTimeout = time.Minute
	// maxRemoteAsk is the most a request of a window may carry, leaving room
	// in the call for its head.
	maxRemoteAsk = group.MaxCallBytes - 64<<10
	// maxRemoteAnswer is what a member may answer a call with, as the kit
	// takes it unless told otherwise, less room for the head.
	maxRemoteAnswer = 4<<20 - 64<<10
	// remotePerMember is how many requests of the windows go to one member
	// at once. The kit serves a member sixteen, and the overview and the
	// shared folders need some of them too.
	remotePerMember = 6
	// remotePumpsPerMember bounds the event streams to one member, each of
	// which holds a call while it waits.
	remotePumpsPerMember = 2

	// remoteSandbox is what a window's page may do. Without allow-same-origin
	// it reaches nothing of this interface: not its session, its other windows
	// or the page around it.
	remoteSandbox = "allow-scripts allow-forms allow-downloads allow-popups"
	// windowIdle and windowLife are how long a window's key lives unused and
	// at most, and maxWindows how many keys stand at once.
	windowIdle = 30 * time.Minute
	windowLife = 12 * time.Hour
	maxWindows = 64
)

// remoteHeadersIn are the request headers that reach the member. Cookies and
// credentials stay here: the member never sees this instance's session.
var remoteHeadersIn = []string{
	"Accept", "Accept-Encoding", "Accept-Language", "Cache-Control", "Content-Type",
	"If-Match", "If-None-Match", "If-Modified-Since", "If-Unmodified-Since",
	"Pragma", "Range", "X-Requested-With",
}

// remoteHeadersOut are the answer headers that reach the browser. A cookie the
// member sets stays with it.
var remoteHeadersOut = []string{
	"Content-Type", "Content-Encoding", "Content-Language", "Content-Disposition",
	"Content-Range", "Accept-Ranges", "Cache-Control", "Etag", "Last-Modified",
	"Expires", "Vary", "Location",
}

func onlyHeaders(h http.Header, names []string) http.Header {
	out := http.Header{}
	for _, name := range names {
		if v := h.Values(name); len(v) > 0 {
			out[name] = append([]string(nil), v...)
		}
	}
	return out
}

// remoteAsk is one request of a window as it travels to the member, with
// Prefix the path the browser sees the member's interface under and Guarded
// whether that interface needs a sign-in or an app's token.
type remoteAsk struct {
	Method  string      `json:"method"`
	Target  string      `json:"target"`
	Header  http.Header `json:"header,omitempty"`
	Prefix  string      `json:"prefix"`
	Guarded bool        `json:"guarded,omitempty"`
}

type remoteAnswer struct {
	Status int         `json:"status"`
	Header http.Header `json:"header,omitempty"`
}

// remoteFrame puts a head and a body into one call: the head's length in four
// bytes, the head as JSON and then the body as it is, which base64 would
// make a third larger.
func remoteFrame(head any, body []byte) ([]byte, error) {
	h, err := json.Marshal(head)
	if err != nil {
		return nil, err
	}
	out := binary.BigEndian.AppendUint32(make([]byte, 0, 4+len(h)+len(body)), uint32(len(h)))
	return append(append(out, h...), body...), nil
}

func remoteUnframe(raw []byte, head any) ([]byte, error) {
	if len(raw) < 4 {
		return nil, errors.New("a frame without its length")
	}
	n := binary.BigEndian.Uint32(raw)
	if uint64(n) > uint64(len(raw)-4) {
		return nil, errors.New("a frame shorter than it says")
	}
	if err := json.Unmarshal(raw[4:4+n], head); err != nil {
		return nil, err
	}
	return raw[4+n:], nil
}

func (s *Server) remoteRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /api/remote/{id}/window", s.openRemote)
}

// windowPath reports whether a request goes to a window on another instance,
// which checks the key in its path itself.
func windowPath(p string) bool {
	return strings.HasPrefix(path.Clean("/"+p), remotePrefix)
}

// serveRemote passes one request of a window on to the member it shows, once
// the key in its path opens a window on that member.
func (s *Server) serveRemote(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	// Only this interface frames a window, and the page inside runs in an
	// origin of its own, also when it is opened on its own.
	h.Set("Content-Security-Policy", "sandbox "+remoteSandbox+"; frame-ancestors 'self'")
	h.Set("X-Frame-Options", "SAMEORIGIN")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("X-Content-Type-Options", "nosniff")
	if r.Header.Get("Origin") == "null" {
		h.Set("Access-Control-Allow-Origin", "null")
	}
	h.Add("Vary", "Origin")
	id, rest, _ := strings.Cut(strings.TrimPrefix(r.URL.EscapedPath(), remotePrefix), "/")
	key, rest, inside := strings.Cut(rest, "/")
	if !inside || !s.remote.open(key, id, time.Now()) {
		writeJSON(w, http.StatusGone, map[string]string{"code": "windowClosed", "error": "this window is closed, open the instance again"})
		return
	}
	if r.Method == http.MethodOptions {
		remotePreflight(w, r)
		return
	}
	g, ok := s.remoteGroup(w, id)
	if !ok {
		return
	}
	target := "/" + rest
	if r.URL.RawQuery != "" {
		target += "?" + r.URL.RawQuery
	}
	ask := remoteAsk{
		Method:  r.Method,
		Target:  target,
		Header:  onlyHeaders(r.Header, remoteHeadersIn),
		Prefix:  remoteBase(r, id, key),
		Guarded: s.guarded(),
	}
	if r.Method == http.MethodGet && path.Clean("/"+rest) == remoteEventsPath {
		s.pumpRemote(w, r, g, id, key, ask)
		return
	}
	body, err := io.ReadAll(io.LimitReader(r.Body, maxRemoteAsk+1))
	if err != nil {
		writeError(w, http.StatusBadRequest, err)
		return
	}
	a, content, ok := s.askRemote(r.Context(), w, g, id, ask, body)
	if !ok {
		return
	}
	writeRemoteHead(w, a, ask.Prefix)
	if r.Method != http.MethodHead {
		_, _ = w.Write(content)
	}
}

// remoteBase is the path the browser sees member id's interface under in
// the window key opens.
func remoteBase(r *http.Request, id, key string) string {
	return basePrefix(r) + strings.TrimPrefix(remotePrefix, "/") + id + "/" + key + "/"
}

// remotePreflight answers the browser's question before a window's page sends
// a change: the methods and headers that reach the member, nothing else.
func remotePreflight(w http.ResponseWriter, r *http.Request) {
	var allowed []string
	for _, name := range strings.Split(r.Header.Get("Access-Control-Request-Headers"), ",") {
		name = http.CanonicalHeaderKey(strings.TrimSpace(name))
		if slices.Contains(remoteHeadersIn, name) {
			allowed = append(allowed, name)
		}
	}
	h := w.Header()
	h.Set("Access-Control-Allow-Methods", "GET, HEAD, POST, PUT, PATCH, DELETE")
	if len(allowed) > 0 {
		h.Set("Access-Control-Allow-Headers", strings.Join(allowed, ", "))
	}
	h.Set("Access-Control-Max-Age", "600")
	h.Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusNoContent)
}

// askRemote sends one request of a window to member id and returns its
// answer, or writes why there is none and reports false.
func (s *Server) askRemote(ctx context.Context, w http.ResponseWriter, g *group.Group, id string, ask remoteAsk, body []byte) (remoteAnswer, []byte, bool) {
	framed, err := remoteFrame(ask, body)
	if err != nil || len(body) > maxRemoteAsk || len(framed) > group.MaxCallBytes {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"code": "requestTooLarge", "error": "this is more than one request to another instance may carry"})
		return remoteAnswer{}, nil, false
	}
	release, ok := s.remote.slot(ctx, id)
	if !ok {
		return remoteAnswer{}, nil, false
	}
	defer release()
	ctx, cancel := context.WithTimeout(ctx, remoteTimeout)
	defer cancel()
	// The group sends a GET once more on another way when the first one
	// failed, which a change must never do.
	method := http.MethodGet
	if changes(ask.Method) {
		method = http.MethodPost
	}
	status, out, err := g.Call(ctx, id, method, remoteCallPath, framed)
	if err != nil {
		writeRemoteFailure(w, err)
		return remoteAnswer{}, nil, false
	}
	if status != http.StatusOK {
		writeMemberRefusal(w, status, out)
		return remoteAnswer{}, nil, false
	}
	var a remoteAnswer
	content, err := remoteUnframe(out, &a)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"code": "instanceGarbled", "error": "the other instance answered with something that does not read"})
		return remoteAnswer{}, nil, false
	}
	return a, content, true
}

// writeRemoteHead writes the member's status and headers. An address it sends
// the browser to stays inside its window.
func writeRemoteHead(w http.ResponseWriter, a remoteAnswer, prefix string) {
	h := w.Header()
	for name, values := range onlyHeaders(a.Header, remoteHeadersOut) {
		h[name] = values
	}
	if loc := h.Get("Location"); loc != "" {
		u, err := url.Parse(loc)
		switch {
		case err != nil || u.Scheme != "" || u.Host != "" || strings.HasPrefix(loc, "//"):
			h.Del("Location")
		case strings.HasPrefix(loc, "/") && !strings.HasPrefix(loc, prefix):
			h.Set("Location", prefix+strings.TrimPrefix(loc, "/"))
		}
	}
	w.WriteHeader(a.Status)
}

// remoteGroup is the group a window on member id goes through, once id is an
// instance approved here. It answers the refusal itself.
func (s *Server) remoteGroup(w http.ResponseWriter, id string) (*group.Group, bool) {
	g := s.joined()
	if g == nil {
		writeJSON(w, http.StatusNotFound, map[string]string{"code": "noGroup", "error": "this instance is in no group"})
		return nil, false
	}
	for _, m := range g.Members() {
		if m.ID != id {
			continue
		}
		if m.State != group.StateApproved {
			writeJSON(w, http.StatusForbidden, map[string]string{"code": "instanceNotApproved", "error": "only an instance approved here opens in a window"})
			return nil, false
		}
		return g, true
	}
	writeJSON(w, http.StatusNotFound, map[string]string{"code": "noSuchInstance", "error": "no instance of the group goes by " + id})
	return nil, false
}

// writeRemoteFailure answers a call to the member that got no answer, or one
// from where this instance still waits for approval.
func writeRemoteFailure(w http.ResponseWriter, err error) {
	var untrusted *relay.UntrustedAnswer
	switch {
	case errors.As(err, &untrusted) && untrusted.Status == http.StatusForbidden && bytes.Contains(untrusted.Body, []byte(`"memberPending"`)):
		writeJSON(w, http.StatusForbidden, map[string]string{"code": "instanceWaiting", "error": "the other instance has not approved this one yet"})
	case errors.Is(err, group.ErrUnreachable):
		writeJSON(w, http.StatusBadGateway, map[string]string{"code": "instanceAway", "error": err.Error()})
	default:
		writeJSON(w, http.StatusBadGateway, map[string]string{"code": "instanceSilent", "error": err.Error()})
	}
}

// writeMemberRefusal passes on a refusal of the window's own routes. A member
// without them answers like any address its group does not know, with no
// code: it runs a release from before the window.
func writeMemberRefusal(w http.ResponseWriter, status int, body []byte) {
	if status == http.StatusNotFound && !bytes.Contains(body, []byte(`"code"`)) {
		writeJSON(w, http.StatusNotImplemented, map[string]string{"code": "instanceTooOld", "error": "the other instance runs a release that opens in no window"})
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// feedAsk is one step of a window's event stream at the member: open starts
// it with Ask, next waits for what came since, close ends it.
type feedAsk struct {
	Op  string     `json:"op"`
	ID  string     `json:"id,omitempty"`
	Ask *remoteAsk `json:"ask,omitempty"`
}

type feedAnswer struct {
	ID     string      `json:"id,omitempty"`
	Status int         `json:"status,omitempty"`
	Header http.Header `json:"header,omitempty"`
	Data   []byte      `json:"data,omitempty"`
	Done   bool        `json:"done,omitempty"`
}

// errFeedRefused is a step of an event stream the member's routes answered
// with a refusal, kept whole so the window gets to read it.
type errFeedRefused struct {
	status int
	body   []byte
}

func (e *errFeedRefused) Error() string { return "the other instance refused the event stream" }

func feedCall(ctx context.Context, g *group.Group, id, method string, ask feedAsk) (feedAnswer, error) {
	raw, err := json.Marshal(ask)
	if err != nil {
		return feedAnswer{}, err
	}
	ctx, cancel := context.WithTimeout(ctx, feedWait+remoteTimeout)
	defer cancel()
	status, out, err := g.Call(ctx, id, method, remoteFeedPath, raw)
	if err != nil {
		return feedAnswer{}, err
	}
	if status != http.StatusOK {
		return feedAnswer{}, &errFeedRefused{status: status, body: out}
	}
	var a feedAnswer
	if err := json.Unmarshal(out, &a); err != nil {
		return feedAnswer{}, err
	}
	return a, nil
}

// pumpRemote keeps a window's event stream open as the member's goes on: it
// asks the member for what came since, again and again, each ask waiting a
// few seconds for something to come. A stream that breaks off ends here as
// well, and the browser connects anew.
func (s *Server) pumpRemote(w http.ResponseWriter, r *http.Request, g *group.Group, id, key string, ask remoteAsk) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		writeError(w, http.StatusInternalServerError, errors.New("this server cannot stream"))
		return
	}
	if !s.remote.startPump(id) {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"code": "tooManyStreams", "error": "this window already follows as many streams of that instance as it may"})
		return
	}
	defer s.remote.endPump(id)
	ctx := r.Context()
	opened, err := feedCall(ctx, g, id, http.MethodPost, feedAsk{Op: "open", Ask: &ask})
	var refused *errFeedRefused
	switch {
	case errors.As(err, &refused):
		writeMemberRefusal(w, refused.status, refused.body)
		return
	case err != nil:
		writeRemoteFailure(w, err)
		return
	}
	if opened.ID != "" {
		defer func() {
			// The browser is gone, so the member ends the stream at once
			// rather than once nobody asked for a while.
			ctx, cancel := context.WithTimeout(context.Background(), relayTimeout)
			defer cancel()
			_, _ = feedCall(ctx, g, id, http.MethodPost, feedAsk{Op: "close", ID: opened.ID})
		}()
	}
	writeRemoteHead(w, remoteAnswer{Status: opened.Status, Header: opened.Header}, ask.Prefix)
	_, _ = w.Write(opened.Data)
	flusher.Flush()
	// A window closed by a sign-out here stops following as well.
	for next := opened; !next.Done && s.remote.open(key, id, time.Now()); {
		if next, err = feedCall(ctx, g, id, http.MethodGet, feedAsk{Op: "next", ID: opened.ID}); err != nil {
			return
		}
		if len(next.Data) > 0 {
			if _, err := w.Write(next.Data); err != nil {
				return
			}
			flusher.Flush()
		}
	}
}

// openRemote opens a window on member id for the visitor who asks and
// answers the path it shows the member's interface under. The member is asked
// for its page first, so an instance that cannot be opened says why here
// rather than in the window.
func (s *Server) openRemote(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	lasts, ok := s.windowLasts(r)
	if !ok {
		writeJSON(w, http.StatusForbidden, map[string]string{"code": "noSession", "error": "only a signed-in browser or the app opens a window on another instance"})
		return
	}
	g, ok := s.remoteGroup(w, id)
	if !ok {
		return
	}
	key := s.remote.window(id, lasts, time.Now())
	probe := remoteAsk{Method: http.MethodHead, Target: "/", Header: http.Header{"Accept": {"text/html"}}, Prefix: remoteBase(r, id, key), Guarded: s.guarded()}
	a, _, ok := s.askRemote(r.Context(), w, g, id, probe, nil)
	if ok && a.Status != http.StatusOK {
		writeJSON(w, http.StatusBadGateway, map[string]string{"code": "instanceSilent", "error": "the other instance did not show its interface"})
		ok = false
	}
	if !ok {
		s.remote.close(key)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"path": strings.TrimPrefix(remotePrefix, "/") + id + "/" + key + "/"})
}

// guarded reports whether only somebody who signed in reaches this
// interface. The desktop window and the phone's engine answer their own app
// alone.
func (s *Server) guarded() bool {
	return s.SignIn == nil || !s.SignIn.Anyone() || os.Getenv(AppTokenEnv) != ""
}

// windowLasts is what keeps a window r opens open: the sign-in session r
// carries, or, where nobody needs to sign in, that this stays so. An API
// token opens no window.
func (s *Server) windowLasts(r *http.Request) (func() bool, bool) {
	if s.open() {
		return s.open, true
	}
	v, ok := s.visitor(r)
	if !ok || v.Session() == "" {
		return nil, false
	}
	session := v.Session()
	return func() bool { return s.SignIn.Alive(context.Background(), session) }, true
}

// remoteOpener is what the windows on other instances need here: a bound on
// the requests to each member, the event streams under way, and the keys the
// windows go by.
type remoteOpener struct {
	mu      sync.Mutex
	busy    map[string]chan struct{}
	pumps   map[string]int
	windows map[string]*remoteWindow
}

// remoteWindow is what a window's key opens: the member it shows, what keeps
// it open, and when it was made and last used.
type remoteWindow struct {
	member     string
	lasts      func() bool
	made, used time.Time
}

func (w *remoteWindow) stale(now time.Time) bool {
	return now.Sub(w.used) > windowIdle || now.Sub(w.made) > windowLife
}

// slot waits until one more request may go to member id, and returns what
// frees it again. It fails once ctx ends first.
func (o *remoteOpener) slot(ctx context.Context, id string) (func(), bool) {
	o.mu.Lock()
	if o.busy == nil {
		o.busy = map[string]chan struct{}{}
	}
	ch := o.busy[id]
	if ch == nil {
		ch = make(chan struct{}, remotePerMember)
		o.busy[id] = ch
	}
	o.mu.Unlock()
	select {
	case ch <- struct{}{}:
		return func() { <-ch }, true
	case <-ctx.Done():
		return nil, false
	}
}

func (o *remoteOpener) startPump(id string) bool {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.pumps == nil {
		o.pumps = map[string]int{}
	}
	if o.pumps[id] >= remotePumpsPerMember {
		return false
	}
	o.pumps[id]++
	return true
}

func (o *remoteOpener) endPump(id string) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.pumps[id]--; o.pumps[id] <= 0 {
		delete(o.pumps, id)
	}
}

// window makes the key of a new window on member id, which stays open while
// lasts reports true and the window is in use. The least used one goes once
// there are as many as may be.
func (o *remoteOpener) window(id string, lasts func() bool, now time.Time) string {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.windows == nil {
		o.windows = map[string]*remoteWindow{}
	}
	for key, w := range o.windows {
		if w.stale(now) {
			delete(o.windows, key)
		}
	}
	for len(o.windows) >= maxWindows {
		least := ""
		for key, w := range o.windows {
			if least == "" || w.used.Before(o.windows[least].used) {
				least = key
			}
		}
		delete(o.windows, least)
	}
	key := rand.Text()
	o.windows[key] = &remoteWindow{member: id, lasts: lasts, made: now, used: now}
	return key
}

// open reports whether key opens a window on member id, and counts it as
// used.
func (o *remoteOpener) open(key, id string, now time.Time) bool {
	o.mu.Lock()
	w := o.windows[key]
	if w != nil && w.stale(now) {
		delete(o.windows, key)
		w = nil
	}
	if w == nil || w.member != id {
		o.mu.Unlock()
		return false
	}
	w.used = now
	o.mu.Unlock()
	// Asked outside the lock, since the sign-in may read its store for it.
	if !w.lasts() {
		o.close(key)
		return false
	}
	return true
}

func (o *remoteOpener) close(key string) {
	o.mu.Lock()
	defer o.mu.Unlock()
	delete(o.windows, key)
}
