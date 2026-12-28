package update

import (
	"bytes"
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"fmt"
	"slices"
)

// ReleaseKeys are the public keys a release may be signed with, 32 bytes in
// base64 each, as `go run ./update/sign new-key` prints them. A release counts
// when any one of them signed it. A new key goes in beside the old one, and
// releases carry both signatures until the versions that know only the old key
// are gone.
var ReleaseKeys = []string{"XteqhsTaLHAM8MqBDRbIdkB23K3rEBFipToUSuM/pOQ="}

// SignatureFile is the release file with the signatures of ChecksumsFile, one
// per line in base64. Lines that are something else are skipped.
const SignatureFile = ChecksumsFile + ".sig"

// ErrSignature is in every refusal of a release whose checksums carry no
// signature of a known key for its version.
var ErrSignature = errors.New("no valid signature")

// SignedMessage is what a release's signature covers: a line naming the
// purpose, the repository, the version without its "v", and checksums.txt as
// it is. With the version in it, the list of one release is worth nothing
// under the tag of another.
func SignedMessage(repo, version string, sums []byte) []byte {
	return append([]byte("release checksums v1\n"+repo+"\n"+version+"\n"), sums...)
}

// VerifySignature checks sig, the content of SignatureFile, against sums, the
// content of ChecksumsFile, for one version of repo.
func VerifySignature(keys []string, repo, version string, sums, sig []byte) error {
	message := SignedMessage(repo, version, sums)
	for line := range bytes.Lines(sig) {
		signature, err := base64.StdEncoding.DecodeString(string(bytes.TrimSpace(line)))
		if err != nil {
			continue
		}
		if slices.ContainsFunc(keys, func(key string) bool {
			public, err := ParseKey(key)
			return err == nil && ed25519.Verify(public, message, signature)
		}) {
			return nil
		}
	}
	return fmt.Errorf("%s does not fit %s of release %s: %w", SignatureFile, ChecksumsFile, version, ErrSignature)
}

// ParseKey reads a public key as ReleaseKeys holds it.
func ParseKey(s string) (ed25519.PublicKey, error) {
	key, err := base64.StdEncoding.DecodeString(s)
	if err != nil {
		return nil, fmt.Errorf("public key %q: %w", s, err)
	}
	if len(key) != ed25519.PublicKeySize {
		return nil, fmt.Errorf("public key %q has %d bytes, not %d", s, len(key), ed25519.PublicKeySize)
	}
	return key, nil
}
