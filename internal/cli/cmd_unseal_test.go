package cli

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// sealedInstall is an install with a password whose configuration is sealed,
// seen from the machine it runs on.
func sealedInstall(t *testing.T, body string) (o Options, out *bytes.Buffer) {
	t.Helper()
	t.Cleanup(func() { sealed.Use(nil, false) })
	out = &bytes.Buffer{}
	o = Options{Config: filepath.Join(t.TempDir(), "arrowloop.json"), Stdout: out, Stderr: &bytes.Buffer{}, KeyStore: on(1)}
	box, err := o.openBox(o.Config)
	if err != nil {
		t.Fatal(err)
	}
	if err := box.SetPassword("owner", "open sesame"); err != nil {
		t.Fatal(err)
	}
	sealed.Use(box.Key(), true)
	if err := sealed.WriteFile(o.Config, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	sealed.Use(nil, false)
	return o, out
}

// typed puts text on the standard input.
func typed(t *testing.T, text string) {
	t.Helper()
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.WriteString(text); err != nil {
		t.Fatal(err)
	}
	w.Close()
	was := os.Stdin
	os.Stdin = r
	t.Cleanup(func() {
		os.Stdin = was
		r.Close()
	})
}

func TestUnsealPrintsTheConfigurationAndLeavesTheFileSealed(t *testing.T) {
	const body = `{"jobs":[],"bwlimit":"1M"}`
	o, out := sealedInstall(t, body)
	if err := o.cmdUnseal(nil); err != nil {
		t.Fatal(err)
	}
	if out.String() != body {
		t.Errorf("printed %q", out)
	}
	raw, err := os.ReadFile(o.Config)
	if err != nil {
		t.Fatal(err)
	}
	if !security.IsSealed(raw) {
		t.Error("the file on disk is in clear")
	}
}

func TestUnsealAsksForThePasswordOnAnotherMachine(t *testing.T) {
	o, out := sealedInstall(t, `{"jobs":[]}`)
	o.KeyStore = on(2)

	typed(t, "open barley\n")
	if err := o.cmdUnseal(nil); err == nil || !strings.Contains(err.Error(), "neither") || out.Len() > 0 {
		t.Fatalf("a wrong password gave %v and printed %q", err, out)
	}
	typed(t, "open sesame\n")
	if err := o.cmdUnseal(nil); err != nil {
		t.Fatal(err)
	}
	if out.String() != `{"jobs":[]}` {
		t.Errorf("printed %q", out)
	}
}

func TestUnsealPrintsNoDatabase(t *testing.T) {
	o, out := sealedInstall(t, `{"jobs":[]}`)
	err := o.cmdUnseal([]string{filepath.Join(filepath.Dir(o.Config), "history.db")})
	if err == nil || !strings.Contains(err.Error(), "database") || out.Len() > 0 {
		t.Errorf("a database gave %v and printed %q", err, out)
	}
}
