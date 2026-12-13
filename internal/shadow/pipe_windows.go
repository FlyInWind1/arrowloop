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
	if !IsUser(client) {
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

// IsUser reports whether sid names a local, domain or Entra ID user account
// rather than a group such as Everyone, which the pipe must never admit.
func IsUser(sid string) bool {
	if !strings.HasPrefix(sid, "S-1-5-21-") && !strings.HasPrefix(sid, "S-1-12-1-") {
		return false
	}
	parsed, err := windows.StringToSid(sid)
	return err == nil && parsed.String() == sid
}

// listen opens the helper's pipe, owned by the administrators, to the system,
// the administrators and the one user, at medium integrity so a sandboxed process of that user can
// neither ask for copies nor use up the one connection the helper takes.
func listen(pipe, client string) (net.Listener, error) {
	sddl := "O:BAD:P(A;;GA;;;SY)(A;;GA;;;BA)(A;;GRGW;;;" + client + ")S:(ML;;NWNR;;;ME)"
	return winio.ListenPipe(`\\.\pipe\`+pipe, &winio.PipeConfig{SecurityDescriptor: sddl})
}

var errNotTheHelper = errors.New("the pipe belongs to an account without administrator rights, so it is not the helper's")

// Dial connects to a helper's pipe, and to nothing else: another account can
// open a pipe of that name first, but cannot give it to the administrators.
func Dial(ctx context.Context, pipe string) (net.Conn, error) {
	conn, err := winio.DialPipeContext(ctx, `\\.\pipe\`+pipe)
	if err != nil {
		return nil, err
	}
	if err := ownedByAdmins(conn); err != nil {
		conn.Close()
		return nil, err
	}
	return conn, nil
}

func ownedByAdmins(conn net.Conn) error {
	f, ok := conn.(interface{ Fd() uintptr })
	if !ok {
		return fmt.Errorf("%T is not a pipe", conn)
	}
	sd, err := windows.GetSecurityInfo(windows.Handle(f.Fd()), windows.SE_KERNEL_OBJECT, windows.OWNER_SECURITY_INFORMATION)
	if err != nil {
		return fmt.Errorf("read the owner of the helper's pipe: %w", err)
	}
	owner, _, err := sd.Owner()
	if err != nil {
		return fmt.Errorf("read the owner of the helper's pipe: %w", err)
	}
	if !owner.IsWellKnown(windows.WinBuiltinAdministratorsSid) && !owner.IsWellKnown(windows.WinLocalSystemSid) {
		return errNotTheHelper
	}
	return nil
}
