package web

import (
	"bytes"
	"compress/gzip"
	"context"
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"mime"
	"net/http"
	"net/url"
	"path"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/signin"
)

// The member's side of a window: it runs each request of another instance's
// window through its own routes and answers what they wrote.

const (
	// remoteFarAway is where every request of a window comes from here, an
	// address nothing takes for its own machine or network.
	remoteFarAway = "192.0.2.1:0"
	// maxRemoteBody is what a route may write for a window once packed: no
	// more than one answer carries.
	maxRemoteBody = maxRemoteAnswer
	// packFrom is the size from which text is packed before it travels.
	packFrom = 1 << 10

	// feedWait is how long a step of an event stream waits for something to
	// come, well inside what the relay lets a call stay silent.
	feedWait = 10 * time.Second
	// feedIdle ends a stream nobody asked about for that long.
	feedIdle = 30 * time.Second
	// feedStart is how long the stream's route may take to start answering.
	feedStart = 10 * time.Second
	// maxFeedBacklog is how far a stream may run ahead of its window before
	// it ends and the browser connects anew, and maxFeedStep what one step
	// carries.
	maxFeedBacklog = 2 << 20
	maxFeedStep    = 1 << 20
	// maxFeedsPerCaller and maxFeeds bound the streams served here.
	maxFeedsPerCaller = 4
	maxFeeds          = 16
)

var remoteMethods = map[string]bool{
	http.MethodGet: true, http.MethodHead: true, http.MethodPost: true,
	http.MethodPut: true, http.MethodPatch: true, http.MethodDelete: true,
}

// closedFromInstance is the code a window another instance opened gets at a
// door it never passes.
const closedFromInstance = "closedFromInstance"

// openOffer is what a window hears of the sign-in: nobody needs to sign in
// here, so it asks for no password and offers no way out. The owner approved
// the instance that opened it, which holds the phrase.
var openOffer = map[string]any{
	"open": true, "signedIn": false, "owner": "", "minPassword": 0,
	"passkeys": false, "pinned": false, "services": []any{},
}

// remoteUI is this instance's interface as the windows of the other
// instances reach it: every route without the sign-in, apart from the doors
// closedToWindow names.
func (s *Server) remoteUI() http.Handler {
	s.remoteOnce.Do(func() {
		mux := s.routes()
		s.remoteMux = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			p := path.Clean("/" + r.URL.Path)
			switch {
			case p == signin.APIPrefix+"options":
				writeJSON(w, http.StatusOK, openOffer)
			case closedToWindow(r.Method, p):
				writeJSON(w, http.StatusForbidden, map[string]string{
					"code":  closedFromInstance,
					"error": "this is not done from another instance; open ArrowLoop on its own address for it",
				})
			default:
				mux.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), windowKey{}, true)))
			}
		})
	})
	return s.remoteMux
}

type windowKey struct{}

// inWindow reports whether a request comes from another instance's window.
func inWindow(ctx context.Context) bool { return ctx.Value(windowKey{}) != nil }

// unguardedCaller reports whether a window comes from an instance anybody
// reaches without signing in while this one has a sign-in, which the window
// would hand to everybody there.
func (s *Server) unguardedCaller(ask remoteAsk) bool {
	return !ask.Guarded && !s.open()
}

func refuseUnguarded(w http.ResponseWriter) {
	writeJSON(w, http.StatusForbidden, map[string]string{"code": "instanceNeedsSignin", "error": "this instance has a password, so it opens only on an instance with a sign-in of its own"})
}

// closedToWindow reports whether a request of another instance's window goes
// through a closed door. Beside the sign-in and the doors closed to a page the
// fortress opened, a window changes nothing about the group, the fortress or
// the relay but the names, nor about the key, acts on no third instance,
// replaces or restores none of the settings, updates or restarts nothing, and
// shows nothing that wants a sign-in from moments ago, also where there is no
// password: the window counts as a sign-in from long ago.
func closedToWindow(method, rawPath string) bool {
	p := path.Clean("/" + rawPath)
	under := func(prefix string) bool { return p == prefix || strings.HasPrefix(p, prefix+"/") }
	change := changes(method)
	switch {
	case signInPath(p) || closedToOpened(method, p):
		return true
	case p == "/api/connect" || p == "/api/fortress/device":
		return change && method != http.MethodPut
	case under("/api/connect") || under("/api/key") || under("/api/fortress") || under("/api/relay"):
		return change
	case strings.HasPrefix(p, "/api/instances/") || strings.HasPrefix(p, "/api/config/backups/"):
		return true
	}
	return slices.Contains(closedToWindows, p) || under("/api/import")
}

