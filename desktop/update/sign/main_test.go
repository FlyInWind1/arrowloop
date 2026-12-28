package main

import (
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/desktop/update"
)

// pair makes a key pair and returns its private and public half as the
// program writes them.
func pair(t *testing.T) (private, public string) {
	t.Helper()
	file := filepath.Join(t.TempDir(), "key")
	var out bytes.Buffer
	if err := run([]string{"new-key", file}, "", nil, &out); err != nil {
		t.Fatal(err)
	}
	seed, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(out.String(), strings.TrimSpace(string(seed))) {
		t.Fatal("new-key shows the private key")
	}
	return string(seed), strings.TrimSpace(out.String())
}

// folder holds two release files and their checksums.txt.
func folder(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	var sums strings.Builder
	for _, name := range []string{"arrowloop-one", "arrowloop-two.exe"} {
		write(t, dir, name, "content of "+name)
		fmt.Fprintf(&sums, "%x  %s\n", sha256.Sum256([]byte("content of "+name)), name)
	}
	write(t, dir, update.ChecksumsFile, sums.String())
	return dir
}

func write(t *testing.T, dir, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func sign(dir, tag, private string, known ...string) error {
	return run([]string{"checksums", tag, filepath.Join(dir, update.ChecksumsFile)}, private, known, io.Discard)
}

func check(dir, tag string, known ...string) error {
	return run([]string{"verify", tag, dir}, "", known, io.Discard)
}

func TestASignedFolderVerifies(t *testing.T) {
	private, public := pair(t)
	dir := folder(t)
	if err := sign(dir, "v1.4.0", private, public); err != nil {
		t.Fatal(err)
	}
	if err := check(dir, "v1.4.0", public); err != nil {
		t.Error(err)
	}
}

func TestVerifyRefusesAFolderThatIsNotWhatWasSigned(t *testing.T) {
	for name, change := range map[string]func(t *testing.T, dir string){
		"a changed file": func(t *testing.T, dir string) { write(t, dir, "arrowloop-one", "something else") },
		"a file more":    func(t *testing.T, dir string) { write(t, dir, "arrowloop-three", "x") },
		"a file less":    func(t *testing.T, dir string) { os.Remove(filepath.Join(dir, "arrowloop-one")) },
		"no signature":   func(t *testing.T, dir string) { os.Remove(filepath.Join(dir, update.SignatureFile)) },
		"a changed list": func(t *testing.T, dir string) {
			write(t, dir, "arrowloop-one", "something else")
			write(t, dir, update.ChecksumsFile, fmt.Sprintf("%x  arrowloop-one\n", sha256.Sum256([]byte("something else"))))
		},
	} {
		t.Run(name, func(t *testing.T) {
			private, public := pair(t)
			dir := folder(t)
			if err := sign(dir, "v1.4.0", private, public); err != nil {
				t.Fatal(err)
			}
			change(t, dir)
			if err := check(dir, "v1.4.0", public); err == nil {
				t.Error("verified")
			}
		})
	}
}

func TestVerifyRefusesAnotherTagOrKey(t *testing.T) {
	private, public := pair(t)
	_, other := pair(t)
	dir := folder(t)
	if err := sign(dir, "v1.4.0", private, public); err != nil {
		t.Fatal(err)
	}
	if err := check(dir, "v1.5.0", public); err == nil {
		t.Error("verified under another tag")
	}
	if err := check(dir, "v1.4.0", other); err == nil {
		t.Error("verified with another key")
	}
}

func TestTwoKeysLeaveASignatureForEitherOne(t *testing.T) {
	oldPrivate, oldPublic := pair(t)
	newPrivate, newPublic := pair(t)
	dir := folder(t)
	if err := sign(dir, "v1.4.0", oldPrivate+newPrivate, oldPublic, newPublic); err != nil {
		t.Fatal(err)
	}
	for _, public := range []string{oldPublic, newPublic} {
		if err := check(dir, "v1.4.0", public); err != nil {
			t.Error(err)
		}
	}
}

func TestSigningRefusesAKeyTheAppDoesNotKnow(t *testing.T) {
	private, public := pair(t)
	_, other := pair(t)
	broken := base64.StdEncoding.EncodeToString(make([]byte, ed25519.SeedSize-1))
	for name, c := range map[string]struct{ private, known string }{
		"unknown": {private, other},
		"empty":   {" \n", public},
		"short":   {broken, public},
		"no key":  {"hunter2", public},
	} {
		t.Run(name, func(t *testing.T) {
			dir := folder(t)
			err := sign(dir, "v1.4.0", c.private, c.known)
			if err == nil {
				t.Fatal("signed")
			}
			if secret := strings.TrimSpace(c.private); secret != "" && strings.Contains(err.Error(), secret) {
				t.Errorf("the error shows the private key: %v", err)
			}
			if _, err := os.Stat(filepath.Join(dir, update.SignatureFile)); err == nil {
				t.Error("left a signature")
			}
		})
	}
}

func TestSigningRefusesWhatIsNoRelease(t *testing.T) {
	private, public := pair(t)
	for _, tag := range []string{"", "main", "1.4.0", "v1.4.0-rc1"} {
		if err := sign(folder(t), tag, private, public); err == nil {
			t.Errorf("signed for the tag %q", tag)
		}
	}
	sum := strings.Repeat("0", 64)
	for _, sums := range []string{"", "not a checksum\n", sum + "  ../outside\n", sum + "  twice\n" + sum + "  twice\n"} {
		dir := folder(t)
		write(t, dir, update.ChecksumsFile, sums)
		if err := sign(dir, "v1.4.0", private, public); err == nil {
			t.Errorf("signed the list %q", sums)
		}
	}
}

func TestANewKeyStaysOutOfAGitCloneAndReplacesNoFile(t *testing.T) {
	clone := t.TempDir()
	write(t, clone, ".git", "gitdir: elsewhere")
	inside := filepath.Join(clone, "deep", "key")
	if err := os.Mkdir(filepath.Dir(inside), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := run([]string{"new-key", inside}, "", nil, io.Discard); err == nil {
		t.Error("wrote the private key into a git clone")
	}

	dir := t.TempDir()
	write(t, dir, "key", "an older key")
	if err := run([]string{"new-key", filepath.Join(dir, "key")}, "", nil, io.Discard); err == nil {
		t.Error("replaced an older key")
	}
}

func TestKeysFailsWhileTheAppKnowsNone(t *testing.T) {
	if err := run([]string{"keys"}, "", nil, io.Discard); err == nil {
		t.Error("passed without a key")
	}
	if err := run([]string{"keys"}, "", []string{"no key"}, io.Discard); err == nil {
		t.Error("passed with a key that is none")
	}
	_, public := pair(t)
	if err := run([]string{"keys"}, "", []string{public}, io.Discard); err != nil {
		t.Error(err)
	}
}
