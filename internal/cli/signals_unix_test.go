//go:build unix

package cli

import (
	"io"
	"os"
	"os/exec"
	"os/signal"
	"syscall"
	"testing"
	"time"

	"github.com/rclone/rclone/lib/atexit"
)

// rclone hooks its own exit onto the signals the first time a copy registers
// a cleanup, and that exit would end the program before a stopped run is
// recorded. The signal has to reach the program instead, so the check runs in
// a child process that the signal would otherwise kill.
func TestASignalReachesTheProgramAfterACopyRegisteredACleanup(t *testing.T) {
	if os.Getenv("ARROWLOOP_SIGNAL_CHILD") == "1" {
		Main([]string{"version"}, Options{Stdout: io.Discard, Stderr: io.Discard})
		atexit.Register(func() {})
		got := make(chan os.Signal, 1)
		signal.Notify(got, syscall.SIGTERM)
		_ = syscall.Kill(os.Getpid(), syscall.SIGTERM)
		<-got
		time.Sleep(300 * time.Millisecond)
		os.Exit(0)
	}

	cmd := exec.Command(os.Args[0], "-test.run=^TestASignalReachesTheProgramAfterACopyRegisteredACleanup$")
	cmd.Env = append(os.Environ(), "ARROWLOOP_SIGNAL_CHILD=1")
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("the child ended with %v instead of handling the signal itself:\n%s", err, out)
	}
}