// closedToWindows are the paths closedToWindow closes whatever the method.
var closedToWindows = []string{
	"/api/config/raw",
	"/api/config/restore",
	"/api/window/update",
	"/api/window/restart",
}

// refuseRemote answers a window's call from anything but an instance.
func refuseRemote(w http.ResponseWriter) {
	writeJSON(w, http.StatusForbidden, map[string]string{"code": "notFromInstance", "error": "only an approved instance opens this interface"})
}

func badRemoteAsk(w http.ResponseWriter) {
	writeJSON(w, http.StatusBadRequest, map[string]string{"code": "badRemoteAsk", "error": "the request of the window does not read"})
}

// groupRemoteCall answers one request of another instance's window.
func (s *Server) groupRemoteCall(w http.ResponseWriter, r *http.Request) {
	if !fromApprovedInstance(r) {
		refuseRemote(w)
		return
	}
	raw, err := io.ReadAll(io.LimitReader(r.Body, group.MaxCallBytes+1))
	if err != nil {
		badRemoteAsk(w)
		return
	}
	var ask remoteAsk
	body, err := remoteUnframe(raw, &ask)
	// A call the group may send twice changes nothing.
	if err != nil || r.Method == http.MethodGet && changes(ask.Method) {
		badRemoteAsk(w)
		return
	}
	if s.unguardedCaller(ask) {
		refuseUnguarded(w)
		return
	}
	req, ok := remoteRequest(r.Context(), ask, body)
	if !ok {
		badRemoteAsk(w)
		return
	}
	if req.Method == http.MethodGet && strings.Contains(req.Header.Get("Accept"), "text/html") && !strings.HasPrefix(req.URL.Path, "/api/") {
		s.logf("pairing: %s opened this interface", s.callerName(r))
	}
	rec := &remoteRecorder{header: http.Header{}, gzip: strings.Contains(ask.Header.Get("Accept-Encoding"), "gzip")}
	s.remoteUI().ServeHTTP(rec, req)
	out := rec.done()
	framed, err := remoteFrame(remoteAnswer{Status: rec.code(), Header: onlyHeaders(rec.header, remoteHeadersOut)}, out)
	if rec.over || err != nil || len(framed) > maxRemoteAnswer {
		writeJSON(w, http.StatusRequestEntityTooLarge, map[string]string{"code": "answerTooLarge", "error": "the answer is larger than one call to another instance may carry"})
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	_, _ = w.Write(framed)
}

// remoteRequest is ask as a request to this instance's routes, coming from far
// away with none of the browser's cookies, or false when ask names anything
// but a path here.
func remoteRequest(ctx context.Context, ask remoteAsk, body []byte) (*http.Request, bool) {
	u, ok := remoteTarget(ask.Target)
	if !ok || !remoteMethods[ask.Method] || !remotePrefixOK(ask.Prefix) {
		return nil, false
	}
	req, err := http.NewRequestWithContext(ctx, ask.Method, ask.Target, bytes.NewReader(body))
	if err != nil {
		return nil, false
	}
	req.URL, req.RequestURI, req.RemoteAddr, req.Host = u, ask.Target, remoteFarAway, ""
	req.Header = onlyHeaders(ask.Header, remoteHeadersIn)
	req.Header.Set("X-Forwarded-Prefix", ask.Prefix)
	return req, true
}

// remoteTarget checks the path and query a window asks for: one leading slash,
// no scheme, host or backslash, nothing a route could read as another place.
func remoteTarget(t string) (*url.URL, bool) {
	if !strings.HasPrefix(t, "/") || strings.HasPrefix(t, "//") || strings.ContainsAny(t, "\\") {
		return nil, false
	}
	for i := 0; i < len(t); i++ {
		if t[i] < 0x20 || t[i] == 0x7f {
			return nil, false
		}
	}
	u, err := url.ParseRequestURI(t)
	if err != nil || u.Scheme != "" || u.Host != "" || u.User != nil {
		return nil, false
	}
	return u, true
}

// remotePrefixOK reports whether p is a clean path ending in a slash, which
// the page names as its base.
func remotePrefixOK(p string) bool {
	return p != "/" && prefixPattern.MatchString(p) && strings.HasSuffix(p, "/") && path.Clean(p)+"/" == p
}

func compressible(contentType string) bool {
	t, _, err := mime.ParseMediaType(contentType)
	if err != nil {
		return false
	}
	return strings.HasPrefix(t, "text/") || strings.HasSuffix(t, "json") || strings.HasSuffix(t, "javascript") ||
		strings.HasSuffix(t, "+xml") || t == "application/xml"
}

// remoteRecorder keeps what a route writes for a window, up to maxRemoteBody.
// Text the route left as it was is packed as it comes, when the browser takes
// gzip, so that less of it crosses the relay and the cap holds what travels.
type remoteRecorder struct {
	header http.Header
	status int
	gzip   bool
	body   bytes.Buffer
	pack   *gzip.Writer
	over   bool
}

var errRemoteTooLarge = errors.New("the answer is too large for a window")

func (r *remoteRecorder) Header() http.Header { return r.header }

func (r *remoteRecorder) WriteHeader(status int) {
	if r.status == 0 {
		r.status = status
	}
}

func (r *remoteRecorder) Write(b []byte) (int, error) {
	r.WriteHeader(http.StatusOK)
	if r.over {
		return 0, errRemoteTooLarge
	}
	if r.pack == nil && r.body.Len()+len(b) >= packFrom && r.packs() {
		raw := bytes.Clone(r.body.Bytes())
		r.body.Reset()
		r.pack = gzip.NewWriter(&r.body)
		r.header.Set("Content-Encoding", "gzip")
		r.header.Add("Vary", "Accept-Encoding")
		if _, err := r.pack.Write(raw); err != nil {
			return 0, err
		}
	}
	if r.pack == nil {
		if r.body.Len()+len(b) > maxRemoteBody {
			r.over = true
			return 0, errRemoteTooLarge
		}
		return r.body.Write(b)
	}
	if _, err := r.pack.Write(b); err != nil {
		return 0, err
	}
	if r.body.Len() > maxRemoteBody {
		r.over = true
		return 0, errRemoteTooLarge
	}
	return len(b), nil
}

// packs reports whether what the route writes is text to pack.
func (r *remoteRecorder) packs() bool {
	return r.gzip && r.status == http.StatusOK && r.header.Get("Content-Encoding") == "" && compressible(r.header.Get("Content-Type"))
}

// done ends the packing and returns the body as it travels.
func (r *remoteRecorder) done() []byte {
	if r.pack != nil && r.pack.Close() != nil || r.body.Len() > maxRemoteBody {
		r.over = true
	}
	return r.body.Bytes()
}

func (r *remoteRecorder) Flush() {}

func (r *remoteRecorder) code() int {
	if r.status == 0 {
		return http.StatusOK
	}
	return r.status
}

// groupRemoteFeed runs the event stream of another instance's window here
// and hands over what it sent, a step at a time.
func (s *Server) groupRemoteFeed(w http.ResponseWriter, r *http.Request) {
	if !fromApprovedInstance(r) {
		refuseRemote(w)
		return
	}
	caller, _ := group.CallerOf(r.Context())
	var ask feedAsk
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&ask); err != nil {
		badRemoteAsk(w)
		return
	}
	switch {
	case ask.Op == "open" && r.Method == http.MethodPost && ask.Ask != nil && ask.Ask.Method == http.MethodGet:
		s.openFeed(w, caller.ID, *ask.Ask)
	case ask.Op == "next":
		f := s.feeds.get(ask.ID, caller.ID)
		if f == nil {
			writeJSON(w, http.StatusOK, feedAnswer{ID: ask.ID, Done: true})
			return
		}
		s.nextOfFeed(w, r, f)
	case ask.Op == "close" && r.Method == http.MethodPost:
		if f := s.feeds.get(ask.ID, caller.ID); f != nil {
			f.end()
		}
		writeJSON(w, http.StatusOK, feedAnswer{ID: ask.ID, Done: true})
	default:
		badRemoteAsk(w)
	}
}

