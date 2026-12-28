package pairing

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/security"
)

var key = bytes.Repeat([]byte{7}, 32)

func TestASecretSurvivesARestartSealed(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if st := s.Get(); st.Secret != nil || st.Mode() != ModeProject {
		t.Fatalf("a new install = %+v, want no group on the project relay", st)
	}
	secret := []byte("0123456789abcdef")
	seed := bytes.Repeat([]byte{9}, 32)
	if err := s.Update(func(st *State) error {
		st.Secret, st.Member, st.Name = secret, seed, "Cellar"
		return nil
	}); err != nil {
		t.Fatal(err)
	}

	raw, err := os.ReadFile(filepath.Join(dir, FileName))
	if err != nil {
		t.Fatal(err)
	}
	for _, clear := range [][]byte{secret, []byte("30313233"), []byte("MDEyMzQ1")} {
		if bytes.Contains(raw, clear) {
			t.Fatalf("%s holds the secret in a form anybody reads: %s", FileName, raw)
		}
	}
	if info, err := os.Stat(filepath.Join(dir, FileName)); err == nil && info.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/' {
		t.Errorf("%s is readable by others: %v", FileName, info.Mode())
	}

	again, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	st := again.Get()
	if !bytes.Equal(st.Secret, secret) || !bytes.Equal(st.Member, seed) || st.Name != "Cellar" {
		t.Fatalf("after a restart = %+v, want the secret, the member key and the name back", st)
	}
}

func TestAnotherKeyDoesNotOpenTheFile(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Update(func(st *State) error { st.Secret = []byte("0123456789abcdef"); return nil }); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(dir, bytes.Repeat([]byte{8}, 32)); err == nil || !strings.Contains(err.Error(), FileName) {
		t.Fatalf("opening under another key = %v, want an error naming the file", err)
	}
}

func TestAFailedUpdateChangesNothing(t *testing.T) {
	s, err := Open(t.TempDir(), key)
	if err != nil {
		t.Fatal(err)
	}
	boom := errors.New("no")
	if err := s.Update(func(st *State) error { st.Name = "half"; return boom }); !errors.Is(err, boom) {
		t.Fatalf("update = %v, want the refusal back", err)
	}
	if s.Get().Name != "" {
		t.Error("a refused update was kept")
	}
}

func TestTheRelayModeFollowsWhatWasChosen(t *testing.T) {
	for _, tc := range []struct {
		stored, want string
	}{
		{"", ModeProject},
		{ModeProject, ModeProject},
		{ModeOwn, ModeOwn},
		{"off", ModeProject},
		{"elsewhere", ModeProject},
	} {
		if got := (State{RelayMode: tc.stored}).Mode(); got != tc.want {
			t.Errorf("Mode() of %q = %q, want %q", tc.stored, got, tc.want)
		}
	}
	if !ValidMode(ModeOwn) || ValidMode("elsewhere") || ValidMode("") || ValidMode("off") {
		t.Error("ValidMode lets through a mode nobody can choose, or refuses one")
	}
}

