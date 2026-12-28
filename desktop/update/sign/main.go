// Command sign makes and checks the signature a release's checksums.txt
// carries, which the desktop app asks for before it updates.
//
//	sign new-key <file>            make a key pair: the private key goes into
//	                               the new file, the public key to the screen
//	sign keys                      list the public keys the app knows
//	sign checksums <tag> <file>    sign a checksums.txt into <file>.sig
//	sign verify <tag> <folder>     check a folder of release files
//
// checksums takes the private key from UPDATE_SIGNING_KEY. While one key takes
// over from another it holds both, a line each.
package main

import (
	"bufio"
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/junkerderprovinz/arrowloop/desktop/update"
)

const keyVariable = "UPDATE_SIGNING_KEY"

func main() {
	if err := run(os.Args[1:], os.Getenv(keyVariable), update.ReleaseKeys, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "sign:", err)
		os.Exit(1)
	}
}

func run(args []string, private string, known []string, out io.Writer) error {
	switch {
	case len(args) == 2 && args[0] == "new-key":
		return newKey(args[1], out)
	case len(args) == 1 && args[0] == "keys":
		return listKeys(known, out)
	case len(args) == 3 && args[0] == "checksums":
		return signChecksums(args[1], args[2], private, known)
	case len(args) == 3 && args[0] == "verify":
		return verify(args[1], args[2], known, out)
	}
	return errors.New("usage: sign new-key <file> | keys | checksums <tag> <file> | verify <tag> <folder>")
}

func newKey(path string, out io.Writer) error {
	path, err := filepath.Abs(path)
	if err != nil {
		return err
	}
	for dir := filepath.Dir(path); ; dir = filepath.Dir(dir) {
		if _, err := os.Stat(filepath.Join(dir, ".git")); err == nil {
			return fmt.Errorf("%s is a git clone, and the private key must stay out of it", dir)
		}
		if dir == filepath.Dir(dir) {
			break
		}
	}
	public, private, err := ed25519.GenerateKey(nil)
	if err != nil {
		return err
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	if _, err := fmt.Fprintln(f, base64.StdEncoding.EncodeToString(private.Seed())); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	_, err = fmt.Fprintln(out, base64.StdEncoding.EncodeToString(public))
	return err
}

func listKeys(known []string, out io.Writer) error {
	if len(known) == 0 {
		return errors.New("ReleaseKeys in desktop/update/signature.go is empty, so the app would refuse every update")
	}
	for _, key := range known {
		if _, err := update.ParseKey(key); err != nil {
			return err
		}
		fmt.Fprintln(out, key)
	}
	return nil
}

func signChecksums(tag, path, private string, known []string) error {
	version, err := versionOf(tag)
	if err != nil {
		return err
	}
	sums, err := os.ReadFile(path)
	if err != nil {
		return err
	}
	if _, err := parseSums(sums); err != nil {
		return err
	}
	seeds := strings.Fields(private)
	if len(seeds) == 0 {
		return fmt.Errorf("%s is empty", keyVariable)
	}
	var sig strings.Builder
	for _, s := range seeds {
		// The decoder's error would quote part of the key.
		seed, err := base64.StdEncoding.DecodeString(s)
		if err != nil || len(seed) != ed25519.SeedSize {
			return fmt.Errorf("%s does not hold a key as new-key writes it", keyVariable)
		}
		key := ed25519.NewKeyFromSeed(seed)
		public := base64.StdEncoding.EncodeToString(key.Public().(ed25519.PublicKey))
		if !slices.Contains(known, public) {
			return fmt.Errorf("%s belongs to the public key %s, which the app does not know", keyVariable, public)
		}
		sig.WriteString(base64.StdEncoding.EncodeToString(ed25519.Sign(key, update.SignedMessage(update.Repo, version, sums))) + "\n")
	}
	return os.WriteFile(path+".sig", []byte(sig.String()), 0o644)
}

// verify checks that dir holds the files its signed checksums.txt names, each
// as it was signed, and nothing else.
func verify(tag, dir string, known []string, out io.Writer) error {
	version, err := versionOf(tag)
	if err != nil {
		return err
	}
	sums, err := os.ReadFile(filepath.Join(dir, update.ChecksumsFile))
	if err != nil {
		return err
	}
	sig, err := os.ReadFile(filepath.Join(dir, update.SignatureFile))
	if err != nil {
		return err
	}
	if err := update.VerifySignature(known, update.Repo, version, sums, sig); err != nil {
		return err
	}
	want, err := parseSums(sums)
	if err != nil {
		return err
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	for _, e := range entries {
		name := e.Name()
		if name == update.ChecksumsFile || name == update.SignatureFile {
			continue
		}
		sum, ok := want[name]
		if !ok {
			return fmt.Errorf("%s is not in the signed list", name)
		}
		got, err := hashOf(filepath.Join(dir, name))
		if err != nil {
			return err
		}
		if got != sum {
			return fmt.Errorf("%s has checksum %s, but the signed list says %s", name, got, sum)
		}
		delete(want, name)
	}
	for name := range want {
		return fmt.Errorf("the signed list names %s: %w", name, fs.ErrNotExist)
	}
	fmt.Fprintf(out, "%d files match the signed list of %s\n", len(entries)-2, version)
	return nil
}

func versionOf(tag string) (string, error) {
	if !strings.HasPrefix(tag, "v") || !update.IsRelease(tag) {
		return "", fmt.Errorf("%q is not a release tag", tag)
	}
	return tag[1:], nil
}

// parseSums reads the output of sha256sum, by file name.
func parseSums(sums []byte) (map[string]string, error) {
	files := map[string]string{}
	sc := bufio.NewScanner(bytes.NewReader(sums))
	for sc.Scan() {
		sum, name, ok := strings.Cut(sc.Text(), "  ")
		if !ok {
			// sha256sum on Windows marks its files as binary.
			sum, name, ok = strings.Cut(sc.Text(), " *")
		}
		raw, err := hex.DecodeString(sum)
		if !ok || err != nil || len(raw) != sha256.Size || name == "" || name != filepath.Base(name) {
			return nil, fmt.Errorf("%q is not a line of %s", sc.Text(), update.ChecksumsFile)
		}
		if _, twice := files[name]; twice {
			return nil, fmt.Errorf("%s names %s twice", update.ChecksumsFile, name)
		}
		files[name] = sum
	}
	if err := sc.Err(); err != nil {
		return nil, err
	}
	if len(files) == 0 {
		return nil, fmt.Errorf("%s is empty", update.ChecksumsFile)
	}
	return files, nil
}

func hashOf(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	h := sha256.New()
	if _, err := io.Copy(h, f); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}
