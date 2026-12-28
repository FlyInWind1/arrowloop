package web

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"path"
	"slices"
	"strings"
	"time"

	kitfortress "github.com/junkerderprovinz/parleyport/kit/fortress"
	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/signin"
	"github.com/junkerderprovinz/parleyport/kit/status"

	"github.com/junkerderprovinz/arrowloop/internal/history"
)

// closedThroughFortress is the code a request of an opened page gets at a
// door it never passes.
const closedThroughFortress = "closed-through-fortress"

// openedPath reports whether a request goes to the pages the fortress opens
// here, which check their ticket themselves.
func openedPath(p string) bool {
	return strings.HasPrefix(p, kitfortress.OpenPath)
}

// closedPrefixes are the doors closed to a page another app opened through
// the fortress, and to a window another instance opened, each with what lies
// under it: whoever holds the phrase may try, so nothing there resets or
// replaces the way in, mints a key or a token, hands out the install's key,
// feeds a dashboard, or opens a page or a window in turn.
var closedPrefixes = []string{
	signin.APIPrefix + "reset",
	signin.APIPrefix + "reset-code",
	signin.APIPrefix + "me",
	signin.APIPrefix + "accounts",
	signin.APIPrefix + "methods",
	signin.APIPrefix + "settings",
	signin.APIPrefix + "log",
	strings.TrimSuffix(signin.BrowserPrefix, "/"),
	status.StatusPath,
	status.LogPath,
	"/api/fortress/open",
	"/api/fortress/members",
	"/api/key",
	// The bug report shows the whole instance, which is the owner's to hand out.
	"/api/diagnostics",
	strings.TrimSuffix(kitfortress.OpenPath, "/"),
	strings.TrimSuffix(remotePrefix, "/"),
	"/api/remote",
}

// closedToOpened reports whether a request of an opened page goes through a
// closed door. Beside closedPrefixes it changes nothing about the group, the
// fortress or the relay but the names, allows no host name, and neither reads
// nor replaces the settings file. The path is cleaned as in needsSession. Who
// signed in there still reads who they are and signs out.
func closedToOpened(method, rawPath string) bool {
	p := path.Clean("/" + rawPath)
	if p == signin.APIPrefix+"me" && method == http.MethodGet {
		return false
	}
	switch {
	case slices.ContainsFunc(closedPrefixes, func(c string) bool { return under(p, c) }):
		return true
	case p == "/api/connect" || p == "/api/fortress/device":
		return changes(method) && method != http.MethodPut
	case under(p, "/api/connect") || under(p, "/api/fortress") || under(p, "/api/relay") || under(p, "/api/hosts"):
		return changes(method)
	}
	return p == "/api/config/raw" || p == "/api/config/restore" || p == "/api/config/waiting" || strings.HasPrefix(p, "/api/config/backups/")
}

// fortressUI is this instance's interface as the members of the fortress
// open it, nil where nobody else reaches it.
func (s *Server) fortressUI() *kitfortress.UI {
	if !s.canServe() {
		return nil
	}
	s.browserOnce.Do(func() { s.browser = s.Guard(s.Handler()) })
	return &kitfortress.UI{
		Handler: s.browser,
		Opened:  s.noteOpened,
	}
}

// appName is the name the app of a caller goes by, or its id.
func (s *Server) appName(from kitfortress.Caller) string {
	if f := s.fortressNow(); f != nil {
		for _, m := range f.Members() {
			if m.ID == from.ID && m.App.Name != "" {
				return m.App.Name
			}
		}
	}
	return from.App
}

// noteOpened writes down that another app opened the interface, for this
// instance's log and the fortress's.
func (s *Server) noteOpened(from kitfortress.Caller) {
	app := s.appName(from)
	short := from.ID[max(0, len(from.ID)-8):]
	s.logf("fortress: %s on %s (%s) opened this interface", app, from.Device, short)
	if s.History == nil {
		return
	}
	o := history.Opening{At: time.Now(), App: app, Device: from.Device, Member: from.ID}
	if err := s.History.RecordOpening(context.Background(), o); err != nil {
		s.trouble("fortress: could not note that %s opened this interface: %v", app, err)
	}
}

// serveOpened answers at the fortress's path: the bar and the pages of
// another member a user opened from here.
func (s *Server) serveOpened(w http.ResponseWriter, r *http.Request) {
	f := s.fortressNow()
	if f == nil {
		http.NotFound(w, r)
		return
	}
	f.OpenHandler(s.openerSession, nil).ServeHTTP(w, r)
}

// visitorCookieName holds a random name a browser gets on an install without
// a password, so that a tab opened there belongs to that browser alone, as
// it belongs to a sign-in where there is a password.
const visitorCookieName = "arrowloop_visitor"

// visitorLife is how long a visitor cookie names its browser, as long as a
// tab opened through the fortress lives at most.
const visitorLife = 12 * time.Hour

// openerSession names the browser session a request comes from, without the
// secret it carries, or reports that it carries none. Where anyone can sign
// in that is the sign-in's session, otherwise the visitor cookie. The phone
// app and the API tokens are no browser and open nothing.
func (s *Server) openerSession(r *http.Request) (string, bool) {
	if r.Header.Get(tokenHeader) != "" {
		return "", false
	}
	if s.open() {
		c, err := r.Cookie(visitorCookieName)
		if err != nil || c.Value == "" {
			return "", false
		}
		return sessionName(c.Value), true
	}
	v, ok := s.visitor(r)
	if !ok || v.Session() == "" {
		return "", false
	}
	return sessionName(v.Session()), true
}