func TestServingTheRelaySurvivesARestart(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if s.Get().RelayServe {
		t.Fatal("a new install serves a relay")
	}
	if err := s.Update(func(st *State) error {
		st.RelayMode, st.RelayURL, st.RelayServe, st.RelayServeURL = ModeOwn, "https://cellar.example.org", true, "https://loop.example.org"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	again, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if st := again.Get(); !st.RelayServe || st.Mode() != ModeOwn || st.RelayURL != "https://cellar.example.org" || st.RelayServeURL != "https://loop.example.org" {
		t.Fatalf("after a restart = %+v, want it still serving its relay at its own address", st)
	}
}

func TestTheRelayProxySurvivesARestart(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Update(func(st *State) error {
		st.RelayMode, st.RelayURL, st.RelayProxy = ModeOwn, "https://cellar.example.org", "socks5h://127.0.0.1:9050"
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	again, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if st := again.Get(); st.RelayProxy != "socks5h://127.0.0.1:9050" {
		t.Fatalf("after a restart the proxy = %q, want the one saved", st.RelayProxy)
	}
}

func TestADamagedFileStopsTheStart(t *testing.T) {
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, FileName), []byte(`{"secret":`), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(dir, key); err == nil {
		t.Fatal("a cut-off file opened as an install outside any group")
	}
}

func TestTheGroupStateIsKeptSealed(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Update(func(st *State) error { st.Secret = []byte("0123456789abcdef"); return nil }); err != nil {
		t.Fatal(err)
	}
	if raw, err := s.GroupStore().Load(); err != nil || raw != nil {
		t.Fatalf("a new group's state = %q, %v, want none", raw, err)
	}
	state := []byte(`{"members":{"cellar":{"name":"Cellar"}}}`)
	if err := s.GroupStore().Save(state); err != nil {
		t.Fatal(err)
	}

	raw, err := os.ReadFile(filepath.Join(dir, FileName))
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte("Cellar")) {
		t.Errorf("%s shows the group's members to anybody who reads it: %s", FileName, raw)
	}
	again, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := again.GroupStore().Load(); err != nil || !bytes.Equal(got, state) {
		t.Errorf("the group's state after a restart = %q, %v, want it back", got, err)
	}
}

func TestAnotherPhraseStartsTheGroupStateOver(t *testing.T) {
	s, err := Open(t.TempDir(), key)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Update(func(st *State) error { st.Secret, st.Name = []byte("0123456789abcdef"), "Cellar"; return nil }); err != nil {
		t.Fatal(err)
	}
	if err := s.GroupStore().Save([]byte(`{"group":"old"}`)); err != nil {
		t.Fatal(err)
	}
	if err := s.Update(func(st *State) error { st.Name = "Attic"; return nil }); err != nil {
		t.Fatal(err)
	}
	if raw, _ := s.GroupStore().Load(); raw == nil {
		t.Fatal("renaming the instance dropped its group's state")
	}
	if err := s.Update(func(st *State) error { st.Secret = nil; return nil }); err != nil {
		t.Fatal(err)
	}
	if raw, _ := s.GroupStore().Load(); raw != nil {
		t.Errorf("after leaving the group its state = %s, want none", raw)
	}
}

// sealedBeforeAge are the secret and the member seed of the test above as a
// build that sealed with AES-GCM wrote them under key.
var sealedBeforeAge = struct{ secret, member string }{
	"sealed:kll/c3Oj6MHvpl3H+RyW84bqsuMevegH61erk5GlillP5g4UtltuO75vQJJuJI/kD3ACk1dQOg0qoEtp",
	"sealed:ury5injstBbKX+2i7mCJp8AaekJWjyNRrwQm2A/Gr/r36E+pwvTEn1PW3dHdFqe0W6jqbie4nesdjQW2xUJV35md6nJYeEheWg7uwSrxqYnDCLTTg7R2d389Pq4",
}

func TestAFileSealedBeforeAgeIsSealedWithAgeOnOpen(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, FileName)
	older := `{"secret":"` + sealedBeforeAge.secret + `","member":"` + sealedBeforeAge.member + `","name":"Cellar"}`
	if err := os.WriteFile(path, []byte(older), 0o600); err != nil {
		t.Fatal(err)
	}
	s, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if st := s.Get(); string(st.Secret) != "0123456789abcdef" || !bytes.Equal(st.Member, bytes.Repeat([]byte{9}, 32)) || st.Name != "Cellar" {
		t.Fatalf("the file read as %+v", st)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Contains(raw, []byte(`"sealed:`)) || !bytes.Contains(raw, []byte(`"age:`)) {
		t.Errorf("%s is not sealed with age:\n%s", FileName, raw)
	}
	if _, err := Open(dir, bytes.Repeat([]byte{8}, 32)); !errors.Is(err, security.ErrWrongKey) {
		t.Errorf("another key gave %v, want ErrWrongKey", err)
	}
}

func TestARelayTakenOverGoesBackOnlyWhenItsInstanceTakesItBack(t *testing.T) {
	t1 := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	st := State{RelayMode: ModeProject}
	if !st.TakeRelay("cellar", "wss://relay.example.org", t1) {
		t.Fatal("taking a relay over changed nothing")
	}
	if st.Mode() != ModeOwn || st.RelayURL != "wss://relay.example.org" || st.RelayFrom != "cellar" {
		t.Fatalf("after taking it over = %+v", st)
	}
	if st.TakeRelay("cellar", "wss://relay.example.org", t1) {
		t.Error("the same word heard twice counted as a change")
	}
	if st.TakeRelay("attic", "", t1.Add(time.Minute)) {
		t.Errorf("another instance taking its relay back moved this one: %+v", st)
	}
	if !st.TakeRelay("cellar", "", t1.Add(time.Minute)) || st.Mode() != ModeProject || st.RelayURL != "" || st.RelayFrom != "" {
		t.Errorf("after cellar took it back = %+v, want ParleyPort again", st)
	}
}

func TestTheRelayChosenLastWins(t *testing.T) {
	t1 := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	st := State{RelayMode: ModeOwn, RelayURL: "wss://attic.example.org", RelayChosen: t1}
	if st.TakeRelay("cellar", "wss://cellar.example.org", t1.Add(-time.Minute)) {
		t.Errorf("a relay chosen before the one chosen here replaced it: %+v", st)
	}
	if !st.TakeRelay("cellar", "wss://cellar.example.org", t1.Add(time.Minute)) || st.RelayFrom != "cellar" {
		t.Errorf("a relay chosen after the one chosen here = %+v, want it taken over", st)
	}
}

func TestARelayChosenInTheFutureChangesNothing(t *testing.T) {
	now := time.Now()
	st := State{RelayMode: ModeOwn, RelayURL: "wss://attic.example.org", RelayChosen: now.Add(-time.Hour)}
	if st.TakeRelay("cellar", "wss://cellar.example.org", now.Add(24*time.Hour)) {
		t.Errorf("a relay chosen tomorrow replaced the one chosen here: %+v", st)
	}
	if !st.TakeRelay("cellar", "wss://cellar.example.org", now.Add(time.Minute)) {
		t.Error("a relay from an instance whose clock runs a minute ahead was turned down")
	}
}

func TestTheSameRelayChosenHereStaysChosenHere(t *testing.T) {
	st := State{RelayMode: ModeOwn, RelayURL: "wss://relay.example.org"}
	if st.TakeRelay("cellar", "wss://relay.example.org", time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)) || st.RelayFrom != "" {
		t.Errorf("the relay this instance chose itself = %+v, want it still its own", st)
	}
}

func TestTheSameRelayWrittenAnotherWayStaysChosenHere(t *testing.T) {
	st := State{RelayMode: ModeOwn, RelayURL: "https://relay.example.org/relay/connect"}
	if st.TakeRelay("cellar", "https://relay.example.org/", time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)) || st.RelayFrom != "" {
		t.Errorf("the relay this instance chose itself = %+v, want it still its own", st)
	}
}

