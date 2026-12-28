//go:build !linux

package ownsocket

import "net"

// checkOwner has nothing to check off the phone, where nothing names a socket.
func checkOwner(*net.UnixConn) error { return nil }