// open reports whether nobody can sign in here, so every visitor is admin.
func (s *Server) open() bool {
	return s.SignIn == nil || s.SignIn.Anyone()
}

// visitor is who the sign-in found behind r.
func (s *Server) visitor(r *http.Request) (signin.Visitor, bool) {
	if s.SignIn == nil {
		return signin.Visitor{}, false
	}
	return signin.From(r.Context())
}

// sessionName names a session by its secret without revealing it.
func sessionName(secret string) string {
	sum := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(sum[:])
}

// openMember opens another member's interface for the user and answers the
// path of the tab that shows it. Without a password here the browser gets a
// visitor cookie for it, and setting a password closes the tab.
func (s *Server) openMember(w http.ResponseWriter, r *http.Request) {
	session, ok := s.openerSession(r)
	valid := s.open
	if !s.open() {
		v, _ := s.visitor(r)
		id := v.Session()
		valid = func() bool { return s.SignIn.Alive(context.Background(), id) }
	} else if !ok && r.Header.Get(tokenHeader) == "" {
		c := &http.Cookie{
			Name: visitorCookieName, Value: rand.Text(), Path: "/", HttpOnly: true,
			SameSite: http.SameSiteLaxMode, Secure: r.TLS != nil, MaxAge: int(visitorLife / time.Second),
		}
		http.SetCookie(w, c)
		session, ok = sessionName(c.Value), true
	}
	if !ok {
		writeJSON(w, http.StatusForbidden, map[string]string{"code": "no_session", "error": "only a browser session opens another app"})
		return
	}
	f := s.fortressNow()
	if f == nil {
		writeFortressError(w, errNoFortress)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), relayTimeout)
	defer cancel()
	opened, err := f.Open(ctx, kitfortress.Visit{
		Member:  r.PathValue("id"),
		Session: session,
		Valid:   valid,
		Back:    basePrefix(r) + "settings/pairing",
	})
	if err != nil {
		s.writeOpenRefusal(w, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"path": opened})
}

// writeOpenRefusal answers why a member did not open, or did not report,
// with a code the interface has words for.
func (s *Server) writeOpenRefusal(w http.ResponseWriter, err error) {
	status, code := http.StatusBadGateway, "failed"
	var no *kitfortress.Refusal
	switch {
	case errors.Is(err, group.ErrNoSuchMember):
		status, code = http.StatusNotFound, "unreachable"
	case errors.Is(err, group.ErrUnreachable):
		code = "unreachable"
	case errors.Is(err, kitfortress.ErrNoSuchAction):
		status, code = http.StatusNotFound, "no_ui"
	case errors.Is(err, kitfortress.ErrPermissionOff):
		status, code = http.StatusForbidden, "permission_off"
	case errors.As(err, &no) && no.Code == "ui_no_login":
		status, code = http.StatusForbidden, "ui_no_login"
	case errors.As(err, &no) && (no.Code == "busy" || no.Code == "jars_full"):
		status, code = http.StatusServiceUnavailable, "busy"
	default:
		s.trouble("fortress: another member did not open: %v", err)
	}
	writeJSON(w, status, map[string]string{"code": code, "error": err.Error()})
}

// tailLines is how much of a member's log the status window shows,
// tailPages how many pages one look reads at most and maxTails how many logs
// are remembered.
const (
	tailLines = 10
	tailPages = 50
	maxTails  = 64
)

// logTail is the end of one member's log in one language, and where to read
// on from.
type logTail struct {
	next  string
	lines []status.LogEntry
}

// memberStatus answers the status report of another member and the end of
// its log, for a member Open shows as a window rather than its pages.
func (s *Server) memberStatus(w http.ResponseWriter, r *http.Request) {
	f := s.fortressNow()
	if f == nil {
		writeFortressError(w, errNoFortress)
		return
	}
	id, lang := r.PathValue("id"), r.URL.Query().Get("lang")
	ctx, cancel := context.WithTimeout(r.Context(), relayTimeout)
	defer cancel()
	report, err := f.Status(ctx, id, lang)
	if err != nil {
		s.writeOpenRefusal(w, err)
		return
	}
	lines := s.memberLog(ctx, f, id, lang)
	slices.Reverse(lines)
	writeJSON(w, http.StatusOK, map[string]any{"report": report, "log": lines})
}

// memberLog reads on in member id's log from where the last look ended and
// returns its last lines, oldest first. A log that does not come leaves the
// lines read before.
func (s *Server) memberLog(ctx context.Context, f *kitfortress.Fortress, id, lang string) []status.LogEntry {
	key := id + " " + lang
	s.tailsMu.Lock()
	t := s.tails[key]
	s.tailsMu.Unlock()
	if t == nil {
		t = &logTail{}
	}
	next, lines := t.next, slices.Clone(t.lines)
	for range tailPages {
		page, err := f.Log(ctx, id, status.LogQuery{After: next, Limit: status.MaxLogLimit, Lang: lang})
		if err != nil {
			break
		}
		lines = append(lines, page.Entries...)
		lines = lines[max(0, len(lines)-tailLines):]
		if page.Next == next || len(page.Entries) == 0 {
			break
		}
		next = page.Next
	}
	s.tailsMu.Lock()
	if s.tails == nil || len(s.tails) >= maxTails {
		s.tails = map[string]*logTail{}
	}
	s.tails[key] = &logTail{next: next, lines: lines}
	s.tailsMu.Unlock()
	return append([]status.LogEntry{}, lines...)
}
