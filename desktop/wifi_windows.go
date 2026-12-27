//go:build windows

package main

import (
	"errors"
	"fmt"
	"unsafe"

	"golang.org/x/sys/windows"

	"github.com/junkerderprovinz/arrowloop/internal/wifi"
)

var (
	wlanapi                = windows.NewLazySystemDLL("wlanapi.dll")
	procWlanOpenHandle     = wlanapi.NewProc("WlanOpenHandle")
	procWlanCloseHandle    = wlanapi.NewProc("WlanCloseHandle")
	procWlanEnumInterfaces = wlanapi.NewProc("WlanEnumInterfaces")
	procWlanQueryInterface = wlanapi.NewProc("WlanQueryInterface")
	procWlanFreeMemory     = wlanapi.NewProc("WlanFreeMemory")
)

const (
	wlanStateConnected          = 1
	wlanOpcodeCurrentConnection = 7
)

// wlanInterface mirrors WLAN_INTERFACE_INFO.
type wlanInterface struct {
	GUID        windows.GUID
	Description [256]uint16
	State       uint32
}

// wlanInterfaceList mirrors the head of WLAN_INTERFACE_INFO_LIST, which the
// adapters follow.
type wlanInterfaceList struct {
	Count uint32
	Index uint32
}

// wlanConnection mirrors WLAN_CONNECTION_ATTRIBUTES up to the network's name.
type wlanConnection struct {
	State      uint32
	Mode       uint32
	Profile    [256]uint16
	SSIDLength uint32
	SSID       [32]byte
}

type windowsWifi struct{}

// systemWifi reads this machine's wifi, or is nil on one without an adapter.
func systemWifi() wifi.Reader {
	found := false
	err := withWlan(func(_ uintptr, adapters []wlanInterface) error {
		found = len(adapters) > 0
		return nil
	})
	if err != nil || !found {
		return nil
	}
	return windowsWifi{}
}

func (windowsWifi) Read() (wifi.State, error) {
	var now wifi.State
	err := withWlan(func(handle uintptr, adapters []wlanInterface) error {
		for i := range adapters {
			if adapters[i].State != wlanStateConnected {
				continue
			}
			var size uint32
			var on *wlanConnection
			code, _, _ := procWlanQueryInterface.Call(handle, uintptr(unsafe.Pointer(&adapters[i].GUID)),
				wlanOpcodeCurrentConnection, 0, uintptr(unsafe.Pointer(&size)), uintptr(unsafe.Pointer(&on)), 0)
			switch err := windows.Errno(code); {
			case errors.Is(err, windows.ERROR_ACCESS_DENIED):
				now.Denied = true
			case code != 0:
				return fmt.Errorf("ask Windows which wifi this is: %w", err)
			default:
				now.Name = string(on.SSID[:min(on.SSIDLength, 32)])
				_, _, _ = procWlanFreeMemory.Call(uintptr(unsafe.Pointer(on)))
			}
			return nil
		}
		return nil
	})
	return now, err
}

func (windowsWifi) Ask() error {
	page, _ := windows.UTF16PtrFromString("ms-settings:privacy-location")
	return windows.ShellExecute(0, nil, page, nil, nil, windows.SW_SHOWNORMAL)
}

// withWlan gives do the wifi adapters, which live until it returns.
func withWlan(do func(handle uintptr, adapters []wlanInterface) error) error {
	if err := wlanapi.Load(); err != nil {
		return err
	}
	const clientVersion = 2
	var version uint32
	var handle uintptr
	if code, _, _ := procWlanOpenHandle.Call(clientVersion, 0, uintptr(unsafe.Pointer(&version)), uintptr(unsafe.Pointer(&handle))); code != 0 {
		return fmt.Errorf("ask Windows about the wifi: %w", windows.Errno(code))
	}
	defer func() { _, _, _ = procWlanCloseHandle.Call(handle, 0) }()
	var list *wlanInterfaceList
	if code, _, _ := procWlanEnumInterfaces.Call(handle, 0, uintptr(unsafe.Pointer(&list))); code != 0 {
		return fmt.Errorf("list the wifi adapters: %w", windows.Errno(code))
	}
	defer func() { _, _, _ = procWlanFreeMemory.Call(uintptr(unsafe.Pointer(list))) }()
	first := (*wlanInterface)(unsafe.Add(unsafe.Pointer(list), unsafe.Sizeof(*list)))
	return do(handle, unsafe.Slice(first, list.Count))
}
