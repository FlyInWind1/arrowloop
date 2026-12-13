package shadow

import (
	"context"
	"errors"
	"fmt"
	"net"
	"regexp"
	"strings"
	"time"

	"github.com/Microsoft/go-winio"
	"golang.org/x/sys/windows"
)

// PipePrefix starts the name of every pipe a helper listens on.
const PipePrefix = "ArrowLoop-shadow-"

// pipeName is what a helper's pipe may be called: the prefix and letters,
// digits and dashes, so no name reaches outside the pipe namespace.
var pipeName = regexp.MustCompile(`^` + PipePrefix + `[A-Za-z0-9.-]{1,120}$`)

// helperWait is how long a helper waits for the app to connect.
var helperWait = 2 * time.Minute

// helperIdle is how long a helper that holds no copy waits for a request.
const helperIdle = 10 * time.Minute

var errNobodyCame = errors.New("the app never connected to the helper")

// RunHelper is the elevated helper: it listens on the named pipe, which only
// the user with the given SID may open, serves the first app that connects
// and returns once that app is done. The ledger is the helper's own, and the
// copies a helper that was killed left in it are removed first.
func RunHelper(pipe, client, ledger string) error {
	if !pipeName.MatchString(pipe) {
		return fmt.Errorf("%q is not a pipe the helper listens on", pipe)
	}
	if !isUser(client) {
		return fmt.Errorf("%q is not the SID of a user account", client)
	}
	ctx := context.Background()
	if err := Sweep(ctx, ledger); err != nil {
		return err
	}
	l, err := listen(pipe, client)
	if err != nil {
		return err
	}
	accepted := make(chan net.Conn, 1)
	go func() {
		if conn, err := l.Accept(); err == nil {
			accepted <- conn
		}
		close(accepted)
	}()
	timer := time.NewTimer(helperWait)
	defer timer.Stop()
	select {
	case conn, ok := <-accepted:
		l.Close()
		if !ok {
			return errNobodyCame
		}
		return Serve(ctx, conn, ledger, helperIdle)
	case <-timer.C:
		l.Close()
		return errNobodyCame
	}
}

// isUser reports whether sid names a local, domain or Entra ID user account
// rather than a group such as Everyone, which the pipe must never admit.
func isUser(sid string) bool {
	if !strings.HasPrefix(sid, "S-1-5-21-") && !strings.HasPrefix(sid, "S-1-12-1-") {
		return false
	}
	parsed, err := windows.StringToSid(sid)
	return err == nil && parsed.String() == sid
}

// listen opens the helper's pipe to the system, the administrators and the
// one user, at medium integrity so a sandboxed process of that user stays out.
func listen(pipe, client string) (net.Listener, error) {
	sddl := "D:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;" + client + ")S:(ML;;NW;;;ME)"
	return winio.ListenPipe(`\\.\pipe\`+pipe, &winio.PipeConfig{SecurityDescriptor: sddl})
}

// Dial connects to a helper's pipe.
func Dial(ctx context.Context, pipe string) (net.Conn, error) {
	return winio.DialPipeContext(ctx, `\\.\pipe\`+pipe)
}
