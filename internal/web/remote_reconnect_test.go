package web_test

import (
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/member"
	"github.com/junkerderprovinz/parleyport/kit/relay"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
)

// phoneConnection is one relay connection of a phone that goes by id, as its
// engine opens one after another when the network under it changes.
func phoneConnection(t *testing.T, url string, secret []byte, id member.Identity, serve relay.ProxyHandler) *relay.Client {
	t.Helper()
	c, err := relay.NewClient(relay.ClientOptions{
		URL:      url,
		Key:      pairing.Domain.GroupKey(secret),
		FrameKey: pairing.Domain.FrameKey(secret),
		Signing:  pairing.Domain.Signing(),
		Self:     relay.Announce{Name: "phone", Deployment: "phone"},
		Identity: &id,
		Serve:    serve,
	})
	if err != nil {
		t.Fatal(err)
	}
	c.Start()
	t.Cleanup(func() { _ = c.Close() })
	return c
}

// shownPage is how a member answers a window's request for its page.
func shownPage(context.Context, relay.ProxyCall) (int, []byte) {
	head, _ := json.Marshal(map[string]any{"status": http.StatusOK, "header": http.Header{"Content-Type": {"text/html"}}})
	return http.StatusOK, append(binary.BigEndian.AppendUint32(nil, uint32(len(head))), head...)
}

// A phone's old connection can stay on the relay after its network went, so
// the request for the window's page waits there until the phone dials again.
// The relay then tells the caller the phone reconnected, and the phone,
// answering at once on its new connection, has to open in the window.
func TestAWindowOpensOnAPhoneThatReconnectedWhileItsPageWasAskedFor(t *testing.T) {
	url := testRelay(t)
	laptop := newNode(t, url)
	laptop.send(t, http.MethodPut, "/api/connect", `{"name":"laptop"}`)
	laptop.send(t, http.MethodPost, "/api/connect/activate", "{}")
	secret := secretOf(t, laptop)
	id, err := member.NewIdentity(member.KindInstance)
	if err != nil {
		t.Fatal(err)
	}

	asked := make(chan struct{}, 1)
	stale := phoneConnection(t, url, secret, id, func(ctx context.Context, call relay.ProxyCall) (int, []byte) {
		if call.Path != "/api/remote/call" {
			return http.StatusNotFound, nil
		}
		select {
		case asked <- struct{}{}:
		default:
		}
		<-ctx.Done()
		return relay.StatusDrop, nil
	})
	var laptopID string
	eventually(t, "the laptop on the relay", func() bool {
		for _, s := range stale.Siblings() {
			if s.Name == "laptop" {
				laptopID = s.InstanceID
				return true
			}
		}
		return false
	})
	eventually(t, "the phone waiting for approval", func() bool {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		body, _, err := stale.Proxy(ctx, laptopID, http.MethodGet, "/api/group/hello", nil)
		if untrusted := (*relay.UntrustedAnswer)(nil); errors.As(err, &untrusted) {
			body = untrusted.Body
		}
		return strings.Contains(string(body), "memberPending")
	})
	if status, body := laptop.send(t, http.MethodPost, "/api/connect/devices/"+id.ID()+"/approve", "{}"); status != http.StatusNoContent {
		t.Fatalf("approve = %d %s", status, body)
	}

	type answer struct {
		status int
		body   string
	}
	opened := make(chan answer, 1)
	go func() {
		req, _ := http.NewRequest(http.MethodPost, laptop.srv.URL+"/api/remote/"+id.ID()+"/window", strings.NewReader("{}"))
		req.Header.Set("Content-Type", "application/json")
		req.Header.Set("Sec-Fetch-Site", "same-origin")
		resp, err := laptop.srv.Client().Do(req)
		if err != nil {
			opened <- answer{body: err.Error()}
			return
		}
		defer resp.Body.Close()
		body, _ := io.ReadAll(resp.Body)
		opened <- answer{resp.StatusCode, string(body)}
	}()
	select {
	case <-asked:
	case <-time.After(30 * time.Second):
		t.Fatal("the request for the window's page never reached the phone")
	}
	// A dead connection is noticed by the phone's keepalive, tens of seconds
	// on, so the new one comes well after the few seconds a call keeps
	// trying a member that is between two connections.
	time.Sleep(4 * time.Second)
	phoneConnection(t, url, secret, id, shownPage)
	eventually(t, "the old connection replaced by the new one", func() bool { return !stale.Connected() })
	// Closed before it dials again, or the two would keep taking each other's
	// place.
	_ = stale.Close()

	got := <-opened
	if got.status != http.StatusOK {
		t.Fatalf("opening a window on the phone that came back = %d %s, want it open", got.status, got.body)
	}
}
