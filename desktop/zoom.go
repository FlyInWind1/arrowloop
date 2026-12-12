package main

import (
	"log"
	"reflect"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/junkerderprovinz/arrowloop/internal/deskset"
)

// zoomEvent carries the main window's interface size to its page, which shows
// it under Look whichever way it was changed.
const zoomEvent = "arrowloop:zoom"

// setZoom sizes the page in w. It runs on the main thread.
//
// Wails holds a frameless window at 100 % or more, since the drag and resize
// regions of its own runtime do not follow the zoom
// (https://github.com/wailsapp/wails/issues/4590). ArrowLoop's page leaves
// that runtime out: it hands every drag and resize to the system and measures
// its edges in its own pixels, so the window may count as framed for the
// moment SetZoom reads it.
func setZoom(w *application.WebviewWindow, zoom float64) {
	asFramed(w, func() { w.SetZoom(zoom) })
}

// asFramed runs do while Wails takes w for a window with a frame.
func asFramed(w *application.WebviewWindow, do func()) {
	flag := framelessFlag(w)
	if flag == nil || !*flag {
		do()
		return
	}
	*flag = false
	defer func() { *flag = true }()
	do()
}

// framelessFlag is the Frameless option Wails keeps for w, or nil where a
// later Wails keeps it elsewhere.
func framelessFlag(w *application.WebviewWindow) *bool {
	f := reflect.ValueOf(w).Elem().FieldByName("options")
	if f.IsValid() {
		f = f.FieldByName("Frameless")
	}
	if !f.IsValid() || f.Kind() != reflect.Bool {
		return nil
	}
	return (*bool)(unsafe.Pointer(f.UnsafeAddr()))
}

// followZoom brings the main window to the stored size and tells its page. It
// runs on the main thread.
func (s *shell) followZoom() {
	zoom := s.store.Zoom()
	if s.main == nil || zoom == s.zoomed {
		return
	}
	s.zoomed = zoom
	setZoom(s.main, zoom)
	s.app.Event.Emit(zoomEvent, zoom)
}

// stepZoom makes the interface one step larger or smaller, or with by 0
// brings it back to its own size.
func (s *shell) stepZoom(by int) {
	next := 1.0
	if by != 0 {
		next = deskset.StepZoom(s.store.Zoom(), by)
	}
	if err := s.store.SetZoom(next); err != nil {
		log.Printf("window: %v", err)
	}
}

// macMenu is the default menu of a Mac app with View's zoom going through
// ArrowLoop's steps, since Command and Plus reaches the menu before the page.
func (s *shell) macMenu() *application.Menu {
	menu := s.app.NewMenu()
	menu.AddRole(application.AppMenu)
	menu.AddRole(application.FileMenu)
	menu.AddRole(application.EditMenu)
	view := menu.AddSubmenu("View")
	view.AddRole(application.Reload)
	view.AddRole(application.ForceReload)
	view.AddSeparator()
	view.Add("Actual Size").SetAccelerator("CmdOrCtrl+0").OnClick(func(*application.Context) { s.stepZoom(0) })
	view.Add("Zoom In").SetAccelerator("CmdOrCtrl+plus").OnClick(func(*application.Context) { s.stepZoom(1) })
	view.Add("Zoom Out").SetAccelerator("CmdOrCtrl+-").OnClick(func(*application.Context) { s.stepZoom(-1) })
	view.AddSeparator()
	view.AddRole(application.ToggleFullscreen)
	menu.AddRole(application.WindowMenu)
	menu.AddRole(application.HelpMenu)
	return menu
}
