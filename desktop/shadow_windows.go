package main

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/go-ole/go-ole"
	"github.com/go-ole/go-ole/oleutil"
	"golang.org/x/sys/windows"

	"github.com/junkerderprovinz/arrowloop/internal/shadow"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// shadowTaker is how runs take shadow copies while this process lacks the
// rights: through the helper. It is nil for an elevated process, which takes
// them itself.
func shadowTaker(logf func(string, ...any)) func() shadow.Taker {
	if windows.GetCurrentProcessToken().IsElevated() {
		return nil
	}
	sid, err := currentSID()
	if err != nil {
		logf("shadow copies: %v", err)
		return nil
	}
	h := helperStarter{
		sid:     sid,
		task:    windowsShadowTask{sid: sid},
		elevate: startElevated,
		dial:    dialHelper,
		nonce:   randomHex,
		log:     logf,
	}
	return shadow.NewBroker(h.start).Run
}

// shadowSwitch is the "always allow" setting, which the installed copy alone
// offers, since the task runs the program as the system.
func shadowSwitch(installed bool) web.ShadowSwitch {
	if !installed {
		return nil
	}
	sid, err := currentSID()
	if err != nil {
		return nil
	}
	return alwaysAllow{sid: sid, task: windowsShadowTask{sid: sid}, elevate: runElevated, safe: func() error {
		_, err := taskProgram()
		return err
	}}
}

// taskProgram returns the installed program for the task to run as the system,
// where nobody without administrator rights can swap it.
func taskProgram() (string, error) {
	exe, ok := installedExe()
	if !ok {
		return "", errors.New("only the copy installed for all users may start without asking")
	}
	return exe, safeAsSystem(exe)
}

func safeAsSystem(exe string) error {
	if err := shadow.AdminsOnly(exe); err != nil {
		return fmt.Errorf("copying open files without asking needs ArrowLoop in a folder only administrators can change, such as Program Files: %w", err)
	}
	return nil
}

func randomHex() string {
	b := make([]byte, 8)
	rand.Read(b)
	return hex.EncodeToString(b)
}

func currentSID() (string, error) {
	user, err := windows.GetCurrentProcessToken().GetTokenUser()
	if err != nil {
		return "", fmt.Errorf("find out who is signed in: %w", err)
	}
	return user.User.Sid.String(), nil
}