// nextOfFeed answers what came on f since the last step. A password set here
// since f opened ends it for a caller without a sign-in.
func (s *Server) nextOfFeed(w http.ResponseWriter, r *http.Request, f *remoteFeed) {
	if !f.guarded && !s.open() {
		f.end()
		refuseUnguarded(w)
		return
	}
	data, done := f.next(r.Context(), feedWait)
	writeJSON(w, http.StatusOK, feedAnswer{ID: f.id, Data: data, Done: done})
}

// openFeed starts the stream ask names and answers its head and what came
// first. A route that refuses, or answers at once, ends it there.
func (s *Server) openFeed(w http.ResponseWriter, caller string, ask remoteAsk) {
	if s.unguardedCaller(ask) {
		refuseUnguarded(w)
		return
	}
	ctx, cancel := context.WithCancel(context.Background())
	req, ok := remoteRequest(ctx, ask, nil)
	if !ok {
		cancel()
		badRemoteAsk(w)
		return
	}
	f, ok := s.feeds.add(caller, ask.Guarded, cancel)
	if !ok {
		cancel()
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"code": "tooManyStreams", "error": "this instance already sends as many event streams as it may"})
		return
	}
	go func() {
		defer f.end()
		s.remoteUI().ServeHTTP(&feedWriter{f: f}, req)
	}()
	select {
	case <-f.started:
	case <-time.After(feedStart):
		f.end()
	}
	status, header := f.head()
	data, done := f.take()
	if status != http.StatusOK {
		f.end()
		done = true
	}
	writeJSON(w, http.StatusOK, feedAnswer{ID: f.id, Status: status, Header: onlyHeaders(header, remoteHeadersOut), Data: data, Done: done})
}