func TestWhereARelayCameFromSurvivesARestart(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	chosen := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	if err := s.Update(func(st *State) error {
		st.TakeRelay("cellar", "wss://relay.example.org", chosen)
		return nil
	}); err != nil {
		t.Fatal(err)
	}
	again, err := Open(dir, key)
	if err != nil {
		t.Fatal(err)
	}
	if got := again.Get(); got.RelayFrom != "cellar" || got.RelayURL != "wss://relay.example.org" || !got.RelayChosen.Equal(chosen) {
		t.Errorf("after a restart = %+v", got)
	}
}

func TestAnotherPhraseDropsTheRelayTakenOverFromAMember(t *testing.T) {
	chosen := time.Date(2026, 12, 20, 10, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		what     string
		relay    State
		wantMode string
		wantURL  string
	}{
		{"taken over", State{RelayMode: ModeOwn, RelayURL: "wss://relay.example.org", RelayFrom: "cellar", RelayChosen: chosen}, ModeProject, ""},
		{"entered here", State{RelayMode: ModeOwn, RelayURL: "wss://relay.example.org", RelayChosen: chosen}, ModeOwn, "wss://relay.example.org"},
	} {
		s := paired(t, t.TempDir())
		if err := s.Update(func(st *State) error {
			st.RelayMode, st.RelayURL, st.RelayFrom, st.RelayChosen = tc.relay.RelayMode, tc.relay.RelayURL, tc.relay.RelayFrom, tc.relay.RelayChosen
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		if st := s.Get(); st.RelayURL != "wss://relay.example.org" {
			t.Fatalf("a relay %s was dropped within the group", tc.what)
		}
		if err := s.Update(func(st *State) error { st.Secret = nil; return nil }); err != nil {
			t.Fatal(err)
		}
		if st := s.Get(); st.Mode() != tc.wantMode || st.RelayURL != tc.wantURL || st.RelayFrom != "" {
			t.Errorf("a relay %s reads %q %q from %q after leaving the group", tc.what, st.Mode(), st.RelayURL, st.RelayFrom)
		}
	}
}
