package security

import (
	"bytes"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"io"
	"strings"
	"sync"

	"filippo.io/age"
)

// agePrefix marks a value Seal wrote, age's binary form in base64, and
// sealedPrefix one an older build sealed with AES-GCM. Both open, as does a
// value with neither, which is in clear.
const (
	agePrefix    = "age:"
	sealedPrefix = "sealed:"
)

// ageKeyLabel binds the age key to ArrowLoop, so the same install key used
// elsewhere never yields the same age key.
const ageKeyLabel = "arrowloop app age key v1"

// ErrWrongKey is returned when a sealed value does not open with the key in
// force: the file was written under another one.
var ErrWrongKey = errors.New("it was sealed with another key")

// ageKeys holds the age key of each install key seen, since making one
// expands an ML-KEM key and every Seal needs it.
var ageKeys sync.Map

// Seal encrypts plain with age to a post-quantum hybrid key made from the
// install's.
func Seal(key []byte, plain string) (string, error) {
	box, err := SealBytes(key, []byte(plain))
	if err != nil {
		return "", err
	}
	return agePrefix + base64.RawStdEncoding.EncodeToString(box), nil
}

// Unseal opens what Seal wrote, and what the AES-GCM sealing before it wrote.
// A value without either prefix is returned as it is.
func Unseal(key []byte, value string) (string, error) {
	var (
		plain []byte
		err   error
	)
	switch {
	case strings.HasPrefix(value, agePrefix):
		plain, err = openBase64(key, strings.TrimPrefix(value, agePrefix), UnsealBytes)
	case strings.HasPrefix(value, sealedPrefix):
		plain, err = openBase64(key, strings.TrimPrefix(value, sealedPrefix), openGCM)
	default:
		return value, nil
	}
	return string(plain), err
}

// Outdated reports whether a stored value is in clear or sealed in an older
// form, and so has to be sealed again.
func Outdated(value string) bool {
	return value != "" && !strings.HasPrefix(value, agePrefix)
}

// SealedPrefixLen is how much of a file IsSealed has to see.
const SealedPrefixLen = len(ageHeader)

// IsSealed reports whether data starts as what SealBytes writes.
func IsSealed(data []byte) bool { return bytes.HasPrefix(data, []byte(ageHeader)) }

func openBase64(key []byte, encoded string, open func(key, box []byte) ([]byte, error)) ([]byte, error) {
	box, err := base64.RawStdEncoding.DecodeString(encoded)
	if err != nil {
		return nil, ErrWrongKey
	}
	return open(key, box)
}

// SealBytes encrypts plain as Seal does, in age's binary form.
func SealBytes(key, plain []byte) ([]byte, error) {
	var box bytes.Buffer
	w, err := SealTo(key, &box)
	if err != nil {
		return nil, err
	}
	if _, err := w.Write(plain); err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	return box.Bytes(), nil
}

// SealTo returns a writer that writes to w what SealBytes would, complete once
// it is closed. Closing it leaves w open.
func SealTo(key []byte, w io.Writer) (io.WriteCloser, error) {
	id, err := ageKey(key)
	if err != nil {
		return nil, err
	}
	return age.Encrypt(w, id.Recipient())
}

// UnsealBytes opens what SealBytes wrote.
func UnsealBytes(key, box []byte) ([]byte, error) {
	r, err := UnsealFrom(key, bytes.NewReader(box))
	if err != nil {
		return nil, err
	}
	plain, err := io.ReadAll(r)
	if err != nil {
		return nil, ErrWrongKey
	}
	return plain, nil
}

// UnsealFrom reads what SealTo wrote to r.
func UnsealFrom(key []byte, r io.Reader) (io.Reader, error) {
	id, err := ageKey(key)
	if err != nil {
		return nil, err
	}
	plain, err := age.Decrypt(r, id)
	if err != nil {
		return nil, ErrWrongKey
	}
	return plain, nil
}

func ageKey(key []byte) (*age.HybridIdentity, error) {
	if id, ok := ageKeys.Load(string(key)); ok {
		return id.(*age.HybridIdentity), nil
	}
	id, err := deriveAgeKey(key)
	if err != nil {
		return nil, err
	}
	ageKeys.Store(string(key), id)
	return id, nil
}

// deriveAgeKey makes the age key from the install's key alone, so restoring
// that key restores everything sealed with it.
func deriveAgeKey(key []byte) (*age.HybridIdentity, error) {
	secret, err := hkdf.Key(sha256.New, key, nil, ageKeyLabel, 32)
	if err != nil {
		return nil, err
	}
	return age.ParseHybridIdentity(bech32("AGE-SECRET-KEY-PQ-", secret))
}

// openGCM opens a value the AES-GCM sealing wrote, whose key was derived
// apart from the install's so that it never served as the password pepper too.
func openGCM(key, box []byte) ([]byte, error) {
	mac := hmac.New(sha256.New, key)
	mac.Write([]byte("arrowloop:seal"))
	block, err := aes.NewCipher(mac.Sum(nil))
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	if len(box) < aead.NonceSize() {
		return nil, ErrWrongKey
	}
	plain, err := aead.Open(nil, box[:aead.NonceSize()], box[aead.NonceSize():], nil)
	if err != nil {
		return nil, ErrWrongKey
	}
	return plain, nil
}
