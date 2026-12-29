package main

import (
	"errors"
	"fmt"
	"runtime"
	"time"

	"github.com/go-ole/go-ole"
	"github.com/go-ole/go-ole/oleutil"
)

// Values from the Task Scheduler's and COM's headers.
const (
	taskStateQueued  = 2
	taskStateRunning = 4
	daclInformation  = 4
	eAccessDenied    = 0x80070005
	rpcChangedMode   = 0x80010106
)

// updateTask is the task the installer registers by this name.
type updateTask string

// installerTask is the installed copy's update task, which PommelPorter names
// after the product.
func installerTask() updateTask { return updateTask(product + " Update") }

func (t updateTask) start() error {
	return withTask(string(t), func(task *ole.IDispatch) error {
		_, err := oleutil.CallMethod(task, "Run", nil)
		return taskError("start", err)
	})
}

func (t updateTask) read() (taskRun, error) {
	var run taskRun
	err := withTask(string(t), func(task *ole.IDispatch) error {
		state, err := oleutil.GetProperty(task, "State")
		if err != nil {
			return taskError("read", err)
		}
		last, err := oleutil.GetProperty(task, "LastRunTime")
		if err != nil {
			return taskError("read", err)
		}
		result, err := oleutil.GetProperty(task, "LastTaskResult")
		if err != nil {
			return taskError("read", err)
		}
		run.running = state.Val == taskStateQueued || state.Val == taskStateRunning
		run.started, _ = last.Value().(time.Time)
		run.result = uint32(result.Val)
		return nil
	})
	return run, err
}

// openToSignedIn lets the people signed in at the computer start the task, so
// Update now needs no administrator. It reports whether the task's access
// list changed.
func (t updateTask) openToSignedIn() (bool, error) {
	changed := false
	err := withTask(string(t), func(task *ole.IDispatch) error {
		got, err := oleutil.CallMethod(task, "GetSecurityDescriptor", daclInformation)
		if err != nil {
			return taskError("read the access list of", err)
		}
		sddl := got.ToString()
		got.Clear()
		next, add := openToSignedIn(sddl)
		if !add {
			return nil
		}
		if _, err := oleutil.CallMethod(task, "SetSecurityDescriptor", next, 0); err != nil {
			return taskError("change the access list of", err)
		}
		changed = true
		return nil
	})
	return changed, err
}

// withTask calls f with the registered task, on a thread of its own with COM
// set up for it.
func withTask(name string, f func(task *ole.IDispatch) error) error {
	return withScheduler(func(root *ole.IDispatch) error {
		got, err := oleutil.CallMethod(root, "GetTask", name)
		if err != nil {
			return taskError("find", err)
		}
		task := got.ToIDispatch()
		defer task.Release()
		return f(task)
	})
}

// withCOM calls f on a thread of its own with COM set up for it.
func withCOM(f func() error) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := ole.CoInitializeEx(0, ole.COINIT_MULTITHREADED); err == nil {
		defer ole.CoUninitialize()
	} else if code := oleCode(err); code == 1 {
		// S_FALSE: COM was set up on this thread already, and still counts this.
		defer ole.CoUninitialize()
	} else if code != rpcChangedMode {
		return err
	}
	return f()
}

// withScheduler calls f with the Task Scheduler's root folder.
func withScheduler(f func(root *ole.IDispatch) error) error {
	return withCOM(func() error { return connectScheduler(f) })
}

func connectScheduler(f func(root *ole.IDispatch) error) error {
	unknown, err := oleutil.CreateObject("Schedule.Service")
	if err != nil {
		return fmt.Errorf("reach the Task Scheduler: %w", err)
	}
	defer unknown.Release()
	service, err := unknown.QueryInterface(ole.IID_IDispatch)
	if err != nil {
		return err
	}
	defer service.Release()
	if _, err := oleutil.CallMethod(service, "Connect"); err != nil {
		return fmt.Errorf("reach the Task Scheduler: %w", err)
	}
	folder, err := oleutil.CallMethod(service, "GetFolder", `\`)
	if err != nil {
		return fmt.Errorf("reach the Task Scheduler: %w", err)
	}
	root := folder.ToIDispatch()
	defer root.Release()
	return f(root)
}

// taskError says what could not be done with the update task, and marks a
// refusal as errTaskRefused.
func taskError(doing string, err error) error {
	if err == nil {
		return nil
	}
	if oleCode(err) == eAccessDenied {
		return fmt.Errorf("%s the update task: %w", doing, errTaskRefused)
	}
	return fmt.Errorf("%s the update task: %w", doing, err)
}

// oleCode is the HRESULT behind err, also when it came back as an exception
// from IDispatch.
func oleCode(err error) uintptr {
	var oe *ole.OleError
	if !errors.As(err, &oe) {
		return 0
	}
	if info, ok := oe.SubError().(ole.EXCEPINFO); ok && info.SCODE() != 0 {
		return uintptr(info.SCODE())
	}
	return oe.Code()
}
