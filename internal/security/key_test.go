package security

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestTheKeyIsDrawnOnceAndKept(t *testing.T) {
	i := newFolder(t)
	first := i.key(nil)
	if len(first) != 32 || !bytes.Equal(first, i.key(nil)) {
		t.Fatalf("the key changed between two starts: %x", first)
	}
	info, err := os.Stat(filepath.Join(i.dir, KeyFileName))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode().Perm()&0o077 != 0 && os.PathSeparator == '/' {
		t.Errorf("the key file is open to others: %v", info.Mode().Perm())
	}
}

func TestTheKeyFromTheEnvironmentIsTakenOverOnce(t *testing.T) {
	i := newFolder(t)
	i.write(plainKeyFileName, keyFile(keyB))
	t.Setenv(KeyEnv, strings.Repeat("aa", 32))
	if !bytes.Equal(i.key(nil), keyA) {
		t.Error("the key in the environment did not win over the file")
	}
	t.Setenv(KeyEnv, "")
	if !bytes.Equal(i.key(nil), keyA) {
		t.Error("the key left with the variable")
	}
	if !i.has(plainKeyFileName) {
		t.Error("a file with another key was removed")
	}

	i = newFolder(t)
	t.Setenv(KeyEnv, "too short")
	if _, err := OpenKey(filepath.Join(i.dir, "arrowloop.json"), nil, t.Logf); err == nil {
		t.Error("a key that is not 64 hex characters was taken")
	}
}

func TestAKeyFileAStartLeftUnfinishedGivesWayToANewKey(t *testing.T) {
	for name, body := range map[string]string{"empty": "", "cut short": "3f9a0c71"} {
		t.Run(name, func(t *testing.T) {
			i := newFolder(t)
			i.write(plainKeyFileName, []byte(body))
			if key := i.key(nil); len(key) != 32 || !bytes.Equal(key, i.key(nil)) {
				t.Fatalf("the key changed between two starts: %x", key)
			}
		})
	}
}

func TestNoKeyIsDrawnWhileSomethingDependsOnTheOneThatIsGone(t *testing.T) {
	refuses := func(t *testing.T, i folder) {
		t.Helper()
		if _, err := OpenKey(filepath.Join(i.dir, "arrowloop.json"), nil, t.Logf); err == nil {
			t.Error("a fresh key was drawn although something was made with the lost one")
		}
		if i.has(KeyFileName) {
			t.Error("a key file was written")
		}
	}
	for _, name := range keyedFiles {
		t.Run(name, func(t *testing.T) {
			i := newFolder(t)
			i.write(plainKeyFileName, nil)
			i.write(name, []byte("{}\n"))
			refuses(t, i)
		})
	}
	t.Run("password hash in the environment", func(t *testing.T) {
		i := newFolder(t)
		t.Setenv(passwordHashEnv, "$argon2id$v=19$m=65536,t=3,p=2$c2FsdA$aGFzaA")
		i.write(plainKeyFileName, nil)
		refuses(t, i)
	})
}

func TestAKeyFileWithSomethingElseInItIsAnError(t *testing.T) {
	i := newFolder(t)
	i.write(plainKeyFileName, []byte("not a key at all\n"))
	if _, err := OpenKey(filepath.Join(i.dir, "arrowloop.json"), nil, t.Logf); err == nil {
		t.Error("a file that holds no key was taken")
	}
	if body, _ := os.ReadFile(filepath.Join(i.dir, plainKeyFileName)); string(body) != "not a key at all\n" {
		t.Errorf("the file was replaced: %q", body)
	}
}

func TestStartsAtOnceAllGetTheSameKey(t *testing.T) {
	for range 20 {
		i := newFolder(t)
		const starts = 8
		keys := make([][]byte, starts)
		gate := make(chan struct{})
		var wg sync.WaitGroup
		for n := range starts {
			wg.Go(func() {
				<-gate
				box, err := OpenKey(filepath.Join(i.dir, "arrowloop.json"), nil, t.Logf)
				if err != nil {
					t.Error(err)
					return
				}
				keys[n], _ = box.Key()
			})
		}
		close(gate)
		wg.Wait()
		for n := range starts {
			if !bytes.Equal(keys[n], keys[0]) {
				t.Fatalf("start %d got %x, the first %x", n, keys[n], keys[0])
			}
		}
	}
}

func TestTheKeyOfARestoredBackupIsTakenOver(t *testing.T) {
	for name, store := range map[string]KeyStore{"in the folder": nil, "with a key store": &fakeKeyStore{}} {
		t.Run(name, func(t *testing.T) {
			i := newFolder(t)
			i.key(store)
			if staged, err := StageKey(i.dir, keyA); err != nil || !staged {
				t.Fatalf("staged %v, %v", staged, err)
			}
			if !bytes.Equal(i.key(store), keyA) || i.has(RestoredKeyFileName) {
				t.Error("the restored key was not taken over")
			}
			if !bytes.Equal(i.key(store), keyA) {
				t.Error("the next start gets another key")
			}
		})
	}
}

func TestTheKeyOfARestoredBackupLeavesOneInUseAlone(t *testing.T) {
	i := newFolder(t)
	key := i.key(nil)
	if staged, err := StageKey(i.dir, keyA); err != nil || !staged {
		t.Fatalf("staged %v, %v", staged, err)
	}
	i.write("pairing.json", []byte("{}"))
	if !bytes.Equal(i.key(nil), key) {
		t.Error("the key in use was replaced")
	}
	if i.has(RestoredKeyFileName) {
		t.Error("a key no start takes over stays on the disk in the clear")
	}
	if staged, err := StageKey(i.dir, keyA); err != nil || staged || i.has(RestoredKeyFileName) {
		t.Errorf("beside a pairing made with the key in use: staged %v, %v", staged, err)
	}
}

func TestTheKeyOfARestoredBackupIsNotLeftBesideOneWithAPassword(t *testing.T) {
	i := newFolder(t)
	key := i.key(nil)
	if err := i.open(nil).SetPassword("owner", "open sesame"); err != nil {
		t.Fatal(err)
	}
	if staged, err := StageKey(i.dir, keyA); err != nil || staged {
		t.Errorf("staged %v, %v", staged, err)
	}
	if i.has(RestoredKeyFileName) {
		t.Error("the key of the backup is on the disk in the clear")
	}
	if !bytes.Equal(i.key(nil), key) {
		t.Error("the key in use was replaced")
	}
}
