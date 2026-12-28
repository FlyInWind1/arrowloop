package certpin

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"crypto/x509/pkix"
	"errors"
	"math/big"
	"net"
	"os"
	"strings"
	"testing"
	"time"
)

func authority(t *testing.T) (*x509.Certificate, *ecdsa.PrivateKey) {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber:          big.NewInt(1),
		Subject:               pkix.Name{CommonName: "Heimnetz CA"},
		NotBefore:             time.Now().Add(-time.Hour),
		NotAfter:              time.Now().Add(time.Hour),
		IsCA:                  true,
		BasicConstraintsValid: true,
		KeyUsage:              x509.KeyUsageCertSign,
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, tmpl, &key.PublicKey, key)
	if err != nil {
		t.Fatal(err)
	}
	ca, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	return ca, key
}

func issued(t *testing.T, ca *x509.Certificate, caKey *ecdsa.PrivateKey, host string) *x509.Certificate {
	t.Helper()
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	tmpl := &x509.Certificate{
		SerialNumber: big.NewInt(2),
		DNSNames:     []string{host},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().Add(time.Hour),
		KeyUsage:     x509.KeyUsageDigitalSignature,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
	}
	der, err := x509.CreateCertificate(rand.Reader, tmpl, ca, &key.PublicKey, caKey)
	if err != nil {
		t.Fatal(err)
	}
	c, err := x509.ParseCertificate(der)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func TestARefusalSaysWhetherAnAuthorityVouchesForTheCertificate(t *testing.T) {
	ca, caKey := authority(t)
	trustedRoots = x509.NewCertPool()
	trustedRoots.AddCert(ca)
	t.Cleanup(func() { trustedRoots = nil })
	vouched := issued(t, ca, caKey, "dav.lan")
	own := selfSigned(t, &x509.Certificate{DNSNames: []string{"dav.lan"}})

	for name, tc := range map[string]struct {
		host string
		leaf *x509.Certificate
		want bool
	}{
		"for this host":    {"dav.lan", vouched, true},
		"for another host": {"files.lan", vouched, false},
		"not at all":       {"dav.lan", own, false},
	} {
		err := (&session{pin: "AA"}).verify(tc.host, []*x509.Certificate{tc.leaf})
		if refused, ok := Find(errors.New(err.Error())); !ok || refused.Vouched != tc.want {
			t.Errorf("%s: the refusal reads %+v", name, refused)
		}
	}
}

func TestVerifyPassesThePinAndNothingElse(t *testing.T) {
	ca, caKey := authority(t)
	vouched := issued(t, ca, caKey, "dav.lan")
	own := selfSigned(t, &x509.Certificate{DNSNames: []string{"dav.lan"}})
	other := selfSigned(t, &x509.Certificate{DNSNames: []string{"dav.lan"}})

	for _, tc := range []struct {
		name string
		leaf *x509.Certificate
		pin  string
		pass bool
	}{
		{"a self-signed certificate passes with its own fingerprint", own, Fingerprint(own.Raw), true},
		{"so does one from an authority", vouched, Fingerprint(vouched.Raw), true},
		{"the pin is matched however it was typed", own, "  " + strings.ToLower(strings.ReplaceAll(Fingerprint(own.Raw), ":", "")), true},
		{"another certificate's fingerprint is refused", own, Fingerprint(other.Raw), false},
		{"a certificate from an authority is refused in place of the pinned one", vouched, Fingerprint(own.Raw), false},
		{"an empty pin matches nothing", own, "::", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			err := (&session{pin: tc.pin}).verify("dav.lan", []*x509.Certificate{tc.leaf})
			if tc.pass {
				if err != nil {
					t.Fatalf("refused: %v", err)
				}
				return
			}
			var refused *Untrusted
			if !errors.As(err, &refused) {
				t.Fatalf("got %v, want an *Untrusted", err)
			}
			if want := Fingerprint(tc.leaf.Raw); refused.Fingerprint != want {
				t.Fatalf("refusal names %s, want the leaf %s", refused.Fingerprint, want)
			}
		})
	}
}

func TestTheRelayEndsARequestWhoseHeaderDoesNotEnd(t *testing.T) {
	r, err := start()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Remove(r.caFile) })
	c, err := net.Dial("tcp", r.addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	_ = c.SetDeadline(time.Now().Add(10 * time.Second))
	line := []byte("X: " + strings.Repeat("a", 1<<10) + "\r\n")
	_, err = c.Write([]byte("CONNECT nas:443 HTTP/1.1\r\n"))
	for sent := 0; err == nil; sent += len(line) {
		if sent > 16<<20 {
			t.Fatal("the relay took 16 MB of header")
		}
		_, err = c.Write(line)
	}
	var timeout net.Error
	if errors.As(err, &timeout) && timeout.Timeout() {
		t.Fatal("the relay stopped reading and kept the connection")
	}
}
