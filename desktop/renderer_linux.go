package main

/*
#cgo pkg-config: webkit2gtk-4.1
#include <webkit2/webkit2.h>
*/
import "C"

import (
	"bytes"
	"os"
)

// chooseRenderer replaces the choice Wails made for WebKit before main ran. A
// variable the user set stays.
func chooseRenderer() {
	started, _ := os.ReadFile("/proc/self/environ")
	if bytes.Contains(append([]byte{0}, started...), []byte("\x00"+noDMABuf+"=")) {
		return
	}
	for name, value := range rendererFor(os.Getenv(noDMABuf) != "", int(C.webkit_get_minor_version())) {
		os.Setenv(name, value)
	}
}
