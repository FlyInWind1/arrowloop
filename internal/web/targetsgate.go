package web

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"sync"
	"sync/atomic"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/remotes"
)

// wrongPasswordPause slows down whoever tries passwords. The gate checks one
// at a time, so it holds for all callers together.
const wrongPasswordPause = time.Second

// TargetsGate serves the interface while the targets wait for their password,
// and the engine from Through on.
type TargetsGate struct {
	password remotes.Password
	waiting  http.Handler
	engine   atomic.Pointer[http.Handler]

	mu     sync.Mutex
	open   bool
	opened chan struct{}
}

// NewTargetsGate returns a gate whose page is the built interface. On a network
// port it goes behind Guard, like the engine's own handler.
func NewTargetsGate(password remotes.Password, ui fs.FS, placeholder []byte) *TargetsGate {
	g := &TargetsGate{password: password, opened: make(chan struct{})}
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+HealthPath, g.offer)
	mux.HandleFunc("POST /api/targets-password", g.unlock)
	mux.HandleFunc("/api/", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusLocked, map[string]string{"code": "targetsLocked", "error": "the targets wait for their password"})
	})
	mux.Handle("/", spa{fs: ui, placeholder: placeholder, assets: &assets{}})
	g.waiting = mux
	return g
}

// Opened is closed once somebody typed the right password.
func (g *TargetsGate) Opened() <-chan struct{} { return g.opened }

// Through hands every request to the engine from now on.
func (g *TargetsGate) Through(engine http.Handler) { g.engine.Store(&engine) }

func (g *TargetsGate) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if engine := g.engine.Load(); engine != nil {
		(*engine).ServeHTTP(w, r)
		return
	}
	g.waiting.ServeHTTP(w, r)
}

// offer answers what the start page asks first, in the shape of the sign-in's
// answer, which the container's healthcheck asks for as well.
func (g *TargetsGate) offer(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]any{
		"open": true, "owner": true, "signedIn": false, "passkeys": false, "services": []any{},
		"targetsLocked": true,
	})
}

func (g *TargetsGate) unlock(w http.ResponseWriter, r *http.Request) {
	var body struct {
		Password string `json:"password"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&body); err != nil {
		writeError(w, http.StatusBadRequest, fmt.Errorf("send the password as {\"password\": \"...\"}: %w", err))
		return
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if !g.open {
		err := g.password.Open(body.Password)
		if errors.Is(err, remotes.ErrWrongPassword) {
			time.Sleep(wrongPasswordPause)
			writeJSON(w, http.StatusForbidden, map[string]string{"code": "targetsPassword", "error": err.Error()})
			return
		}
		if err != nil {
			writeError(w, http.StatusInternalServerError, err)
			return
		}
		g.open = true
		close(g.opened)
	}
	writeJSON(w, http.StatusOK, struct{}{})
}
