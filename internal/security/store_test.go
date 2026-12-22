package security

import (
	"bytes"
	"encoding/hex"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"

	"github.com/junkerderprovinz/parleyport/kit/sealedkey"
)

// fakeKeyStore is a KeyStore in memory that can be told to fail the way a real one
// does.
type fakeKeyStore struct {
	key    []byte
	getErr error
	setErr error
	// garble makes Set keep a key other than the one it was given.
	garble bool
	// dieAfterSet stands for the process ending once the key is stored.
	dieAfterSet bool
}

func (s *fakeKeyStore) Get() ([]byte, error) {
	if s.getErr != nil {
		return nil, s.getErr
	}
	if s.key == nil {
		return nil, ErrNotStored
	}
	return bytes.Clone(s.key), nil
}

func (s *fakeKeyStore) Set(key []byte) error {
	if s.setErr != nil {
		return s.setErr
	}
	s.key = bytes.Clone(key)
	if s.garble {
		s.key[0] ^= 0xff
	}
	if s.dieAfterSet {
		panic("died after storing the key")
	}
	return nil
}

func (s *fakeKeyStore) Delete() error {
	s.key = nil
	return nil
}

var (
	keyA = bytes.Repeat([]byte{0xaa}, 32)
	keyB = bytes.Repeat([]byte{0xbb}, 32)
)

func keyFile(key []byte) []byte {
	return []byte(hex.EncodeToString(key) + "\n")
}

// folder is a configuration folder whose key comes from nowhere but its own
// files and store.
type folder struct {
	*testing.T
	dir string
}

func newFolder(t *testing.T) folder {
	for _, name := range []string{KeyEnv, DeviceKeyEnv, passwordHashEnv} {
		t.Setenv(name, "")
	}
	return folder{T: t, dir: t.TempDir()}
}

func (i folder) write(name string, body []byte) {
	i.Helper()
	if err := os.WriteFile(filepath.Join(i.dir, name), body, 0o600); err != nil {
		i.Fatal(err)
	}
}

func (i folder) has(name string) bool {
	_, err := os.Stat(filepath.Join(i.dir, name))
	return !errors.Is(err, fs.ErrNotExist)
}

func (i folder) open(store KeyStore) *sealedkey.Box {
	i.Helper()
	box, err := OpenKey(filepath.Join(i.dir, "arrowloop.json"), store, i.Logf)
	if err != nil {
		i.Fatal(err)
	}
	return box
}

func (i folder) key(store KeyStore) []byte {
	i.Helper()
	key, err := i.open(store).Key()
	if err != nil {
		i.Fatal(err)
	}
	return key
}

func TestTheKeyStoreOpensTheKey(t *testing.T) {
	refused := errors.New("refused")
	for _, tc := range []struct {
		name  string
		file  []byte
		store fakeKeyStore
		want  []byte
		// readable is whether the key lies unsealed in its file.
		readable bool
		keeps    bool
	}{
		{name: "a new install"},
		{name: "a key file", file: keyFile(keyA), want: keyA},
		{name: "a key in the store", store: fakeKeyStore{key: keyA}, want: keyA},
		{name: "a key file the store holds as well", file: keyFile(keyA), store: fakeKeyStore{key: keyA}, want: keyA},
		{name: "another key in the file than in the store", file: keyFile(keyB), store: fakeKeyStore{key: keyA}, want: keyA, keeps: true},
		{name: "a key file left unfinished", file: []byte("3f9a")},
		{name: "a store that refuses the key", file: keyFile(keyA), store: fakeKeyStore{setErr: refused}, want: keyA, readable: true},
		{name: "a store that gives back another key", file: keyFile(keyA), store: fakeKeyStore{garble: true}, want: keyA, readable: true},
		{name: "a store that cannot be reached", file: keyFile(keyA), store: fakeKeyStore{getErr: refused}, want: keyA, readable: true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			i := newFolder(t)
			if tc.file != nil {
				i.write(plainKeyFileName, tc.file)
			}
			store := tc.store
			box := i.open(&store)
			key, err := box.Key()
			if err != nil {
				t.Fatal(err)
			}
			if tc.want != nil && !bytes.Equal(key, tc.want) {
				t.Errorf("got key %x, want %x", key, tc.want)
			}
			if box.State().Readable != tc.readable {
				t.Errorf("state = %+v", box.State())
			}
			if i.has(plainKeyFileName) != tc.keeps {
				t.Errorf("the old key file is there: %v", !tc.keeps)
			}
			if !bytes.Equal(i.key(&store), key) {
				t.Error("the next start gets another key")
			}
		})
	}
}

func TestAStartThatDiesAfterStoringTheKeyLeavesItForTheNext(t *testing.T) {
	i := newFolder(t)
	i.write(plainKeyFileName, keyFile(keyA))
	store := &fakeKeyStore{dieAfterSet: true}
	func() {
		defer func() { _ = recover() }()
		i.open(store)
		t.Fatal("the start did not die")
	}()
	store.dieAfterSet = false
	if !bytes.Equal(i.key(store), keyA) {
		t.Error("the next start got another key")
	}
}

func TestAKeyWhoseStoreForgotItIsNotReplaced(t *testing.T) {
	i := newFolder(t)
	i.open(&fakeKeyStore{})
	for name, store := range map[string]*fakeKeyStore{
		"empty":       {},
		"unreachable": {getErr: errors.New("no secret service")},
	} {
		if _, err := OpenKey(filepath.Join(i.dir, "arrowloop.json"), store, t.Logf); err == nil {
			t.Errorf("%s: the start went on without the key", name)
		}
		if store.key != nil {
			t.Errorf("%s: the store holds %x", name, store.key)
		}
	}
}

func TestAPasswordOpensAFolderMovedToAnotherComputer(t *testing.T) {
	i := newFolder(t)
	box := i.open(&fakeKeyStore{})
	key, _ := box.Key()
	if err := box.SetPassword("", "open sesame"); err != nil {
		t.Fatal(err)
	}
	other := &fakeKeyStore{}
	moved := i.open(other)
	if !moved.State().Locked {
		t.Fatal("another computer opens the key by itself")
	}
	if err := moved.Unlock("open sesame"); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(i.key(other), key) {
		t.Error("the next start gets another key")
	}
}

func TestThePhoneHandsOverItsSecret(t *testing.T) {
	i := newFolder(t)
	t.Setenv(DeviceKeyEnv, hex.EncodeToString(keyA))
	box := i.open(nil)
	if key, _ := box.Key(); !bytes.Equal(key, keyA) || box.State().Readable {
		t.Errorf("key %x, state %+v", key, box.State())
	}
	t.Setenv(DeviceKeyEnv, hex.EncodeToString(keyB))
	if _, err := OpenKey(filepath.Join(i.dir, "arrowloop.json"), nil, t.Logf); err == nil {
		t.Error("another phone's secret opens the key")
	}
}
