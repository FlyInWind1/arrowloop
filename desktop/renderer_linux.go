package main

/*
#cgo pkg-config: webkit2gtk-4.1
#include <webkit2/webkit2.h>
*/
import "C"

import (
	"bytes"
	"os"

	"github.com/junkerderprovinz/arrowloop/internal/flatpak"
)

// chooseRenderer replaces the choice Wails made for WebKit before main ran,
// and makes it in a Flatpak, where Wails cannot see the driver. A variable the
// user set stays.
func chooseRenderer() {
	started, _ := os.ReadFile("/proc/self/environ")
	if bytes.Contains(append([]byte{0}, started...), []byte("\x00"+noDMABuf+"=")) {
		return
	}
	nvidia := os.Getenv(noDMABuf) != "" || flatpak.ID() != "" && flatpak.NVIDIARenders("/sys", os.Getenv)
	for name, value := range rendererFor(nvidia, int(C.webkit_get_minor_version())) {
		os.Setenv(name, value)
	}
}
