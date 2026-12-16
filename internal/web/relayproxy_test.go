package web_test

import (
	"encoding/binary"
	"io"
	"net"
	"net/http"
	"strconv"
	"sync/atomic"
	"testing"
)

// socksProxy is a SOCKS5 proxy without a password that counts the
// connections it opens.
type socksProxy struct {
	addr   string
	dialed atomic.Int32
}

func newSOCKSProxy(t *testing.T) *socksProxy {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = ln.Close() })
	p := &socksProxy{addr: ln.Addr().String()}
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go p.serve(c)
		}
	}()
	return p
}

func (p *socksProxy) serve(c net.Conn) {
	defer func() { _ = c.Close() }()
	head := make([]byte, 2)
	if _, err := io.ReadFull(c, head); err != nil || head[0] != 5 {
		return
	}
	if _, err := io.ReadFull(c, make([]byte, head[1])); err != nil {
		return
	}
	if _, err := c.Write([]byte{5, 0}); err != nil {
		return
	}
	req := make([]byte, 4)
	if _, err := io.ReadFull(c, req); err != nil || req[1] != 1 {
		return
	}
	var host string
	switch req[3] {
	case 1, 4:
		ip := make(net.IP, map[byte]int{1: 4, 4: 16}[req[3]])
		if _, err := io.ReadFull(c, ip); err != nil {
			return
		}
		host = ip.String()
	case 3:
		n := make([]byte, 1)
		if _, err := io.ReadFull(c, n); err != nil {
			return
		}
		name := make([]byte, n[0])
		if _, err := io.ReadFull(c, name); err != nil {
			return
		}
		host = string(name)
	default:
		return
	}
	port := make([]byte, 2)
	if _, err := io.ReadFull(c, port); err != nil {
		return
	}
	target, err := net.Dial("tcp", net.JoinHostPort(host, strconv.Itoa(int(binary.BigEndian.Uint16(port)))))
	if err != nil {
		_, _ = c.Write([]byte{5, 5, 0, 1, 0, 0, 0, 0, 0, 0})
		return
	}
	defer func() { _ = target.Close() }()
	p.dialed.Add(1)
	if _, err := c.Write([]byte{5, 0, 0, 1, 0, 0, 0, 0, 0, 0}); err != nil {
		return
	}
	go func() { _, _ = io.Copy(target, c) }()
	_, _ = io.Copy(c, target)
}

func TestTheRelayProxyIsCheckedAndKept(t *testing.T) {
	a := newNode(t, testRelay(t))
	for _, bad := range []string{"http://127.0.0.1:9050", "socks5://", "socks5://127.0.0.1", "127.0.0.1:9050"} {
		if status, body := a.send(t, http.MethodPut, "/api/relay/config", `{"relayProxy":"`+bad+`"}`); status != http.StatusBadRequest {
			t.Errorf("the proxy %q = %d %s, want 400", bad, status, body)
		}
	}
	if v := a.saveRelay(t, `{"relayProxy":" socks5h://127.0.0.1:9050 "}`); v.RelayProxy != "socks5h://127.0.0.1:9050" {
		t.Errorf("a saved proxy reads back as %q", v.RelayProxy)
	}
	if v := a.saveRelay(t, `{"relayProxy":""}`); v.RelayProxy != "" {
		t.Errorf("an emptied proxy reads back as %q", v.RelayProxy)
	}
}

func TestAnOwnRelayIsReachedThroughTheProxy(t *testing.T) {
	proxy := newSOCKSProxy(t)
	a := newNode(t, testRelay(t))
	a.saveRelay(t, `{"relayProxy":"socks5://`+proxy.addr+`"}`)
	a.send(t, http.MethodPost, "/api/connect/activate", "{}")
	eventually(t, "a on the relay", func() bool { return a.relay(t).Connected })
	if proxy.dialed.Load() == 0 {
		t.Error("the relay was reached without the proxy")
	}
}