// remoteFeeds are the event streams the windows of other instances follow
// here.
type remoteFeeds struct {
	mu  sync.Mutex
	all map[string]*remoteFeed
}

func (fs *remoteFeeds) add(caller string, guarded bool, cancel context.CancelFunc) (*remoteFeed, bool) {
	fs.mu.Lock()
	defer fs.mu.Unlock()
	mine := 0
	for _, f := range fs.all {
		if f.caller == caller {
			mine++
		}
	}
	if len(fs.all) >= maxFeeds || mine >= maxFeedsPerCaller {
		return nil, false
	}
	if fs.all == nil {
		fs.all = map[string]*remoteFeed{}
	}
	f := &remoteFeed{
		id: rand.Text(), caller: caller, guarded: guarded, cancel: cancel, header: http.Header{},
		started: make(chan struct{}), wake: make(chan struct{}, 1),
	}
	f.gone = func() { fs.drop(f.id) }
	f.idle = time.AfterFunc(feedIdle, f.end)
	fs.all[f.id] = f
	return f, true
}

// get is the stream id, as long as caller is the one following it.
func (fs *remoteFeeds) get(id, caller string) *remoteFeed {
	fs.mu.Lock()
	defer fs.mu.Unlock()
	f := fs.all[id]
	if f == nil || f.caller != caller {
		return nil
	}
	f.idle.Reset(feedIdle)
	return f
}

func (fs *remoteFeeds) drop(id string) {
	fs.mu.Lock()
	defer fs.mu.Unlock()
	delete(fs.all, id)
}

// remoteFeed is one event stream: what its route wrote and nobody took yet.
type remoteFeed struct {
	id, caller string
	// guarded is whether the caller's instance had a sign-in when the stream
	// opened.
	guarded bool
	cancel  context.CancelFunc
	gone    func()
	idle    *time.Timer

	mu      sync.Mutex
	header  http.Header
	status  int
	buf     bytes.Buffer
	done    bool
	started chan struct{}
	wake    chan struct{}
	once    sync.Once
}

func (f *remoteFeed) start(status int) {
	f.mu.Lock()
	if f.status == 0 {
		f.status = status
	}
	f.mu.Unlock()
	f.once.Do(func() { close(f.started) })
}

func (f *remoteFeed) head() (int, http.Header) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.status, f.header.Clone()
}

// end stops the route and lets whoever waits know.
func (f *remoteFeed) end() {
	f.mu.Lock()
	f.done = true
	f.mu.Unlock()
	f.cancel()
	f.idle.Stop()
	f.gone()
	f.once.Do(func() { close(f.started) })
	f.signal()
}

func (f *remoteFeed) signal() {
	select {
	case f.wake <- struct{}{}:
	default:
	}
}

// take hands over what came so far, up to maxFeedStep, and whether the
// stream ended with it.
func (f *remoteFeed) take() ([]byte, bool) {
	f.mu.Lock()
	defer f.mu.Unlock()
	data := bytes.Clone(f.buf.Next(maxFeedStep))
	return data, f.done && f.buf.Len() == 0
}

// next waits up to wait for something to come and hands it over.
func (f *remoteFeed) next(ctx context.Context, wait time.Duration) ([]byte, bool) {
	timer := time.NewTimer(wait)
	defer timer.Stop()
	for {
		f.mu.Lock()
		ready := f.buf.Len() > 0 || f.done
		f.mu.Unlock()
		if ready {
			return f.take()
		}
		select {
		case <-f.wake:
		case <-timer.C:
			return f.take()
		case <-ctx.Done():
			return f.take()
		}
	}
}

// feedWriter is the ResponseWriter a stream's route writes into.
type feedWriter struct {
	f *remoteFeed
}

func (w *feedWriter) Header() http.Header { return w.f.header }

func (w *feedWriter) WriteHeader(status int) { w.f.start(status) }

func (w *feedWriter) Write(b []byte) (int, error) {
	f := w.f
	f.start(http.StatusOK)
	f.mu.Lock()
	if f.done || f.buf.Len()+len(b) > maxFeedBacklog {
		f.mu.Unlock()
		// A window that fell this far behind starts over with a new stream.
		f.end()
		return 0, errors.New("the window fell too far behind its event stream")
	}
	f.buf.Write(b)
	f.mu.Unlock()
	return len(b), nil
}

func (w *feedWriter) Flush() { w.f.signal() }
