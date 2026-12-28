package hook

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"

	"golang.org/x/sys/windows"
)

// shell hands a command of one line to cmd /C, whose rules it was written
// for. A command of several lines goes into a batch file, where a rem line
// ends at its line break, a variable set on one line is seen on the next and a
// block may span lines, as in any .cmd file. The command line is handed to
// cmd.exe as written, since Go would escape its quotes the C way, which cmd
// does not read. The desktop app has no console, and without CREATE_NO_WINDOW
// cmd.exe would open a console window for the whole command.
func shell(ctx context.Context, command string) (*exec.Cmd, func(), error) {
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return nil, nil, err
	}
	line, done := strings.TrimSpace(command), func() {}
	if strings.ContainsAny(line, "\r\n") {
		script, err := batch(line)
		if err != nil {
			return nil, nil, fmt.Errorf("write the command to a batch file: %w", err)
		}
		line, done = `"`+script+`"`, func() { os.Remove(script) }
	}
	cmd := exec.CommandContext(ctx, filepath.Join(system, "cmd.exe"))
	cmd.SysProcAttr = &syscall.SysProcAttr{
		CmdLine:       `cmd /S /C "` + line + `"`,
		CreationFlags: windows.CREATE_NO_WINDOW,
	}
	return cmd, done, nil
}

// batch writes the lines to a new .cmd file and returns its path. cmd reads
// the file in the console's code page, which chcp turns to UTF-8 so that
// names outside the system's code page stay intact.
func batch(lines string) (string, error) {
	f, err := os.CreateTemp("", "arrowloop-*.cmd")
	if err != nil {
		return "", err
	}
	lines = strings.ReplaceAll(strings.ReplaceAll(lines, "\r\n", "\n"), "\n", "\r\n")
	_, err = f.WriteString("@echo off\r\nchcp 65001 >nul\r\n" + lines + "\r\n")
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(f.Name())
		return "", err
	}
	return f.Name(), nil
}

// cmd puts a variable's value into the line before it reads the line, so a
// quote or a line break in the value would end the string it stands in.
var unquote = strings.NewReplacer(`"`, "'", "\r\n", " ", "\r", " ", "\n", " ")

const cmdSyntax = "&|<>^)"

var plain = strings.NewReplacer("&", "_", "|", "_", "<", "_", ">", "_", "^", "_", "%", "_", "!", "_")

// Text makes s, whose words may come from a file name or a server, safe to
// stand anywhere in a command.
func Text(s string) string { return plain.Replace(unquote.Replace(s)) }

var brackets = strings.NewReplacer("(", "[", ")", "]")

// Reason is Text for the reason a run failed, which a command often prints
// inside a block, where a round bracket would end the block.
func Reason(s string) string { return brackets.Replace(Text(s)) }

// checkValues returns env without the characters that end a string, and an
// error where the command would read a part of a value as its own syntax.
func checkValues(command string, env map[string]string) (map[string]string, error) {
	safe := make(map[string]string, len(env))
	for name, value := range env {
		value = unquote.Replace(value)
		if syntax := syntaxAround(command, name); syntax != "" && strings.ContainsAny(value, syntax) {
			return nil, fmt.Errorf(`%s holds one of %s, so it has to stand in quotes in the command: "%%%s%%"`, name, cmdSyntax, name)
		}
		if used := quoting(value); used != "" {
			return nil, fmt.Errorf("%s holds %%%s, which Windows can replace inside a command, so the folder needs another name", name, used)
		}
		safe[name] = value
	}
	return safe, nil
}

// syntaxAround returns the characters cmd reads as syntax where command uses
// the variable, which are none as long as it stands in quotes. A closing
// bracket is one only after an opening one.
func syntaxAround(command, name string) string {
	command = strings.ToUpper(command)
	use := "%" + strings.ToUpper(name)
	found := ""
	quoted, escaped, block := false, false, false
	for i, c := range command {
		switch {
		case c == '\r' || c == '\n':
			quoted = false
		case escaped:
			escaped = false
		case c == '"':
			quoted = !quoted
		case quoted:
		case c == '^':
			escaped = true
		case c == '(':
			block = true
		}
		if quoted || !strings.HasPrefix(command[i:], use) {
			continue
		}
		if block {
			return cmdSyntax
		}
		found = strings.TrimSuffix(cmdSyntax, ")")
	}
	return found
}

// quoting returns the name of a variable value refers to that holds a quote. A
// pipe, a for /f or a second cmd reads the line again and puts that quote in,
// which ends the string the value stands in.
func quoting(value string) string {
	parts := strings.Split(value, "%")
	for _, part := range parts[1:] {
		name, _, _ := strings.Cut(part, ":")
		if strings.EqualFold(name, "CMDCMDLINE") || strings.Contains(os.Getenv(name), `"`) {
			return name
		}
	}
	return ""
}

var resumeProcess = windows.NewLazySystemDLL("ntdll.dll").NewProc("NtResumeProcess")

// run puts the shell in a job object, which every process it starts joins, so
// stopping it stops what it started in the background as well. The shell is
// started suspended and only let go once it is in the job, or a quick command
// could start something before then. The job is not set to kill on close, so
// a helper a successful command leaves running keeps running.
func run(cmd *exec.Cmd) error {
	job, err := windows.CreateJobObject(nil, nil)
	if err != nil {
		return fmt.Errorf("create a job object: %w", err)
	}
	defer windows.CloseHandle(job)

	cmd.SysProcAttr.CreationFlags |= windows.CREATE_SUSPENDED
	cmd.Cancel = func() error { return windows.TerminateJobObject(job, 1) }
	if err := cmd.Start(); err != nil {
		return err
	}
	if err := enter(job, cmd.Process.Pid); err != nil {
		cmd.Process.Kill()
		cmd.Wait()
		return err
	}
	return cmd.Wait()
}

// enter moves a suspended process into the job and lets it run.
func enter(job windows.Handle, pid int) error {
	const access = windows.PROCESS_SET_QUOTA | windows.PROCESS_TERMINATE | windows.PROCESS_SUSPEND_RESUME
	h, err := windows.OpenProcess(access, false, uint32(pid))
	if err != nil {
		return fmt.Errorf("open the command's shell: %w", err)
	}
	defer windows.CloseHandle(h)
	if err := windows.AssignProcessToJobObject(job, h); err != nil {
		return fmt.Errorf("put the command's shell in a job object: %w", err)
	}
	if status, _, _ := resumeProcess.Call(uintptr(h)); status != 0 {
		return fmt.Errorf("start the command's shell: NTSTATUS %#x", status)
	}
	return nil
}
