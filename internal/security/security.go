// Package security keeps the install's key and the sign-in: signin.json
// through the kit's sign-in package, and security.json, where the versions
// before it kept the password hash, the second factor, the passkeys and the
// read tokens of dashboards. The sign-in takes those over once.
//
// Neither lives in the configuration file. The API serves arrowloop.json
// whole as a backup and replaces it whole on a restore, so a hash in there
// would be handed out over the routes it guards, and restoring an older
// backup would quietly switch the protection off.
package security

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"

	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
)

// FileName is the file beside the configuration that holds the login settings.
const FileName = "security.json"

// TOTP is the second factor. Secret is kept while Enabled is still false, so
// the confirming code is checked against a secret that never went back to the
// browser.
type TOTP struct {
	Secret  string `json:"secret,omitempty"`
	Enabled bool   `json:"enabled,omitempty"`

	// Recovery holds the hashes of the unused recovery codes.
	Recovery []string `json:"recovery,omitempty"`

	// LastStep is the time step of the last code accepted, so a code that was
	// read over somebody's shoulder cannot be used a second time inside its
	// thirty seconds.
	LastStep uint64 `json:"lastStep,omitempty"`
}

// Passkey is one registered WebAuthn credential. Only the public half is
// stored.
type Passkey struct {
	ID   string `json:"id"`
	Name string `json:"name"`

	// CredentialID is the authenticator's handle for the key, unique per key.
	CredentialID []byte `json:"credentialId"`

	// PublicKey is the COSE-encoded public half.
	PublicKey []byte `json:"publicKey"`

	// AAGUID names the authenticator model; some security keys report none.
	AAGUID []byte `json:"aaguid,omitempty"`

	// SignCount is the authenticator's counter. One that goes backwards is how
	// a cloned key shows; many modern authenticators always report zero.
	SignCount uint32 `json:"signCount"`

	// Transports is the comma-joined hint list ("internal", "usb", "hybrid"),
	// handed back at login so the browser raises the right prompt.
	Transports string `json:"transports,omitempty"`

	// RPID is the host name the key is bound to. The same machine reached under
	// two names has two separate sets.
	RPID string `json:"rpId"`

	// BackedUp says the authenticator syncs the key to a cloud keychain. One
	// that does not is gone with the device.
	BackedUp bool `json:"backedUp"`

	CreatedAt  int64 `json:"createdAt"`
	LastUsedAt int64 `json:"lastUsedAt,omitempty"`
}

// version is the layout this build writes. A file from a newer build is
// refused rather than read with wrong assumptions and written back without
// what this build does not know.
const version = 1

// State is the whole file.
type State struct {
	Version int `json:"version,omitempty"`

	// PasswordHash is an Argon2id hash, or a bcrypt one an older build wrote,
	// or empty when the interface set none.
	PasswordHash string `json:"passwordHash,omitempty"`

	// Epoch counts the changes of the password. A change checked against one
	// password writes only while the epoch is still the one it read, so two
	// changes at once cannot both win.
	Epoch uint64 `json:"epoch,omitempty"`

	TOTP TOTP `json:"totp"`

	Passkeys []Passkey `json:"passkeys,omitempty"`

	// PasskeysUnder fingerprints the password the passkeys were registered
	// under, which may have come from outside this file. Empty in a file
	// written before it was kept.
	PasskeysUnder string `json:"passkeysUnder,omitempty"`

	// PasskeyUser is the account id every passkey is registered under. It has
	// to stay the same for the keys to keep working, so it is drawn once.
	PasskeyUser []byte `json:"passkeyUser,omitempty"`

	ReadTokens []ReadToken `json:"readTokens,omitempty"`
}

// clone copies the slices, so a caller holding a State cannot change the
// store's.
func (s State) clone() State {
	out := s
	out.TOTP.Recovery = slices.Clone(s.TOTP.Recovery)
	out.Passkeys = slices.Clone(s.Passkeys)
	out.PasskeyUser = slices.Clone(s.PasskeyUser)
	out.ReadTokens = slices.Clone(s.ReadTokens)
	return out
}

// Store is security.json, read once and written through. The second
// factor's secret is in clear in memory and sealed with the key on disk.
type Store struct {
	mu   sync.Mutex
	path string
	key  []byte
	now  State
}

// Open reads the file beside the given configuration file. A missing file is
// an empty state. A file that cannot be read or parsed is an error rather than
// an empty state, because an empty state is an install without a password.
// A secret an older build wrote in clear or sealed in an older form is sealed
// again right away.
func Open(configPath string, key []byte) (*Store, error) {
	s := &Store{path: filepath.Join(filepath.Dir(configPath), FileName), key: key}
	body, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return s, nil
	}
	if err != nil {
		return nil, fmt.Errorf("read %s: %w", s.path, err)
	}
	var st State
	if err := json.Unmarshal(body, &st); err != nil {
		return nil, fmt.Errorf("%s is damaged (%v); delete it to start without a password, a second factor or passkeys", s.path, err)
	}
	if st.Version > version {
		return nil, fmt.Errorf("%s was written by a newer ArrowLoop; update this one, or delete the file to start without a password, a second factor or passkeys", s.path)
	}
	outdated := Outdated(st.TOTP.Secret)
	if st.TOTP.Secret, err = Unseal(key, st.TOTP.Secret); err != nil {
		return nil, fmt.Errorf("the second factor in %s does not open: %w. Put the %s it was written with back, or delete the file to start without a password, a second factor or passkeys", s.path, err, KeyFileName)
	}
	s.now = st
	if outdated {
		if err := s.write(st); err != nil {
			return nil, err
		}
	}
	return s, nil
}

// Path is where the file lives.
func (s *Store) Path() string { return s.path }

// Get returns a copy of the current state.
func (s *Store) Get() State {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.now.clone()
}

// Update applies fn to a copy of the state and writes the result. When fn
// returns an error, or the write fails, nothing changes, which is what lets a
// recovery code be refused rather than survive its own use.
func (s *Store) Update(fn func(*State) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := s.now.clone()
	if err := fn(&next); err != nil {
		return err
	}
	if err := s.write(next); err != nil {
		return err
	}
	s.now = next
	return nil
}

// write replaces the file in one step, readable by the owner only.
func (s *Store) write(st State) error {
	st.Version = version
	if st.TOTP.Secret != "" {
		sealed, err := Seal(s.key, st.TOTP.Secret)
		if err != nil {
			return fmt.Errorf("seal the second factor: %w", err)
		}
		st.TOTP.Secret = sealed
	}
	body, err := json.MarshalIndent(st, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return fmt.Errorf("prepare %s: %w", filepath.Dir(s.path), err)
	}
	tmp := s.path + ".writing"
	if err := os.WriteFile(tmp, append(body, '\n'), 0o600); err != nil {
		return fmt.Errorf("write %s: %w", tmp, err)
	}
	if err := fsretry.Rename(tmp, s.path); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("replace %s: %w", s.path, err)
	}
	return nil
}
