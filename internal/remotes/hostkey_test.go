package remotes_test

import (
	"context"
	"crypto/rand"
	"io"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"

	"github.com/pkg/sftp"
	_ "github.com/rclone/rclone/backend/alias"
	_ "github.com/rclone/rclone/backend/sftp"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configfile"
	"golang.org/x/crypto/ssh"

	"github.com/junkerderprovinz/arrowloop/internal/appdata"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
)

// sftpServer answers on a port of its own with a host key of its own, and
// returns the form of a target that reaches it and that key's fingerprint.
func sftpServer(t *testing.T) (map[string]string, string) {
	t.Helper()
	return sftpServerAt(t, "127.0.0.1")
}

func sftpServerAt(t *testing.T, ip string) (map[string]string, string) {
	t.Helper()
	seed := make([]byte, 32)
	if _, err := rand.Read(seed); err != nil {
		t.Fatal(err)
	}
	ln, err := net.Listen("tcp", net.JoinHostPort(ip, "0"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() { _ = appdata.ServeSFTP(ln, "letmein", seed, sftp.InMemHandler()) }()

	pub, err := appdata.PublicKey(seed)
	if err != nil {
		t.Fatal(err)
	}
	return map[string]string{
		"host": ip,
		"port": strconv.Itoa(ln.Addr().(*net.TCPAddr).Port),
		"user": appdata.User,
		"pass": "letmein",
		// The in-memory server has no shell to work out hashes with.
		"shell_type": "none", "md5sum_command": "none", "sha1sum_command": "none",
	}, ssh.FingerprintSHA256(pub)
}

func freshConfig(t *testing.T) {
	t.Helper()
	path := filepath.Join(t.TempDir(), "rclone.conf")
	if err := os.WriteFile(path, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if err := config.SetConfigPath(path); err != nil {
		t.Fatal(err)
	}
	configfile.Install()
}

func savedPin(name string) string {
	pin, _ := config.LoadedData().GetValue(name, "host_keys")
	return pin
}

// confirm tests form and takes the server's key into it, as somebody does who
// recognizes the server.
func confirm(t *testing.T, name string, form map[string]string) remotes.Tried {
	t.Helper()
	got, err := remotes.Try(context.Background(), name, "sftp", form)
	if err != nil {
		t.Fatalf("the first test: %v", err)
	}
	if !got.Unconfirmed || got.HostKey == nil {
		t.Fatalf("the first test answered %+v, want the key to confirm", got)
	}
	form["host_keys"] = got.HostKey.Pin
	return got
}

func TestATestSignsInOnlyOnceTheServersKeyIsConfirmed(t *testing.T) {
	freshConfig(t)
	form, fingerprint := sftpServer(t)
	form["pass"] = "mistyped"
	if got := confirm(t, "", form); got.HostKey.Fingerprint != fingerprint {
		t.Fatalf("the test showed %s, want the server's %s", got.HostKey.Fingerprint, fingerprint)
	}

	if _, err := remotes.Try(context.Background(), "", "sftp", form); err == nil {
		t.Fatal("the confirmed test passed with a wrong password")
	}
	form["pass"] = "letmein"
	got, err := remotes.Try(context.Background(), "", "sftp", form)
	if err != nil {
		t.Fatalf("try: %v", err)
	}
	if got.Unconfirmed || got.HostKey == nil || got.HostKey.Fingerprint != fingerprint {
		t.Fatalf("the confirmed test answered %+v, want the server held to %s", got, fingerprint)
	}
	if err := remotes.Save("box", "sftp", form); err != nil {
		t.Fatal(err)
	}
	if savedPin("box") != got.HostKey.Pin {
		t.Errorf("the saved target is pinned to %q, want the confirmed key", savedPin("box"))
	}
}

// The form of a saved target carries its pin along, which belongs to the
// server the target named before.
func TestATargetMovedToAnotherServerIsPinnedToThatServersKey(t *testing.T) {
	freshConfig(t)
	form, _ := sftpServer(t)
	confirm(t, "", form)
	if err := remotes.Save("box", "sftp", form); err != nil {
		t.Fatal(err)
	}

	moved, fingerprint := sftpServer(t)
	moved["host_keys"] = savedPin("box")
	got := confirm(t, "box", moved)
	if got.HostKey.Fingerprint != fingerprint {
		t.Fatalf("the test showed %s, want the new server's %s", got.HostKey.Fingerprint, fingerprint)
	}
	if err := remotes.Save("box", "sftp", moved); err != nil {
		t.Fatal(err)
	}
	if savedPin("box") != got.HostKey.Pin {
		t.Errorf("the moved target is pinned to %q, want the key the test showed", savedPin("box"))
	}
}

// Networks such as Yggdrasil give a machine only an IPv6 address.
func TestAServerAtAnIPv6AddressIsReached(t *testing.T) {
	freshConfig(t)
	form, fingerprint := sftpServerAt(t, "::1")
	settings, _, err := remotes.Setup(context.Background(), "sftp", form)
	if err != nil {
		t.Fatal(err)
	}
	if err := remotes.Save("box", "sftp", settings); err != nil {
		t.Fatal(err)
	}
	if err := remotes.Check(context.Background(), "box"); err != nil {
		t.Fatalf("check: %v", err)
	}
	if got := confirm(t, "", form); got.HostKey.Fingerprint != fingerprint {
		t.Fatalf("the test showed %s, want the server's %s", got.HostKey.Fingerprint, fingerprint)
	}
	if _, err := remotes.Try(context.Background(), "", "sftp", form); err != nil {
		t.Fatalf("try: %v", err)
	}
}

// A target saved before pinning, or without a test, is pinned the first time
// it is checked.
func TestASavedTargetIsPinnedAtItsFirstCheck(t *testing.T) {
	freshConfig(t)
	form, _ := sftpServer(t)
	if err := remotes.Save("box", "sftp", form); err != nil {
		t.Fatal(err)
	}
	if err := remotes.Check(context.Background(), "box"); err != nil {
		t.Fatalf("check: %v", err)
	}
	if savedPin("box") == "" {
		t.Fatal("the target was checked without being pinned")
	}
}

func TestAServerWithAnotherKeyIsRefused(t *testing.T) {
	freshConfig(t)
	form, _ := sftpServer(t)
	if err := remotes.Save("box", "sftp", form); err != nil {
		t.Fatal(err)
	}
	if err := remotes.Check(context.Background(), "box"); err != nil {
		t.Fatalf("check: %v", err)
	}

	// Another server where the pinned one was.
	other, _ := sftpServer(t)
	config.LoadedData().SetValue("box", "port", other["port"])

	err := remotes.Check(context.Background(), "box")
	if err == nil || !strings.Contains(err.Error(), "empty host_keys") {
		t.Fatalf("a server with another key answered %v, want a refusal that says what to do", err)
	}
}

func TestEveryWayIntoASavedTargetPinsItsServer(t *testing.T) {
	ctx := context.Background()
	for name, open := range map[string]func() error{
		"a run": func() error {
			_, err := rclonefs.NewFs(ctx, "box:")
			return err
		},
		"a listing": func() error {
			_, err := remotes.Folders(ctx, "box", "")
			return err
		},
		"its room": func() error {
			// This server has no shell to ask, which is known once signed in.
			if _, err := remotes.About(ctx, "box"); err != nil && !strings.Contains(err.Error(), "shell type") {
				return err
			}
			return nil
		},
		"a target on top": func() error { return remotes.Check(ctx, "top") },
	} {
		t.Run(name, func(t *testing.T) {
			freshConfig(t)
			form, _ := sftpServer(t)
			if err := remotes.Save("box", "sftp", form); err != nil {
				t.Fatal(err)
			}
			if err := remotes.Save("top", "alias", map[string]string{"remote": "box:"}); err != nil {
				t.Fatal(err)
			}
			if err := open(); err != nil {
				t.Fatal(err)
			}
			if savedPin("box") == "" {
				t.Fatal("the server was reached without its key being kept")
			}

			other, _ := sftpServer(t)
			config.LoadedData().SetValue("box", "port", other["port"])
			if err := open(); err == nil || !strings.Contains(err.Error(), "host key") {
				t.Errorf("a server with another key answered %v", err)
			}
		})
	}
}

func TestATargetThatSaysHowToCheckItsServerIsNotPinned(t *testing.T) {
	freshConfig(t)
	form, _ := sftpServer(t)
	form["known_hosts_file"] = "none"
	if err := remotes.Save("box", "sftp", form); err != nil {
		t.Fatal(err)
	}
	if _, err := rclonefs.NewFs(context.Background(), "box:"); err != nil {
		t.Fatal(err)
	}
	if pin := savedPin("box"); pin != "" {
		t.Errorf("the target was pinned to %s", pin)
	}
}

// heldServer is an address whose first caller is held until answer is called
// and then reaches late. Everybody after it reaches prompt.
func heldServer(t *testing.T, prompt, late string) (port string, called <-chan struct{}, answer func()) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	first, release := make(chan struct{}), make(chan struct{})
	answer = sync.OnceFunc(func() { close(release) })
	t.Cleanup(answer)
	carry := func(in net.Conn, port string) {
		defer in.Close()
		out, err := net.Dial("tcp", net.JoinHostPort("127.0.0.1", port))
		if err != nil {
			return
		}
		defer out.Close()
		go func() { _, _ = io.Copy(out, in); out.Close() }()
		_, _ = io.Copy(in, out)
	}
	go func() {
		held, err := ln.Accept()
		if err != nil {
			return
		}
		close(first)
		go func() { <-release; carry(held, late) }()
		for {
			in, err := ln.Accept()
			if err != nil {
				return
			}
			go carry(in, prompt)
		}
	}()
	return strconv.Itoa(ln.Addr().(*net.TCPAddr).Port), first, answer
}

func TestAKeyReadBeforeTheSaveDoesNotReplaceTheOneThatWasCompared(t *testing.T) {
	freshConfig(t)
	form, fingerprint := sftpServer(t)
	other, _ := sftpServer(t)
	port, called, answer := heldServer(t, form["port"], other["port"])
	form["port"] = port
	if err := remotes.Save("box", "sftp", form); err != nil {
		t.Fatal(err)
	}
	checked := make(chan error, 1)
	go func() { checked <- remotes.Check(context.Background(), "box") }()
	<-called

	got := confirm(t, "box", form)
	if got.HostKey.Fingerprint != fingerprint {
		t.Fatalf("the test showed %s, want %s", got.HostKey.Fingerprint, fingerprint)
	}
	if err := remotes.Save("box", "sftp", form); err != nil {
		t.Fatal(err)
	}
	answer()
	if err := <-checked; err != nil {
		t.Errorf("the check that waited: %v", err)
	}
	if savedPin("box") != got.HostKey.Pin {
		t.Errorf("the target is pinned to %q, want the key the test showed", savedPin("box"))
	}
}

func TestATargetDeletedDuringItsFirstCheckStaysDeleted(t *testing.T) {
	freshConfig(t)
	form, _ := sftpServer(t)
	port, called, answer := heldServer(t, form["port"], form["port"])
	form["port"] = port
	if err := remotes.Save("box", "sftp", form); err != nil {
		t.Fatal(err)
	}
	checked := make(chan error, 1)
	go func() { checked <- remotes.Check(context.Background(), "box") }()
	<-called
	if err := remotes.Delete("box"); err != nil {
		t.Fatal(err)
	}
	answer()
	if err := <-checked; err == nil {
		t.Error("the check of a deleted target passed")
	}
	if config.LoadedData().HasSection("box") {
		t.Error("the check brought the target back")
	}
}
