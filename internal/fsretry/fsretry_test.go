package fsretry

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

func TestAnOperationIsTriedAgainWhileWindowsRefusesIt(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("elsewhere a refusal is final")
	}
	tries := 0
	err := Do(func() error {
		tries++
		if tries < 3 {
			return fmt.Errorf("move the old file aside: %w", fs.ErrPermission)
		}
		return nil
	})
	if err != nil || tries != 3 {
		t.Errorf("Do = %v after %d tries, want success on the third", err, tries)
	}
}

func TestAnOperationThatFailsOtherwiseIsNotTriedAgain(t *testing.T) {
	full := errors.New("no space left on the disk")
	tries := 0
	err := Do(func() error {
		tries++
		return full
	})
	if !errors.Is(err, full) || tries != 1 {
		t.Errorf("Do = %v after %d tries, want the error after one", err, tries)
	}
}

func TestARenameWaitsForAReaderToLetGo(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("only Windows refuses to replace a file another handle has open")
	}
	dir := t.TempDir()
	from, to := filepath.Join(dir, "new"), filepath.Join(dir, "state.json")
	for _, p := range []string{from, to} {
		if err := os.WriteFile(p, []byte(p), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// What a scanner does to a file it has just seen written.
	held, err := os.Open(to)
	if err != nil {
		t.Fatal(err)
	}
	go func() {
		time.Sleep(300 * time.Millisecond)
		held.Close()
	}()
	if err := Rename(from, to); err != nil {
		t.Fatalf("Rename gave up while the file was held for a moment: %v", err)
	}
	if got, _ := os.ReadFile(to); string(got) != from {
		t.Errorf("%s holds %q, want the renamed file", to, got)
	}
}

func TestAFileSomebodyReadsIsMovedOnceTheyLetGo(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("only Windows refuses to move a file another handle has open")
	}
	dir := t.TempDir()
	from, to := filepath.Join(dir, "from"), filepath.Join(dir, "to")
	if err := os.WriteFile(from, []byte("new"), 0o600); err != nil {
		t.Fatal(err)
	}
	reader, err := os.Open(from)
	if err != nil {
		t.Fatal(err)
	}
	time.AfterFunc(150*time.Millisecond, func() { reader.Close() })
	if err := Rename(from, to); err != nil {
		t.Error(err)
	}
}
