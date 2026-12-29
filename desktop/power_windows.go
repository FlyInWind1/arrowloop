//go:build windows

package main

import (
	"context"
	"fmt"
	"syscall"
	"unsafe"

	"github.com/go-ole/go-ole"
	"golang.org/x/sys/windows"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

var (
	kernel32             = windows.NewLazySystemDLL("kernel32.dll")
	procGetSystemPowerSt = kernel32.NewProc("GetSystemPowerStatus")
)

// systemPowerStatus mirrors the Win32 SYSTEM_POWER_STATUS structure.
type systemPowerStatus struct {
	ACLineStatus        byte
	BatteryFlag         byte
	BatteryLifePercent  byte
	SystemStatusFlag    byte
	BatteryLifeTime     uint32
	BatteryFullLifeTime uint32
}

// onBattery reports whether the machine is running from its battery.
// ACLineStatus 255 (unknown) counts as mains, because some desktop PCs without a
// battery report it and would otherwise never run a scheduled job.
func onBattery() (bool, error) {
	var status systemPowerStatus
	ret, _, err := procGetSystemPowerSt.Call(uintptr(unsafe.Pointer(&status)))
	if ret == 0 {
		return false, fmt.Errorf("ask Windows about the power supply: %w", err)
	}
	return status.ACLineStatus == 0, nil
}

// The network list manager and its cost interface, from netlistmgr.h.
var (
	networkListManager = ole.NewGUID("{DCB00C01-570F-4A9B-8D69-199FDBA5723B}")
	networkCostManager = ole.NewGUID("{DCB00008-570F-4A9B-8D69-199FDBA5723B}")
)

// networkCostManagerVtbl is INetworkCostManager up to the method called here.
type networkCostManagerVtbl struct {
	ole.IUnknownVtbl
	GetCost uintptr
}

// networkCost asks Windows what the connection to the internet costs, as an
// NLM_CONNECTION_COST.
func networkCost() (cost uint32, err error) {
	err = withCOM(func() error {
		manager, err := ole.CreateInstance(networkListManager, networkCostManager)
		if err != nil {
			return fmt.Errorf("ask Windows about the connection: %w", err)
		}
		defer manager.Release()
		table := (*networkCostManagerVtbl)(unsafe.Pointer(manager.RawVTable))
		hr, _, _ := syscall.SyscallN(table.GetCost, uintptr(unsafe.Pointer(manager)), uintptr(unsafe.Pointer(&cost)), 0)
		if hr != 0 {
			return fmt.Errorf("ask Windows what the connection costs: %w", ole.NewError(hr))
		}
		return nil
	})
	return cost, err
}

// metered reports whether Windows treats a connection of this cost as metered:
// capped at an amount of data or paid by it.
func metered(cost uint32) bool {
	const fixed, variable = 0x2, 0x4
	return cost&(fixed|variable) != 0
}

// powerCondition builds the check the runner asks before every automatic run.
// It reads the settings on each call so a change applies to the next run. A
// held-back run is not a failure.
func powerCondition(window *deskset.Store) daemon.Condition {
	return func(_ context.Context, _ job.Job) error {
		set := window.Get()
		if set.NotOnBattery {
			on, err := onBattery()
			// A question the system cannot answer lets the run through.
			if err == nil && on {
				return fmt.Errorf("this machine is on battery")
			}
		}
		if set.NotOnMetered {
			cost, err := networkCost()
			if err == nil && metered(cost) {
				return fmt.Errorf("this connection is metered")
			}
		}
		return nil
	}
}
