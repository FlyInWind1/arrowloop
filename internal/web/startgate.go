package web

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"net/netip"
	"sync"
	"sync/atomic"
	"time"
)

// wrongSecretPause slows down whoever tries passwords. The gate checks one
// at a time, so it holds for all callers together, and one per address, so
// that no caller fills the queue on its own.
const wrongSecretPause = time.Second

// StartSecret is a password the engine cannot start without.
type StartSecret struct {
	// For is what it opens, for the interface to ask by: "key" for the
	// install's key and "targets" for rclone's configuration.
	For string
	// Open takes the secret, and returns Wrong for one that does not fit.
	Open  func(secret string) error
	Wrong error
}

// StartGate serves the interface while the engine waits for a secret, and the
// engine from Through on.
type StartGate struct {
	waiting http.Handler
	engine  atomic.Pointer[http.Handler]

	// turn is held while a password is tried.
	turn chan struct{}

	mu     sync.Mutex
	secret StartSecret
	given  chan struct{}
	open   bool
	// trying are the addresses with a password in the queue.
	trying map[string]bool
}

// NewStartGate returns a gate whose page is the built interface. On a network
// port it goes behind Guard, like the engine's own handler.
func NewStartGate(ui fs.FS, placeholder []byte) *StartGate {
	g := &StartGate{turn: make(chan struct{}, 1), trying: map[string]bool{}}
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+HealthPath, g.offer)
	mux.HandleFunc("POST /api/start-secret", g.take)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusLocked, map[string]string{"code": "startLocked", "error": "ArrowLoop waits for a password before it starts"})
	})
	mux.Handle("/", spa{fs: ui, placeholder: placeholder, assets: &assets{}})
	g.waiting = mux
	return g
}

// Ask lets the page ask for s. The channel is closed once somebody typed it.
func (g *StartGate) Ask(s StartSecret) <-chan struct{} {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.secret, g.given, g.open = s, make(chan struct{}), false
	return g.given
}

// Through hands every request to the engine from here on.
func (g *StartGate) Through(engine http.Handler) { g.engine.Store(&engine) }

func (g *StartGate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if engine := g.engine.Load(); engine != nil {
		(*engine).ServeHTTP(w, r)
		return
	}
	g.waiting.ServeHTTP(w, r)
}

// offer answers what the start page asks first, in the shape of the sign-in's
// answer, which the container's healthcheck asks for as well.
func (g *StartGate) offer(w http.ResponseWriter, _ *http.Request) {
	g.mu.Lock()
	waitsFor := g.secret.For
	g.mu.Unlock()
	writeJSON(w, http.StatusOK, map[string]any{
		"open": true, "owner": true, "signedIn": false, "passkeys": false, "services": []any{},
		"waitsFor": waitsFor,
	})
}

// take names what the secret is for, since a second window may still ask for
// the one before.
func (g *StartGate) take(w http.ResponseWriter, r *http.Request) {
	var body struct {
		For    string `json:"for"`
		Secret string `json:"secret"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("send the password as {\"for\": \"...\", \"secret\": \"...\"}: %w", err))
		return
	}
	from := networkOf(r)
	if !g.queue(from) {
		writeJSON(w, http.StatusTooManyRequests, map[string]string{"code": "throttled", "error": "a password from your address is being tried already, wait for its answer and try again"})
		return
	}
	defer g.unqueue(from)
	select {
	case g.turn <- struct{}{}:
		defer func() { <-g.turn }()
	case <-r.Context().Done():
		return
	}

	g.mu.Lock()
	secret, given := g.secret, g.given
	asked := !g.open && given != nil && body.For == secret.For
	g.mu.Unlock()
	if asked {
		err := secret.Open(body.Secret)
		if errors.Is(err, secret.Wrong) {
			time.Sleep(wrongSecretPause)
			writeJSON(w, http.StatusForbidden, map[string]string{"code": "startSecret", "error": err.Error()})
			return
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		g.mu.Lock()
		g.open = true
		g.mu.Unlock()
		close(given)
	}
	writeJSON(w, http.StatusOK, struct{}{})
}

func (g *StartGate) queue(from string) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.trying[from] {
		return false
	}
	g.trying[from] = true
	return true
}

func (g *StartGate) unqueue(from string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	delete(g.trying, from)
}

// networkOf is the address a request comes from, or for IPv6 its /64, of
// which one machine can use every address.
func networkOf(r *http.Request) string {
	at, err := netip.ParseAddrPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	addr := at.Addr().Unmap()
	if addr.Is4() {
		return addr.String()
	}
	return netip.PrefixFrom(addr.WithZone(""), 64).Masked().String()
}
