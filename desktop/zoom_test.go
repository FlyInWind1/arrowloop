package main

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// setZoom depends on where Wails keeps the option, which an update of Wails
// may move.
func TestTheFramelessOptionOfAWindowCanBeReached(t *testing.T) {
	if framelessFlag(&application.WebviewWindow{}) == nil {
		t.Fatal("Frameless is not in WebviewWindow.options, so a frameless window cannot zoom below 100 %")
	}
}

func TestAFramelessWindowCountsAsFramedOnlyWhileItZooms(t *testing.T) {
	w := &application.WebviewWindow{}
	flag := framelessFlag(w)
	*flag = true

	during := true
	asFramed(w, func() { during = *flag })
	if during {
		t.Error("Wails still sees a frameless window while it zooms, and holds it at 100 %")
	}
	if !*flag {
		t.Error("the window stays framed after the zoom")
	}
}

func TestAFramedWindowStaysFramed(t *testing.T) {
	w := &application.WebviewWindow{}
	asFramed(w, func() {})
	if *framelessFlag(w) {
		t.Error("a window with a frame came out frameless")
	}
}
