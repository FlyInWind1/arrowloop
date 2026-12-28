package ownsocket

import (
	"fmt"
	"net"
	"os"

	"golang.org/x/sys/unix"
)

// own is the account the app runs as, which its engine shares.
var own = os.Getuid()

func checkOwner(conn *net.UnixConn) error {
	raw, err := conn.SyscallConn()
	if err != nil {
		return err
	}
	var cred *unix.Ucred
	var credErr error
	if err := raw.Control(func(fd uintptr) {
		cred, credErr = unix.GetsockoptUcred(int(fd), unix.SOL_SOCKET, unix.SO_PEERCRED)
	}); err != nil {
		return err
	}
	if credErr != nil {
		return fmt.Errorf("ask who serves %s: %w", conn.RemoteAddr(), credErr)
	}
	if int(cred.Uid) != own {
		return fmt.Errorf("%s is served by another app", conn.RemoteAddr())
	}
	return nil
}
