package web

import (
	"fmt"
	"net"
	"net/http"
	"os"
	"path"
	"slices"
	"strings"
	"sync"
	"time"

	kitfortress "github.com/junkerderprovinz/parleyport/kit/fortress"
	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/signin"

	"github.com/junkerderprovinz/arrowloop/internal/hostname"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// A web page can point its own name at an address in the home network, and the
// browser then takes this instance for a part of that page. With a sign-in it
// gets nowhere, since the session belongs to the instance's real name. Without
// one the name is the only thing that gives the page away, so a name an
// outsider could own waits until somebody allows it under one that works.

const (
	unknownHost     = "unknownHost"
	hostNoName      = "hostNoName"
	hostWorksAnyway = "hostWorksAnyway"

	// maxWaiting and maxQuiet are how many refused and dismissed names are
	// remembered, since a page can make up as many as it likes.
	maxWaiting = 5
	maxQuiet   = 50
)

// hostNotes is what this process remembers about host names.
type hostNotes struct {
	mu sync.Mutex
	// waiting are the names refused lately, the newest first, and quiet the
	// ones somebody dismissed.
	waiting, quiet []string

	// allowed is the list as the configuration file had it at read, for cfg.
	allowed []string
	cfg     *job.Config
	read    time.Time
}

// asksNames reports whether a request here can need a name somebody allowed.
// The phone's engine and the desktop window answer nobody but their own app.
func (s *Server) asksNames() bool { return s.SignIn != nil && s.canServe() }

// unknownName is the host name r came under when it is let in for no other
// reason than that nobody has to sign in here, and nobody allowed the name.
// A request without a host comes from no browser.
func (s *Server) unknownName(r *http.Request) (string, bool) {
	if !s.asksNames() || r.Host == "" || !telling(r) {
		return "", false
	}
	v, ok := signin.From(r.Context())
	if !ok || v.Via != signin.ViaAnyone && v.Via != signin.ViaNoSignIn {
		return "", false
	}
	if _, opened := kitfortress.Opened(r); opened {
		return "", false
	}
	name, ok := hostname.Of(r.Host)
	works := hostname.AtHome
	if overLoopback(r) {
		// The network does not reach this port, and whoever answers for its
		// names could point one here to get in through this machine's browser.
		works = hostname.AtThisMachine
	}
	if ok && (works(name) || slices.Contains(s.allowedHosts(), name)) {
		return "", false
	}
	return name, true
}

// overLoopback reports whether r came in from this machine itself.
func overLoopback(r *http.Request) bool {
	addr, ok := r.Context().Value(http.LocalAddrContextKey).(*net.TCPAddr)
	return ok && addr.IP.IsLoopback()
}

// telling reports whether a request goes to the API, apart from the health
// check, which says nothing about this install, and the calls of the group,
// which are signed. The escaped path counts as well, because the mux goes by it.
func telling(r *http.Request) bool {
	escaped := r.URL.EscapedPath()
	if escaped == group.DirectPath || escaped == HealthPath && !changes(r.Method) {
		return false
	}
	return underAPI(r.URL.Path) || underAPI(escaped)
}

func underAPI(p string) bool {
	return strings.HasPrefix(path.Clean("/"+p)+"/", "/api/")
}

func (s *Server) refuseName(w http.ResponseWriter, name string) {
	// The page puts the name into a command to copy, and a browser takes
	// names a shell reads as more than one word.
	if _, ok := hostname.Of(name); !ok {
		writeJSON(w, http.StatusForbidden, map[string]string{
			"code":  hostNoName,
			"error": "ArrowLoop was opened under an address that is not a host name. Open it at its IP address",
		})
		return
	}
	s.noteName(name)
	writeJSON(w, http.StatusForbidden, map[string]string{
		"code":  unknownHost,
		"host":  name,
		"error": fmt.Sprintf("nobody allowed %s here yet: open ArrowLoop at its IP address and allow the name there, or run arrowloop allow-host", name),
	})
}

// noteName remembers a refused name for the notice on the overview.
func (s *Server) noteName(name string) {
	s.hosts.mu.Lock()
	defer s.hosts.mu.Unlock()
	if !slices.Contains(s.hosts.quiet, name) {
		s.hosts.waiting = inFront(s.hosts.waiting, name, maxWaiting)
	}
}

// inFront puts name before the others and keeps no more than most of them.
func inFront(names []string, name string, most int) []string {
	out := append([]string{name}, without(names, name)...)
	return out[:min(len(out), most)]
}

func without(names []string, name string) []string {
	return slices.DeleteFunc(slices.Clone(names), func(n string) bool { return n == name })
}

// allowedHosts is the list in the configuration file, read again once the file
// changed, since the allow-host command writes it while the engine runs.
func (s *Server) allowedHosts() []string {
	cfg := s.Runner.Config()
	info, err := os.Stat(cfg.Path())
	if err != nil {
		return cfg.AllowedHosts
	}
	s.hosts.mu.Lock()
	defer s.hosts.mu.Unlock()
	if s.hosts.cfg != cfg || !s.hosts.read.Equal(info.ModTime()) {
		names, err := job.HostsIn(cfg.Path())
		if err != nil {
			return cfg.AllowedHosts
		}
		s.hosts.allowed, s.hosts.cfg, s.hosts.read = names, cfg, info.ModTime()
	}
	return s.hosts.allowed
}

func (s *Server) hostRoutes(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/hosts", s.readHosts)
	mux.HandleFunc("POST /api/hosts", s.allowHost)
	mux.HandleFunc("POST /api/hosts/dismiss", s.dismissHost)
	mux.HandleFunc("DELETE /api/hosts/{host}", s.dropHost)
}

type hostsAnswer struct {
	// Asks is whether an unknown name is refused at the moment, which it is
	// not while visitors sign in.
	Asks    bool     `json:"asks"`
	Allowed []string `json:"allowed"`
	Waiting []string `json:"waiting"`
}

func (s *Server) readHosts(w http.ResponseWriter, _ *http.Request) {
	allowed := s.allowedHosts()
	v := hostsAnswer{Asks: s.SignIn.Anyone() || s.SignIn.NoSignIn(), Allowed: append([]string{}, allowed...), Waiting: []string{}}
	if v.Asks {
		s.hosts.mu.Lock()
		for _, name := range s.hosts.waiting {
			if !slices.Contains(allowed, name) {
				v.Waiting = append(v.Waiting, name)
			}
		}
		s.hosts.mu.Unlock()
	}
	writeJSON(w, http.StatusOK, v)
}

// sentHost reads the name a request is about, and answers one that is none.
func sentHost(w http.ResponseWriter, r *http.Request) (string, bool) {
	var body struct {
		Host string `json:"host"`
	}
	if !readBody(w, r, &body) {
		return "", false
	}
	name, err := hostname.Clean(body.Host)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"code": hostNoName, "error": err.Error()})
	}
	return name, err == nil
}

