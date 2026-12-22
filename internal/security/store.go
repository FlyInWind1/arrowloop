package security

import (
	"bytes"
	"errors"
)

// ErrNotStored is what a KeyStore returns from Get while it holds no key.
var ErrNotStored = errors.New("no key is stored")

// KeyStore keeps the key outside the configuration folder, such as in the
// operating system's credential store, so a copy of the folder opens nothing.
type KeyStore interface {
	Get() ([]byte, error)
	Set(key []byte) error
	Delete() error
}

// deviceKey is the KeyStore of a phone, whose secret comes with every start.
type deviceKey []byte

func (d deviceKey) Get() ([]byte, error) { return d, nil }
func (d deviceKey) Set([]byte) error     { return errors.New("the phone app keeps this key") }
func (d deviceKey) Delete() error        { return errors.New("the phone app keeps this key") }

// storeSecret is the secret in store that seals the key at path, put there on
// first use. A fresh install stores its key itself, so a start that dies
// before the file is written finds the key again.
func storeSecret(store KeyStore, path string, fresh bool, key []byte) ([]byte, error) {
	secret, err := store.Get()
	if !errors.Is(err, ErrNotStored) {
		return secret, err
	}
	if !fresh {
		st, err := peekKey(path)
		if err != nil {
			return nil, err
		}
		if st.Locked && !st.Recoverable {
			return nil, ErrNotStored
		}
		key = nil
	}
	if key == nil {
		if key, err = drawKey(); err != nil {
			return nil, err
		}
	}
	return key, storeKey(store, key)
}

// storeKey leaves the store empty unless it gives the key back unchanged.
func storeKey(store KeyStore, key []byte) error {
	if err := store.Set(key); err != nil {
		return err
	}
	back, err := store.Get()
	if err == nil && !bytes.Equal(back, key) {
		err = errors.New("it gave back another key")
	}
	if err != nil {
		return errors.Join(err, store.Delete())
	}
	return nil
}
