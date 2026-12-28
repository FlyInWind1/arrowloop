package web

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/signin"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// ShortenMoveWait hands the fortress phrase to the instances that were away
// every d instead of every minute.
func ShortenMoveWait(t testing.TB, d time.Duration) {
	was := moveWait
	moveWait = d
	t.Cleanup(func() { moveWait = was })
}

// ShortenOwnRelayWait has a save give up on an own relay after d.
func ShortenOwnRelayWait(t testing.TB, d time.Duration) {
	was := ownRelayWait
	ownRelayWait = d
	t.Cleanup(func() { ownRelayWait = was })
}

// SettleJoinsWithin has a join through the relay conclude after d that
// nobody is there to turn it away. The test's relay lists the members at
// once, where a real one gets a second and a half.
func SettleJoinsWithin(d time.Duration) { joinSettle = d }

// ShortenTrashWait lets a test reach the deadline on a side's trash listing
// without waiting the full minute.
func ShortenTrashWait(t testing.TB, d time.Duration) {
	was := trashWait
	trashWait = d
	t.Cleanup(func() { trashWait = was })
}

// ShortenSignInCheck has a stream look whether its visitor still counts
// every d instead of every few seconds.
func ShortenSignInCheck(t testing.TB, d time.Duration) {
	was := signInCheck
	signInCheck = d
	t.Cleanup(func() { signInCheck = was })
}

// ShortenRouteCheck has an app look whether its address on the network
// changed every d instead of every half minute.
func ShortenRouteCheck(t testing.TB, d time.Duration) {
	was := routeCheck
	routeCheck = d
	t.Cleanup(func() { routeCheck = was })
}

// InFortress reports whether s has its fortress open.
func (s *Server) InFortress() bool { return s.fortressNow() != nil }

// CallMember calls another instance as a release would that does not say
// whether it is guarded.
func (s *Server) CallMember(ctx context.Context, id, method, path string) (int, []byte, error) {
	return s.joined().Call(ctx, id, method, path, []byte("{}"))
}

// BackdateMove restarts the pairing as if its move into the fortress had
// started ago before now.
func (s *Server) BackdateMove(t testing.TB, ago time.Duration) {
	t.Helper()
	s.groupMu.Lock()
	defer s.groupMu.Unlock()
	s.closeGroupLocked()
	store := s.Pairing.MoveStore()
	raw, err := store.Load()
	if err != nil {
		t.Fatal(err)
	}
	var doc map[string]json.RawMessage
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	if doc["retired"], err = json.Marshal(time.Now().Add(-ago)); err != nil {
		t.Fatal(err)
	}
	if raw, err = json.Marshal(doc); err != nil {
		t.Fatal(err)
	}
	if err := store.Save(raw); err != nil {
		t.Fatal(err)
	}
	s.openGroupLocked()
}

// BackdatePhraseChange opens the fortress again as if its phrase had changed
// ago before now.
func (s *Server) BackdatePhraseChange(t testing.TB, ago time.Duration) {
	t.Helper()
	s.groupMu.Lock()
	defer s.groupMu.Unlock()
	s.closeGroupLocked()
	if err := s.Pairing.Update(func(st *pairing.State) error {
		st.FortressChanged = time.Now().Add(-ago)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	s.openGroupLocked()
}

// OpensWithSignIn reports whether the fortress would open s's interface now,
// and whether it asks for a sign-in there.
func (s *Server) OpensWithSignIn() (offered, signIn bool) {
	ui := s.fortressUI()
	return ui != nil, ui != nil && !s.open()
}

// OpenSignIn opens the sign-in in dir as the web command does, with the hash
// from PasswordHashEnv, after password was set in the interface of the
// version before when it is not empty.
func OpenSignIn(t testing.TB, dir string, key []byte, password string) *signin.Auth {
	t.Helper()
	return OpenSignInAt(t, dir, key, password, "")
}

// OpenSignInAt is OpenSignIn for an instance people reach at public.
func OpenSignInAt(t testing.TB, dir string, key []byte, password, public string) *signin.Auth {
	t.Helper()
	config := filepath.Join(dir, "arrowloop.json")
	if password != "" {
		old, err := security.Open(config, key)
		if err != nil {
			t.Fatal(err)
		}
		hash, err := security.HashPassword(key, password)
		if err != nil {
			t.Fatal(err)
		}
		if err := old.Update(func(st *security.State) error { st.PasswordHash = hash; return nil }); err != nil {
			t.Fatal(err)
		}
	}
	auth, err := security.OpenSignIn(security.SignIn{ConfigPath: config, Key: key, PasswordHash: os.Getenv(PasswordHashEnv), Public: public})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = auth.Close() })
	return auth
}

// MemberViews is what GET /api/fortress lists of members.
var MemberViews = memberViews

// LeftOnOldPhrase is what a phrase change lists as left on the old phrase.
var LeftOnOldPhrase = leftOnOldPhrase

// PassChangeAgain hands the fortress's current phrase change once more to
// every instance of the pairing in reach, as a change does when the kit's
// hand-over got no answer, and returns the ids that took it.
func (s *Server) PassChangeAgain(ctx context.Context) []string {
	s.groupMu.Lock()
	defer s.groupMu.Unlock()
	paired := s.fortressNow().Pairing()
	return s.passChange(ctx, paired, online(paired.Members(), nil), s.Pairing.Get())
}

// ApplyGroup opens the group again under what the pairing holds, as a phrase
// another member hands over does.
func (s *Server) ApplyGroup() { s.applyGroup() }

// RemoteUI is s's interface as a window of another instance reaches it.
func RemoteUI(s *Server) http.Handler { return s.remoteUI() }

// Link makes a symlink, or on Windows without the right to one, a junction.
func Link(target, at string) error { return link(target, at) }
