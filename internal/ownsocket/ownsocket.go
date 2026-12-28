// Package ownsocket reaches the sockets the phone app opens for its engine.
package ownsocket

import (
	"net"
	"time"
)

// patience is how long the app gets to take a connection.
const patience = 5 * time.Second

// Dial connects to socket, and fails where another app serves it. The app's
// sockets have no file, so while it does not listen any app can take the name.
func Dial(socket string) (net.Conn, error) {
	conn, err := net.DialTimeout("unix", socket, patience)
	if err != nil {
		return nil, err
	}
	if err := checkOwner(conn.(*net.UnixConn)); err != nil {
		conn.Close()
		return nil, err
	}
	return conn, nil
}
