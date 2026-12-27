package main

import (
	"context"
	"fmt"
	"time"

	"github.com/godbus/dbus/v5"

	"github.com/junkerderprovinz/arrowloop/internal/wifi"
)

const (
	networkManager       = "org.freedesktop.NetworkManager"
	networkManagerDevice = networkManager + ".Device"
	// deviceTypeWifi is NM_DEVICE_TYPE_WIFI.
	deviceTypeWifi = 2
)

type linuxWifi struct{}

// systemWifi reads this machine's wifi from NetworkManager, or is nil on one
// without an adapter or without NetworkManager.
func systemWifi() wifi.Reader {
	if adapters, err := wifiAdapters(); err != nil || len(adapters) == 0 {
		return nil
	}
	return linuxWifi{}
}

func (linuxWifi) Read() (wifi.State, error) {
	adapters, err := wifiAdapters()
	if err != nil {
		return wifi.State{}, err
	}
	for _, adapter := range adapters {
		var point dbus.ObjectPath
		if err := networkProperty(adapter, networkManagerDevice+".Wireless", "ActiveAccessPoint", &point); err != nil {
			return wifi.State{}, err
		}
		if point == "/" {
			continue
		}
		var ssid []byte
		if err := networkProperty(point, networkManager+".AccessPoint", "Ssid", &ssid); err != nil {
			return wifi.State{}, err
		}
		return wifi.State{Name: string(ssid)}, nil
	}
	return wifi.State{}, nil
}

// Ask has nothing to open, since NetworkManager keeps no name back.
func (linuxWifi) Ask() error { return nil }

func wifiAdapters() ([]dbus.ObjectPath, error) {
	var devices, adapters []dbus.ObjectPath
	if err := askNetworkManager("/org/freedesktop/NetworkManager", networkManager+".GetDevices", &devices); err != nil {
		return nil, err
	}
	for _, device := range devices {
		var kind uint32
		if err := networkProperty(device, networkManagerDevice, "DeviceType", &kind); err != nil {
			return nil, err
		}
		if kind == deviceTypeWifi {
			adapters = append(adapters, device)
		}
	}
	return adapters, nil
}

func networkProperty(path dbus.ObjectPath, of, name string, into any) error {
	var v dbus.Variant
	if err := askNetworkManager(path, "org.freedesktop.DBus.Properties.Get", &v, of, name); err != nil {
		return err
	}
	return v.Store(into)
}

func askNetworkManager(path dbus.ObjectPath, method string, into any, args ...any) error {
	conn, err := dbus.SystemBus()
	if err != nil {
		return fmt.Errorf("reach the system bus: %w", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	if err := conn.Object(networkManager, path).CallWithContext(ctx, method, dbus.FlagNoAutoStart, args...).Store(into); err != nil {
		return fmt.Errorf("ask NetworkManager: %w", err)
	}
	return nil
}
