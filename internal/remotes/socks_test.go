package remotes_test

import (
	"context"
	"encoding/binary"
	"io"
	"net"
	"strconv"
	"sync/atomic"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/remotes"
)

// socksProxy answers SOCKS5 CONNECT requests on a port of its own. It knows
// one name, which stands for the server at addr, as a Tor proxy knows an
// onion address the machine itself cannot resolve.
func socksProxy(t *testing.T, name, addr string) (string, *atomic.Int32) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	var used atomic.Int32
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				host, ok := socksRequest(c)
				if !ok || host != name {
					return
				}
				used.Add(1)
				server, err := net.Dial("tcp", addr)
				if err != nil {
					return
				}
				defer server.Close()
				_, _ = c.Write([]byte{5, 0, 0, 1, 0, 0, 0, 0, 0, 0})
				go func() { _, _ = io.Copy(server, c) }()
				_, _ = io.Copy(c, server)
			}()
		}
	}()
	return ln.Addr().String(), &used
}

// socksRequest reads a greeting without authentication and a CONNECT to a
// name, and returns the name and port asked for.
func socksRequest(c net.Conn) (string, bool) {
	head := make([]byte, 2)
	if _, err := io.ReadFull(c, head); err != nil || head[0] != 5 {
		return "", false
	}
	if _, err := io.ReadFull(c, make([]byte, head[1])); err != nil {
		return "", false
	}
	if _, err := c.Write([]byte{5, 0}); err != nil {
		return "", false
	}
	req := make([]byte, 5)
	if _, err := io.ReadFull(c, req); err != nil || req[1] != 1 || req[3] != 3 {
		return "", false
	}
	rest := make([]byte, int(req[4])+2)
	if _, err := io.ReadFull(c, rest); err != nil {
		return "", false
	}
	port := binary.BigEndian.Uint16(rest[len(rest)-2:])
	return net.JoinHostPort(string(rest[:len(rest)-2]), strconv.Itoa(int(port))), true
}

func TestAnSFTPTargetBehindASocksProxyIsReachedOnlyThroughIt(t *testing.T) {
	freshConfig(t)
	form, fingerprint := sftpServer(t)
	hidden := "box.onion:22"
	proxyAddr, used := socksProxy(t, hidden, net.JoinHostPort(form["host"], form["port"]))
	form["host"], form["port"] = "box.onion", "22"
	form["socks_proxy"] = proxyAddr

	if got := confirm(t, "", form); got.HostKey.Fingerprint != fingerprint {
		t.Fatalf("the test showed %s, want the server's %s", got.HostKey.Fingerprint, fingerprint)
	}
	if _, err := remotes.Try(context.Background(), "", "sftp", form); err != nil {
		t.Fatalf("try: %v", err)
	}
	if used.Load() == 0 {
		t.Fatal("the server was reached without the proxy")
	}
}