func (s *Server) allowHost(w http.ResponseWriter, r *http.Request) {
	name, ok := sentHost(w, r)
	if !ok {
		return
	}
	if hostname.AtThisMachine(name) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"code": hostWorksAnyway, "error": name + " works without being allowed"})
		return
	}
	if !s.saveHosts(w, func(c *job.Config) (*job.Config, error) { return c.AllowHost(name) }) {
		return
	}
	s.hosts.mu.Lock()
	s.hosts.waiting, s.hosts.quiet = without(s.hosts.waiting, name), without(s.hosts.quiet, name)
	s.hosts.mu.Unlock()
	s.readHosts(w, r)
}

func (s *Server) dropHost(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("host")
	if s.saveHosts(w, func(c *job.Config) (*job.Config, error) { return c.DropHost(name) }) {
		s.readHosts(w, r)
	}
}

func (s *Server) saveHosts(w http.ResponseWriter, edit func(*job.Config) (*job.Config, error)) bool {
	s.saving.Lock()
	defer s.saving.Unlock()
	next, err := edit(s.Runner.Config())
	if err != nil {
		writeError(w, http.StatusInternalServerError, err)
		return false
	}
	s.Runner.Reload(next)
	return true
}

func (s *Server) dismissHost(w http.ResponseWriter, r *http.Request) {
	name, ok := sentHost(w, r)
	if !ok {
		return
	}
	s.hosts.mu.Lock()
	s.hosts.waiting, s.hosts.quiet = without(s.hosts.waiting, name), inFront(s.hosts.quiet, name, maxQuiet)
	s.hosts.mu.Unlock()
	s.readHosts(w, r)
}
