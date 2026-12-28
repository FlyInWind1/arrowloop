//go:build !windows

package hook

import (
	"context"
	"os/exec"
	"syscall"
)

func shell(ctx context.Context, command string) (*exec.Cmd, func(), error) {
	return exec.CommandContext(ctx, "sh", "-c", command), func() {}, nil
}

// run starts the shell in a process group of its own, so stopping it stops
// whatever it started in the background as well.
func run(cmd *exec.Cmd) error {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error {
		return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
	}
	return cmd.Run()
}

// Text returns s, since sh does not read a variable's value as syntax.
func Text(s string) string { return s }

// Reason returns s for the same reason.
func Reason(s string) string { return s }

func checkValues(_ string, env map[string]string) (map[string]string, error) { return env, nil }
