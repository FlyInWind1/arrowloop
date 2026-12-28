package web

import (
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"errors"
	"mime"
	"net/http"
	"os"
	"path"
	"strings"

	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/signin"
)

// Guard wraps the handler of a server that listens on a network port. A page
// on any web site can make the browser send a request to that port, so Guard
// refuses a change another site's page started or sent as anything but JSON.
// The desktop window has GuardWindow instead. On a phone, see AppTokenEnv.
func (s *Server) Guard(next http.Handler) http.Handler {
	crossOrigin := http.NewCrossOriginProtection()
	crossOrigin.SetDenyHandler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		writeError(w, http.StatusForbidden, errors.New("a page from another site cannot change anything here"))
	}))
	token, proofKey := os.Getenv(AppTokenEnv), os.Getenv(AppProofKeyEnv)
	guarded := crossOrigin.Handler(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// A browser sends a form or text/plain to any site without asking, but
		// asks the server first before sending JSON there, and this server never
		// says yes.
		if changes(r.Method) && !isJSON(r.Header.Get("Content-Type")) && !groupUpload(r) && !signInPath(r.URL.Path) {
			writeError(w, http.StatusUnsupportedMediaType, errors.New("a change has to be sent as JSON, with Content-Type: application/json"))
			return
		}
		next.ServeHTTP(w, r)
	}))

	if token == "" {
		// The fortress checks the requests of a page it opened by their
		// ticket, and a window on another instance by its key, and both pages
		// send them as cross-site, from an origin of their own.
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if openedPath(r.URL.Path) || windowPath(r.URL.Path) {
				next.ServeHTTP(w, r)
				return
			}
			guarded.ServeHTTP(w, r)
		})
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if challenge := r.Header.Get(challengeHeader); challenge != "" {
			w.Header().Set(proofHeader, proof(proofKey, challenge))
		}
		// The app's window on another instance is a web view, which carries
		// the key in its path rather than the token.
		if windowPath(r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}
		if subtle.ConstantTimeCompare([]byte(r.Header.Get(tokenHeader)), []byte(token)) != 1 {
			writeError(w, http.StatusUnauthorized, errors.New("this engine answers only the app that started it"))
			return
		}
		guarded.ServeHTTP(w, r)
	})
}

// desktopRuntime is where Wails takes the calls that move, close and quit the
// desktop app. It answers a GET or a preflight as well, from the query.
const desktopRuntime = "/wails/runtime"

// GuardWindow wraps everything the desktop app's webview asks for, the calls
// to Wails included. The page of a window on another instance is framed there
// and sends its requests to the same place. Not every webview names the origin
// of a request, so a change has to be JSON too, which such a page may send only
// after a preflight nobody grants.
func GuardWindow(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if openedPath(r.URL.Path) || windowPath(r.URL.Path) {
			next.ServeHTTP(w, r)
			return
		}
		runtime := path.Clean("/"+r.URL.Path) == desktopRuntime
		if runtime && r.Method != http.MethodPost {
			writeError(w, http.StatusMethodNotAllowed, errors.New("the app's window is called with POST"))
			return
		}
		if changes(r.Method) && (fromWindow(r) || !isJSON(r.Header.Get("Content-Type"))) {
			refuseWindow(w)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// fromWindow reports whether r comes from the page of a window on another
// instance, which runs in an origin of its own that the browser names null. A
// page of this interface sends null as well behind a proxy that hides the
// referrer, but from the same origin.
func fromWindow(r *http.Request) bool {
	return r.Header.Get("Origin") == "null" && r.Header.Get("Sec-Fetch-Site") != "same-origin"
}

func refuseWindow(w http.ResponseWriter) {
	writeJSON(w, http.StatusForbidden, map[string]string{"code": "notFromWindow", "error": "a window on another instance changes nothing of this one"})
}

// signInPath reports whether a request goes to the sign-in, which sends a
// sign-out or a removal without a body and checks the rest itself.
func signInPath(p string) bool {
	p = path.Clean("/" + p)
	return strings.HasPrefix(p, strings.TrimSuffix(signin.APIPrefix, "/")) || strings.HasPrefix(p, strings.TrimSuffix(signin.BrowserPrefix, "/"))
}

// kitUpload is the type the kit sends a backup under to the call route of
// another member. A browser asks before sending it, as it does for JSON.
const kitUpload = "application/x-kit-upload"

// groupUpload reports whether r is a stream another member of the group sends
// to the call route, which checks the call's signature itself.
func groupUpload(r *http.Request) bool {
	return r.URL.Path == group.DirectPath && r.Header.Get("Content-Type") == kitUpload
}

// changes reports whether a request method can change something.
func changes(method string) bool {
	return method != http.MethodGet && method != http.MethodHead && method != http.MethodOptions
}

// isJSON reports whether a Content-Type header names JSON.
func isJSON(contentType string) bool {
	kind, _, err := mime.ParseMediaType(contentType)
	return err == nil && kind == "application/json"
}

// AppTokenEnv names the environment variable through which the phone app hands
// the engine it starts a secret. Loopback on a phone is open to every app on
// it, so with the variable set Guard refuses any request that does not carry
// the secret in tokenHeader.
const AppTokenEnv = "ARROWLOOP_APP_TOKEN"

// AppProofKeyEnv names the variable with the key of the proof the app asks
// for. It is a secret of its own because the token travels with every request.
const AppProofKeyEnv = "ARROWLOOP_APP_PROOF_KEY"

const (
	tokenHeader = "X-ArrowLoop-Token"

	// Another app could take the port once the engine is gone. The app asks for
	// proof that its engine answers before it sends the token there.
	challengeHeader = "X-ArrowLoop-Challenge"
	proofHeader     = "X-ArrowLoop-Proof"
)

// proof is the hex HMAC-SHA256 of challenge.
func proof(key, challenge string) string {
	mac := hmac.New(sha256.New, []byte(key))
	mac.Write([]byte(challenge))
	return hex.EncodeToString(mac.Sum(nil))
}
