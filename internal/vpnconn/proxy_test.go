package vpnconn

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"testing"
	"time"
)

func TestTheProxyEndsARequestWhoseHeaderDoesNotEnd(t *testing.T) {
	px, err := startProxy(func(context.Context, string, string) (net.Conn, error) {
		return nil, errors.New("no tunnel")
	})
	if err != nil {
		t.Fatal(err)
	}
	defer px.close()
	c, err := net.Dial("tcp", px.ln.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()

	_ = c.SetDeadline(time.Now().Add(10 * time.Second))
	line := append([]byte("X: "), bytes.Repeat([]byte("a"), 1<<10)...)
	line = append(line, "\r\n"...)
	_, err = c.Write([]byte("CONNECT nas:22 HTTP/1.1\r\n"))
	for sent := 0; err == nil; sent += len(line) {
		if sent > 16<<20 {
			t.Fatal("the proxy took 16 MB of header")
		}
		_, err = c.Write(line)
	}
	var timeout net.Error
	if errors.As(err, &timeout) && timeout.Timeout() {
		t.Fatal("the proxy stopped reading and kept the connection")
	}
}

func TestTheProxyCarriesABodyLargerThanAHeaderMayBe(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		_, _ = w.Write(body)
	}))
	defer srv.Close()
	px, err := startProxy((&net.Dialer{}).DialContext)
	if err != nil {
		t.Fatal(err)
	}
	defer px.close()
	through, err := url.Parse(px.URL())
	if err != nil {
		t.Fatal(err)
	}
	client := &http.Client{Transport: &http.Transport{Proxy: http.ProxyURL(through)}}
	defer client.CloseIdleConnections()
	body := bytes.Repeat([]byte("a"), 4*headerLimit)
	for range 2 {
		resp, err := client.Post(srv.URL, "text/plain", bytes.NewReader(body))
		if err != nil {
			t.Fatal(err)
		}
		got, err := io.ReadAll(resp.Body)
		resp.Body.Close()
		if err != nil || !bytes.Equal(got, body) {
			t.Fatalf("%d bytes came back, %v, want %d", len(got), err, len(body))
		}
	}
}