// helperFiles opens the log of the helper serving the user with this SID and
// returns its ledger, both in a folder that only the administrators may
// change. The folder the installer opens to every user, and the user's own,
// would let that user steer what the helper removes. Every user may add folders
// to ProgramData, so where somebody else owns the helper's, it takes one under
// Program Files.
func helperFiles(client string) (ledger string, err error) {
	if !shadow.IsUser(client) {
		return "", fmt.Errorf("%q is not the SID of a user account", client)
	}
	data, err := windows.KnownFolderPath(windows.FOLDERID_ProgramData, 0)
	if err != nil {
		return "", err
	}
	common, err := windows.KnownFolderPath(windows.FOLDERID_ProgramFilesCommon, 0)
	if err != nil {
		return "", err
	}
	dir, err := shadow.PrivateDirIn(product+" Shadow Copies", data, common)
	if err != nil {
		return "", err
	}
	if f, err := os.OpenFile(filepath.Join(dir, client+".log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o644); err == nil {
		log.SetOutput(f)
	}
	return filepath.Join(dir, client+".json"), nil
}

// runShadowHelper is what --shadow-helper runs, as an administrator or, from
// the task, as the system.
func runShadowHelper(pipe, client string) error {
	ledger, err := helperFiles(client)
	if err != nil {
		return err
	}
	if sid, err := currentSID(); err != nil {
		return err
	} else if sid == systemSID {
		exe, err := os.Executable()
		if err != nil {
			return err
		}
		if err := endUnsafeTask(exe, windowsShadowTask{sid: client}.remove); err != nil {
			return err
		}
	}
	return shadow.RunHelper(pipe, client, ledger)
}

// systemSID is the account the task runs as.
const systemSID = "S-1-5-18"

// endUnsafeTask removes the task that started exe where somebody else could
// swap exe, since the task would run the other program just the same. The app
// asks for administrator rights again then.
func endUnsafeTask(exe string, remove func() error) error {
	err := safeAsSystem(exe)
	if err == nil {
		return nil
	}
	return errors.Join(err, remove())
}

// setShadowAlways is what --shadow-always runs as an administrator: it sets
// up the user's task or takes it away.
func setShadowAlways(word, client string) error {
	if !windows.GetCurrentProcessToken().IsElevated() {
		return shadow.ErrNeedsAdmin
	}
	if _, err := helperFiles(client); err != nil {
		return err
	}
	t := windowsShadowTask{sid: client}
	switch word {
	case "on":
		exe, err := taskProgram()
		if err != nil {
			return err
		}
		return t.register(exe)
	case "off":
		return t.remove()
	}
	return fmt.Errorf(`--shadow-always takes "on" or "off", not %q`, word)
}

// windowsShadowTask is the helper's task in the Task Scheduler, reached
// through its COM interface like the update task.
type windowsShadowTask struct{ sid string }

// errFileNotFound is the HRESULT for a task that does not exist.
const errFileNotFound = 0x80070002

func (t windowsShadowTask) exists() (bool, error) {
	found := false
	err := withScheduler(func(root *ole.IDispatch) error {
		got, err := oleutil.CallMethod(root, "GetTask", shadowTaskName(t.sid))
		if oleCode(err) == errFileNotFound {
			return nil
		}
		if err != nil {
			return fmt.Errorf("find the shadow copy task: %w", err)
		}
		got.ToIDispatch().Release()
		found = true
		return nil
	})
	return found, err
}

// start runs the task with the pipe as its first argument, which the task
// passes on to the helper.
func (t windowsShadowTask) start(pipe string) error {
	return withScheduler(func(root *ole.IDispatch) error {
		got, err := oleutil.CallMethod(root, "GetTask", shadowTaskName(t.sid))
		if err != nil {
			return fmt.Errorf("find the shadow copy task: %w", err)
		}
		task := got.ToIDispatch()
		defer task.Release()
		if _, err := oleutil.CallMethod(task, "Run", pipe); err != nil {
			return fmt.Errorf("start the shadow copy task: %w", err)
		}
		return nil
	})
}

// register sets up the task. The system and the administrators keep full
// control, and the one user may read and start it, which no other account
// may.
func (t windowsShadowTask) register(exe string) error {
	const createOrUpdate, serviceAccount = 6, 5
	sddl := "D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;" + t.sid + ")"
	return withScheduler(func(root *ole.IDispatch) error {
		got, err := oleutil.CallMethod(root, "RegisterTask", shadowTaskName(t.sid), shadowTaskXML(exe, t.sid), createOrUpdate, "SYSTEM", nil, serviceAccount, sddl)
		if err != nil {
			return fmt.Errorf("set up the shadow copy task: %w", err)
		}
		got.ToIDispatch().Release()
		return nil
	})
}

func (t windowsShadowTask) remove() error {
	return withScheduler(func(root *ole.IDispatch) error {
		_, err := oleutil.CallMethod(root, "DeleteTask", shadowTaskName(t.sid), 0)
		if err != nil && oleCode(err) != errFileNotFound {
			return fmt.Errorf("remove the shadow copy task: %w", err)
		}
		return nil
	})
}

// shellExecuteInfo is SHELLEXECUTEINFOW, which golang.org/x/sys/windows does
// not have.
type shellExecuteInfo struct {
	size       uint32
	mask       uint32
	hwnd       windows.HWND
	verb       *uint16
	file       *uint16
	parameters *uint16
	directory  *uint16
	show       int32
	instApp    windows.Handle
	idList     uintptr
	class      *uint16
	keyClass   windows.Handle
	hotKey     uint32
	icon       windows.Handle
	process    windows.Handle
}

const (
	seeMaskNoCloseProcess = 0x40
	seeMaskNoAsync        = 0x100
	seeMaskFlagNoUI       = 0x400
)

var procShellExecuteEx = windows.NewLazySystemDLL("shell32.dll").NewProc("ShellExecuteExW")

// elevated starts this program with args as an administrator, which Windows
// asks the person at the computer about first, and returns the new process.
func elevated(args string) (windows.Handle, error) {
	exe, err := os.Executable()
	if err != nil {
		return 0, err
	}
	verb, _ := windows.UTF16PtrFromString("runas")
	file, err := windows.UTF16PtrFromString(exe)
	if err != nil {
		return 0, err
	}
	params, err := windows.UTF16PtrFromString(args)
	if err != nil {
		return 0, err
	}
	info := shellExecuteInfo{
		mask:       seeMaskNoCloseProcess | seeMaskNoAsync | seeMaskFlagNoUI,
		verb:       verb,
		file:       file,
		parameters: params,
		show:       windows.SW_HIDE,
	}
	info.size = uint32(unsafe.Sizeof(info))
	if ok, _, err := procShellExecuteEx.Call(uintptr(unsafe.Pointer(&info))); ok == 0 {
		if errors.Is(err, windows.ERROR_CANCELLED) {
			return 0, shadow.ErrDeclined
		}
		return 0, fmt.Errorf("start as administrator: %w", err)
	}
	return info.process, nil
}

// startElevated starts the helper and reports whether it has ended.
func startElevated(args string) (func() bool, error) {
	h, err := elevated(args)
	if err != nil {
		return nil, err
	}
	var gone atomic.Bool
	go func() {
		windows.WaitForSingleObject(h, windows.INFINITE)
		gone.Store(true)
		windows.CloseHandle(h)
	}()
	return gone.Load, nil
}

// runElevated runs this program with args as an administrator and waits for
// it, for a change only an administrator may make.
func runElevated(args string) error {
	h, err := elevated(args)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	if _, err := windows.WaitForSingleObject(h, windows.INFINITE); err != nil {
		return err
	}
	var code uint32
	if err := windows.GetExitCodeProcess(h, &code); err != nil {
		return err
	}
	if code != 0 {
		return fmt.Errorf("the change as administrator ended with code %d", code)
	}
	return nil
}

// helperOpens is how long a helper Windows has started may take to open its
// pipe.
const helperOpens = 30 * time.Second

func dialHelper(ctx context.Context, pipe string, gone func() bool) (io.ReadWriteCloser, error) {
	ctx, cancel := context.WithTimeout(ctx, helperOpens)
	defer cancel()
	for {
		conn, err := shadow.Dial(ctx, pipe)
		if err == nil {
			return conn, nil
		}
		if gone != nil && gone() {
			return nil, errors.New("the helper ended before it took any request")
		}
		if err := pause(ctx, 100*time.Millisecond); err != nil {
			return nil, fmt.Errorf("the helper did not open its pipe: %w", err)
		}
	}
}
