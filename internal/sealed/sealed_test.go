package sealed

import (
	"bytes"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/security"
)

func use(t *testing.T, key []byte, on bool) {
	t.Helper()
	t.Cleanup(func() { Use(nil, false) })
	Use(key, on)
}

func TestAFileChangesItsFormAndReadsTheSame(t *testing.T) {
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	want := []byte(`{"jobs": [{"name": "surprise"}]}`)
	if err := os.WriteFile(path, want, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, on := range []bool{true, true, false, true} {
		use(t, bytes.Repeat([]byte{1}, 32), on)
		if err := Rewrite(path); err != nil {
			t.Fatal(err)
		}
		raw, _ := os.ReadFile(path)
		if security.IsSealed(raw) != on || bytes.Contains(raw, []byte("surprise")) == on {
			t.Errorf("on %v: the file holds %q", on, raw)
		}
		if got, err := ReadFile(path); err != nil || !bytes.Equal(got, want) {
			t.Errorf("on %v: read %q, %v", on, got, err)
		}
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Errorf("left behind: %v", entries)
	}
}

func TestAReplacedFileStaysWhereItsCheckRefuses(t *testing.T) {
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	use(t, bytes.Repeat([]byte{1}, 32), true)
	if err := Replace(path, []byte("one"), 0o600, nil); err != nil {
		t.Fatal(err)
	}
	raw, _ := os.ReadFile(path)
	if !security.IsSealed(raw) {
		t.Errorf("the file holds %q", raw)
	}
	refused := errors.New("refused")
	err := Replace(path, []byte("two"), 0o600, func(tmp string) error {
		if got, err := ReadFile(tmp); err != nil || string(got) != "two" {
			t.Errorf("the check reads %q, %v", got, err)
		}
		return refused
	})
	if !errors.Is(err, refused) {
		t.Errorf("a refused file = %v", err)
	}
	if got, err := ReadFile(path); err != nil || string(got) != "one" {
		t.Errorf("after the refusal it reads %q, %v", got, err)
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Errorf("left behind: %v", entries)
	}
}

func TestAFileWrittenWhileItsFormChangesKeepsTheNewContent(t *testing.T) {
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	use(t, bytes.Repeat([]byte{1}, 32), false)
	if err := Replace(path, []byte("old"), 0o600, nil); err != nil {
		t.Fatal(err)
	}
	Use(bytes.Repeat([]byte{1}, 32), true)
	rewritten := make(chan error, 1)
	err := Replace(path, []byte("new"), 0o600, func(string) error {
		go func() { rewritten <- Rewrite(path) }()
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	if err := <-rewritten; err != nil {
		t.Fatal(err)
	}
	if got, err := ReadFile(path); err != nil || string(got) != "new" {
		t.Errorf("read %q, %v", got, err)
	}
}

func TestAFileReadsTheSameWhileItIsReplaced(t *testing.T) {
	path := filepath.Join(t.TempDir(), "backup-lock.json")
	use(t, bytes.Repeat([]byte{1}, 32), true)
	if err := Replace(path, []byte("kept"), 0o600, nil); err != nil {
		t.Fatal(err)
	}
	written := make(chan error, 1)
	go func() {
		var err error
		for range 300 {
			err = errors.Join(err, Replace(path, []byte("kept"), 0o600, nil))
		}
		written <- err
	}()
	for {
		select {
		case err := <-written:
			if err != nil {
				t.Error(err)
			}
			return
		default:
		}
		if got, err := ReadFile(path); err != nil || string(got) != "kept" {
			t.Errorf("read %q, %v", got, err)
			<-written
			return
		}
	}
}

func TestAFileRemovedWhileItsFormChangesStaysGone(t *testing.T) {
	path := filepath.Join(t.TempDir(), "backup-lock.json")
	if err := os.WriteFile(path, make([]byte, 32<<20), 0o600); err != nil {
		t.Fatal(err)
	}
	use(t, bytes.Repeat([]byte{1}, 32), true)
	rewritten := make(chan error, 1)
	go func() { rewritten <- Rewrite(path) }()
	for deadline := time.Now().Add(10 * time.Second); ; time.Sleep(time.Millisecond) {
		if _, err := os.Stat(path + ".writing"); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the file is not being rewritten")
		}
	}
	if err := Remove(path); err != nil {
		t.Errorf("remove: %v", err)
	}
	if err := <-rewritten; err != nil {
		t.Errorf("rewrite: %v", err)
	}
	if _, err := os.Stat(path); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the removed file is there again: %v", err)
	}
	if err := Remove(path); err != nil {
		t.Errorf("remove a missing file: %v", err)
	}
}

func TestASealedFileStaysClosedWithoutItsKey(t *testing.T) {
	path := filepath.Join(t.TempDir(), "arrowloop.json")
	use(t, bytes.Repeat([]byte{1}, 32), true)
	if err := WriteFile(path, []byte("{}"), 0o600); err != nil {
		t.Fatal(err)
	}
	use(t, nil, false)
	if _, err := ReadFile(path); !errors.Is(err, ErrLocked) {
		t.Errorf("without a key = %v", err)
	}
	use(t, bytes.Repeat([]byte{2}, 32), true)
	if _, err := ReadFile(path); !errors.Is(err, security.ErrWrongKey) {
		t.Errorf("with another key = %v", err)
	}
}
