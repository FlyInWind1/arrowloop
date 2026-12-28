package ownsocket

import (
	"fmt"
	"net"
	"os"
	"testing"
)

func TestASocketAnotherAppServesIsRefused(t *testing.T) {
	socket := fmt.Sprintf("@arrowloop-test-%d", os.Getpid())
	ln, err := net.Listen("unix", socket)
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	conn, err := Dial(socket)
	if err != nil {
		t.Fatalf("the app's own socket: %v", err)
	}
	conn.Close()

	own++
	defer func() { own-- }()
	if conn, err := Dial(socket); err == nil {
		conn.Close()
		t.Error("another account's socket was taken for the app's")
	}
}
