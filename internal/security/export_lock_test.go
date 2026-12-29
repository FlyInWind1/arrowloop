package security

import (
	"bytes"
	"errors"
	"io"
	"testing"
)

func lockedExportFor(t *testing.T, plain, key []byte, passwords ...string) []byte {
	t.Helper()
	var locks []BackupLock
	for _, p := range passwords {
		l, err := NewBackupLock(p)
		if err != nil {
			t.Fatal(err)
		}
		locks = append(locks, l)
	}
	var out bytes.Buffer
	w, err := LockExport(&out, locks, CodeLock{}, key)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.Write(plain); err != nil {
		t.Fatal(err)
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func readExport(export, key []byte, password string) ([]byte, error) {
	r, err := OpenExport(bytes.NewReader(export), key, password)
	if err != nil {
		return nil, err
	}
	return io.ReadAll(r)
}

func TestALockedExportOpensWithEitherPasswordOrTheKeyAndNothingElse(t *testing.T) {
	plain := bytes.Repeat([]byte("the jobs of this install "), 8000)
	key, other := bytes.Repeat([]byte{1}, 32), bytes.Repeat([]byte{2}, 32)
	export := lockedExportFor(t, plain, key, "open sesame", "open barley")
	if bytes.Contains(export, []byte("the jobs")) {
		t.Fatal("the export reads in the clear")
	}
	for name, c := range map[string]struct {
		key      []byte
		password string
		want     error
	}{
		"the key":                       {key: key},
		"the first password":            {password: "open sesame"},
		"the second password":           {key: other, password: "open barley"},
		"the key and a wrong password":  {key: key, password: "open rye"},
		"nothing":                       {want: ErrBackupLocked},
		"another key":                   {key: other, want: ErrBackupLocked},
		"another key, a wrong password": {key: other, password: "open rye", want: ErrBackupPassword},
	} {
		got, err := readExport(export, c.key, c.password)
		if !errors.Is(err, c.want) || c.want == nil && !bytes.Equal(got, plain) {
			t.Errorf("%s: read %d bytes, %v, want %v", name, len(got), err, c.want)
		}
	}
}

func TestAnExportInTheClearReadsAsItIs(t *testing.T) {
	for _, plain := range []string{"", "x", "arrowloop.json and the rest of a tar"} {
		if got, err := readExport([]byte(plain), nil, ""); err != nil || string(got) != plain {
			t.Errorf("%q reads as %q, %v", plain, got, err)
		}
	}
}

func TestADamagedLockedExportIsNoWrongPassword(t *testing.T) {
	key := bytes.Repeat([]byte{1}, 32)
	export := lockedExportFor(t, []byte("the jobs"), key, "open sesame")
	flipped := bytes.Clone(export)
	flipped[len(flipped)-1] ^= 1
	for name, doc := range map[string][]byte{
		"cut short":        export[:len(export)-4],
		"changed":          flipped,
		"without its rest": []byte(lockedExportStart),
		"no JSON":          []byte(lockedExportStart + "nonsense\n"),
		"nothing locked":   []byte(lockedExportStart + "{}}\n"),
	} {
		_, err := readExport(doc, key, "open sesame")
		if err == nil || errors.Is(err, ErrBackupLocked) || errors.Is(err, ErrBackupPassword) {
			t.Errorf("%s: %v, want it called damaged", name, err)
		}
	}
}
