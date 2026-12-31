package update

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"encoding/base64"
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

var (
	testKey  = ed25519.NewKeyFromSeed(bytes.Repeat([]byte{1}, ed25519.SeedSize))
	otherKey = ed25519.NewKeyFromSeed(bytes.Repeat([]byte{2}, ed25519.SeedSize))
)

func publicKey(key ed25519.PrivateKey) string {
	return base64.StdEncoding.EncodeToString(key.Public().(ed25519.PublicKey))
}

// signatures is the SignatureFile of a release of owner/prog.
func signatures(version string, sums []byte, by ...ed25519.PrivateKey) []byte {
	var b strings.Builder
	for _, key := range by {
		b.WriteString(base64.StdEncoding.EncodeToString(ed25519.Sign(key, SignedMessage("owner/prog", version, sums))) + "\n")
	}
	return []byte(b.String())
}

// without takes a file out of the release.
func (r fakeRelease) without(name string) fakeRelease {
	delete(r.files, name)
	return r
}

// with puts data into the release under name and leaves its list and
// signature as they are.
func (r fakeRelease) with(name string, data []byte) fakeRelease {
	r.files[name] = data
	return r
}

func TestFetchTakesOnlyASignedRelease(t *testing.T) {
	signed := func() fakeRelease { return release("v1.4.0").withSums(keep) }
	older := release("v1.3.5").withSums(keep)
	cases := []struct {
		name string
		rel  fakeRelease
		keys []string
		ok   bool
	}{
		{name: "signed", rel: signed(), ok: true},
		{name: "signed with the second known key", rel: signed().signedAs("v1.4.0", otherKey), keys: []string{publicKey(testKey), publicKey(otherKey)}, ok: true},
		{name: "signed with two keys, the second one known", rel: signed().signedAs("v1.4.0", otherKey, testKey), ok: true},
		{name: "a line of another kind before the signature", rel: signed().with(SignatureFile, append([]byte("# a comment\r\n\n"), signed().files[SignatureFile]...)), ok: true},
		{name: "no signature", rel: signed().without(SignatureFile)},
		{name: "an empty signature", rel: signed().with(SignatureFile, nil)},
		{name: "signed with an unknown key", rel: signed().signedAs("v1.4.0", otherKey)},
		{name: "signed for another version", rel: signed().signedAs("v1.3.5", testKey)},
		{name: "everything from an older release", rel: fakeRelease{tag: "v1.4.0", files: older.files}},
		{name: "list and signature from an older release", rel: signed().with(ChecksumsFile, older.files[ChecksumsFile]).with(SignatureFile, older.files[SignatureFile])},
		{name: "list changed after signing", rel: signed().with(ChecksumsFile, append(signed().files[ChecksumsFile], "00  extra\n"...))},
		{name: "no known key", rel: signed(), keys: []string{}},
		{name: "a known key that is none", rel: signed(), keys: []string{"", "c2hvcnQ="}},
	}
	for _, c := range cases {
		for _, limited := range []bool{false, true} {
			name := c.name + " through the API"
			if limited {
				name = c.name + " through the website"
			}
			t.Run(name, func(t *testing.T) {
				u := newUpdater(t, serveLimited(t, c.rel, limited), "v1.3.0")
				if c.keys != nil {
					u.Keys = c.keys
				}
				downloading := false
				u.Progress = func(int64, int64) { downloading = true }
				rel, err := u.Check(context.Background())
				if err != nil || rel == nil {
					t.Fatalf("check: %+v, %v", rel, err)
				}
				verified := u.Verify(context.Background(), rel)
				_, err = u.Fetch(context.Background(), rel)
				if c.ok {
					if verified != nil || err != nil {
						t.Fatalf("verify: %v, fetch: %v", verified, err)
					}
					return
				}
				if !errors.Is(verified, ErrSignature) || !errors.Is(err, ErrSignature) {
					t.Errorf("verify: %v, fetch: %v; want ErrSignature from both", verified, err)
				}
				if downloading {
					t.Error("downloaded the program of a release it refuses")
				}
				if got := dirEntries(t, filepath.Dir(u.Path)); len(got) != 1 {
					t.Errorf("left %v behind", got)
				}
			})
		}
	}
}

// Each of these has a signature that holds, so it is the signed list that
// gives the file away.
func TestFetchHoldsTheFileAgainstTheSignedList(t *testing.T) {
	for name, rel := range map[string]fakeRelease{
		"another program":             release("v1.4.0").withSums(keep).with(assetName, []byte("other program")),
		"the program of an older one": release("v1.4.0").withSums(keep).with(assetName, release("v1.3.5").files[assetName]),
		"a file the list leaves out":  release("v1.4.0").withSums(func(s string) string { return strings.Replace(s, assetName, "prog-other-asset", 1) }),
	} {
		t.Run(name, func(t *testing.T) {
			u := newUpdater(t, serve(t, rel), "v1.3.0")
			got, err := u.Check(context.Background())
			if err != nil || got == nil {
				t.Fatalf("check: %+v, %v", got, err)
			}
			if err := u.Verify(context.Background(), got); err != nil {
				t.Fatalf("verify: %v", err)
			}
			if _, err := u.Fetch(context.Background(), got); err == nil {
				t.Error("took a file the signed list does not name")
			}
		})
	}
}

func TestASignatureHoldsForItsRepositoryAlone(t *testing.T) {
	sums := []byte("00  prog\n")
	sig := signatures("1.4.0", sums, testKey)
	keys := []string{publicKey(testKey)}
	if err := VerifySignature(keys, "owner/prog", "1.4.0", sums, sig); err != nil {
		t.Error(err)
	}
	if err := VerifySignature(keys, "owner/other", "1.4.0", sums, sig); !errors.Is(err, ErrSignature) {
		t.Errorf("got %v for another repository, want ErrSignature", err)
	}
}

func TestTheAppKnowsAReleaseKey(t *testing.T) {
	if len(ReleaseKeys) == 0 {
		t.Error("ReleaseKeys is empty, so the app would refuse every update")
	}
	for _, key := range ReleaseKeys {
		if _, err := ParseKey(key); err != nil {
			t.Error(err)
		}
	}
}
