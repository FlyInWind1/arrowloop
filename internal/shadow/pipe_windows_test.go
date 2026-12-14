package shadow

import (
	"context"
	"errors"
	"io"
	"net"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
)

func currentSID(t *testing.T) string {
	t.Helper()
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		t.Fatal(err)
	}
	return user.User.Sid.String()
}

func TestTheHelperServesTheAppOverItsPipe(t *testing.T) {
	needsAdmin(t)
	wmi := fakeHelperWMI(t)
	sid := currentSID(t)
	pipe := "ArrowLoop-shadow-" + sid + "-test" + time.Now().Format("150405.000000")
	ledger := filepath.Join(t.TempDir(), "shadow-copies.json")
	done := make(chan error, 1)
	go func() { done <- RunHelper(pipe, sid, ledger) }()

	var c *Client
	deadline := time.Now().Add(5 * time.Second)
	for {
		conn, err := Dial(context.Background(), pipe)
		if err == nil {
			c = NewClient(conn)
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("the helper's pipe never opened: %v", err)
		}
		time.Sleep(10 * time.Millisecond)
	}
	if _, _, err := c.Take(context.Background(), "C:"); err != nil {
		t.Fatal(err)
	}
	if err := c.Close(); err != nil {
		t.Fatal(err)
	}
	if err := ended(t, done); err != nil {
		t.Errorf("the helper ended with %v", err)
	}
	if len(wmi.removed) != 1 {
		t.Errorf("removed %v on quitting, want the copy it held", wmi.removed)
	}
}

func TestTheHelperLeavesWhenTheAppNeverComes(t *testing.T) {
	needsAdmin(t)
	waited := helperWait
	t.Cleanup(func() { helperWait = waited })
	helperWait = 20 * time.Millisecond
	sid := currentSID(t)

	err := RunHelper("ArrowLoop-shadow-"+sid+"-alone", sid, filepath.Join(t.TempDir(), "shadow-copies.json"))
	if !errors.Is(err, errNobodyCame) {
		t.Errorf("got %v, want errNobodyCame", err)
	}
}

func TestTheHelperRefusesAPipeOrUserItCannotVouchFor(t *testing.T) {
	sid := currentSID(t)
	ledger := filepath.Join(t.TempDir(), "shadow-copies.json")
	for _, tc := range []struct{ pipe, client string }{
		{`..\..\ArrowLoop-shadow-x`, sid},
		{`ArrowLoop-shadow-x\..\lsass`, sid},
		{"some-other-pipe", sid},
		{"ArrowLoop-shadow-x", "Everyone"},
		{"ArrowLoop-shadow-x", "S-1-1-0"},
		{"ArrowLoop-shadow-x", "S-1-5-32-545"},
		{"ArrowLoop-shadow-x", sid + ")(A;;GA;;;WD"},
		{"ArrowLoop-shadow-x", ""},
	} {
		if err := RunHelper(tc.pipe, tc.client, ledger); err == nil || errors.Is(err, errNobodyCame) {
			t.Errorf("served pipe %q for %q: %v", tc.pipe, tc.client, err)
		}
	}
}

func TestAProcessBelowMediumIntegrityCannotOpenTheHelpersPipe(t *testing.T) {
	needsAdmin(t)
	sid := currentSID(t)
	pipe := "ArrowLoop-shadow-" + sid + "-label" + time.Now().Format("150405.000000")
	l, err := listen(pipe, sid)
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	go func() {
		if conn, err := l.Accept(); err == nil {
			conn.Close()
		}
	}()
	conn, err := Dial(context.Background(), pipe)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()

	sd, err := windows.GetSecurityInfo(handle(t, conn), windows.SE_KERNEL_OBJECT, windows.LABEL_SECURITY_INFORMATION)
	if err != nil {
		t.Fatal(err)
	}
	if got, want := sd.String(), "(ML;;NWNR;;;ME)"; !strings.HasSuffix(got, want) {
		t.Errorf("the pipe is labelled %s, want %s so it can be neither written nor read from below", got, want)
	}
}

func handle(t *testing.T, conn net.Conn) windows.Handle {
	t.Helper()
	f, ok := conn.(interface{ Fd() uintptr })
	if !ok {
		t.Fatalf("%T has no handle", conn)
	}
	return windows.Handle(f.Fd())
}

// Another account can open a pipe of the helper's name before the helper
// does, and that pipe belongs to the account.
func TestTheAppTalksOnlyToAPipeTheAdministratorsOwn(t *testing.T) {
	sid := currentSID(t)
	pipe := "ArrowLoop-shadow-" + sid + "-squat" + time.Now().Format("150405.000000")
	l, err := winio.ListenPipe(`\\.\pipe\`+pipe, &winio.PipeConfig{SecurityDescriptor: "O:" + sid + "D:P(A;;GA;;;WD)"})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	go func() {
		if conn, err := l.Accept(); err == nil {
			defer conn.Close()
			io.Copy(io.Discard, conn)
		}
	}()

	if conn, err := Dial(context.Background(), pipe); !errors.Is(err, errNotTheHelper) {
		if conn != nil {
			conn.Close()
		}
		t.Errorf("got %v, want errNotTheHelper", err)
	}
}
