package daemon

import (
	"context"
	"fmt"
	"net"
	"sync/atomic"
	"testing"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config/obscure"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
)

// deafHost takes every connection and never says a word, like a NAS whose
// port a router still forwards while the box itself hangs. It returns the
// remote that reaches it and the number of connections it has taken.
func deafHost(t *testing.T) (string, *atomic.Int32) {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("listen: %v", err)
	}
	t.Cleanup(func() { ln.Close() })
	var taken atomic.Int32
	go func() {
		for {
			conn, err := ln.Accept()
			if err != nil {
				return
			}
			taken.Add(1)
			t.Cleanup(func() { conn.Close() })
		}
	}()
	port := ln.Addr().(*net.TCPAddr).Port
	return fmt.Sprintf(":sftp,host=127.0.0.1,port=%d,user=someone,pass=%s:/photos", port, obscure.MustObscure("secret")), &taken
}

// shortTimeouts makes rclone give up on a silent connection within wait, for
// the length of the test.
func shortTimeouts(t *testing.T, wait time.Duration) {
	t.Helper()
	ci := rclonefs.GetConfig(context.Background())
	connect, idle := ci.ConnectTimeout, ci.Timeout
	ci.ConnectTimeout, ci.Timeout = rclonefs.Duration(wait), rclonefs.Duration(wait)
	t.Cleanup(func() { ci.ConnectTimeout, ci.Timeout = connect, idle })
}

// A server that never answers costs a run about one connect timeout, from the
// space check through to the listing, and the run counts as held.
func TestARunAgainstAServerThatNeverAnswersEndsWithinAboutOneConnectTimeout(t *testing.T) {
	const wait = 300 * time.Millisecond
	shortTimeouts(t, wait)
	remote, taken := deafHost(t)
	r := dueTo(t, remote)

	began := time.Now()
	due := r.RunDue(context.Background())
	took := time.Since(began)

	if len(due.Jobs) != 1 {
		t.Fatalf("wake-up %+v, want the one job tried", due)
	}
	if f := failure.OfError(due.Jobs[0].Err); f == nil || f.Code != failure.Unreachable {
		t.Errorf("run ended with %v, want a server out of reach", due.Jobs[0].Err)
	}
	if took > 8*wait {
		t.Errorf("the run took %s and %d connections, want about one connect timeout of %s", took, taken.Load(), wait)
	}
}

// A run started by hand has no space check before it, and opening the side
// alone must not wait out every one of rclone's tries.
func TestARunByHandAgainstAServerThatNeverAnswersEndsWithinAboutOneConnectTimeout(t *testing.T) {
	const wait = 300 * time.Millisecond
	shortTimeouts(t, wait)
	remote, taken := deafHost(t)
	r := dueTo(t, remote)

	began := time.Now()
	_, err := r.Run(context.Background(), r.config().Jobs[0].Key())
	took := time.Since(began)

	if f := failure.OfError(err); f == nil || f.Code != failure.Unreachable {
		t.Errorf("run ended with %v, want a server out of reach", err)
	}
	if took > 8*wait {
		t.Errorf("the run took %s and %d connections, want about one connect timeout of %s", took, taken.Load(), wait)
	}
}
