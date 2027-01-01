package main

import (
	"log"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/junkerderprovinz/arrowloop/internal/deskset"
)

// placeSettles is how long the main window has to rest before its place is
// saved, since a drag sends a stream of events.
const placeSettles = 500 * time.Millisecond

// firstPlace is how the main window opens on a first start.
var firstPlace = deskset.Place{Width: 1100, Height: 760}

func (s *shell) mainPlace() deskset.Place {
	if kept, ok := s.store.MainPlace(); ok {
		return kept
	}
	return firstPlace
}

func (s *shell) workAreas() []application.Rect {
	var areas []application.Rect
	for _, screen := range s.app.Screen.GetAll() {
		areas = append(areas, screen.WorkArea)
	}
	return areas
}

// placeWindow puts p into the options of a window that is still to be made.
func placeWindow(o *application.WebviewWindowOptions, p deskset.Place) {
	o.Width, o.Height = p.Width, p.Height
	if p.Placed {
		o.InitialPosition, o.X, o.Y = application.WindowXY, p.X, p.Y
	}
	if runtime.GOOS != "linux" {
		return
	}
	if p.Placed {
		// Without a screen Wails counts from the corner of the current monitor,
		// and the saved position counts from the corner of the whole desktop.
		o.Screen = &application.Screen{}
	}
	if p.Maximised {
		o.StartState = application.WindowStateMaximised
	}
}

// bringBack finishes what the options cannot do. It fits a window made before
// the screens were known to the ones there are, and maximises on Windows and
// macOS, where Wails would move a window that starts maximised off its
// screen's corner. It runs on the main thread.
func (s *shell) bringBack(w *application.WebviewWindow) {
	p := s.mainPlace()
	if p.Maximised && runtime.GOOS == "linux" {
		return
	}
	// On macOS a new window gets its title bar on top of the height asked for.
	if fit := fitted(p, s.workAreas()); fit != p || p.Placed && runtime.GOOS == "darwin" {
		w.SetSize(fit.Width, fit.Height)
		w.SetPosition(fit.X, fit.Y)
	}
	if p.Maximised {
		w.Maximise()
	}
}

// fitted is p on the screens there are. A window too large for its screen is
// made smaller and centred, and so is one without enough title bar on any
// screen to drag it by.
func fitted(p deskset.Place, areas []application.Rect) deskset.Place {
	// A window snapped to the edge reaches past it with its invisible frame.
	const bar, grip, frame = 40, 120, 20
	if len(areas) == 0 {
		return p
	}
	home, found := areas[0], false
	for _, a := range areas {
		across := min(p.X+p.Width, a.X+a.Width) - max(p.X, a.X)
		if p.Placed && across >= grip && p.Y > a.Y-frame && p.Y+bar <= a.Y+a.Height {
			home, found = a, true
			break
		}
	}
	fits := p.Width <= home.Width+frame && p.Height <= home.Height+frame
	if fits && (found || !p.Placed) {
		return p
	}
	p.Width, p.Height = min(p.Width, home.Width), min(p.Height, home.Height)
	p.X, p.Y = home.X+(home.Width-p.Width)/2, home.Y+(home.Height-p.Height)/2
	p.Placed = true
	return p
}

// followMain brings the main window back to its place and saves it whenever
// it has changed.
func (s *shell) followMain(w *application.WebviewWindow) {
	if runtime.GOOS == "linux" {
		// The screens are not known yet when the program reports its start.
		var once sync.Once
		w.OnWindowEvent(events.Linux.WindowLoadFinished, func(*application.WindowEvent) {
			once.Do(func() { application.InvokeSync(func() { s.bringBack(w) }) })
		})
	} else if s.started {
		s.bringBack(w)
	}
	settle := time.AfterFunc(placeSettles, func() {
		if s.ending() {
			return
		}
		application.InvokeSync(func() {
			if s.main == w {
				s.keepMain()
			}
		})
	})
	for _, e := range []events.WindowEventType{
		events.Common.WindowDidMove, events.Common.WindowDidResize,
		events.Common.WindowMaximise, events.Common.WindowUnMaximise,
	} {
		w.OnWindowEvent(e, func(*application.WindowEvent) { settle.Reset(placeSettles) })
	}
}

// keepMain saves where the main window is, if it is on screen. It runs on the
// main thread.
func (s *shell) keepMain() {
	w := s.main
	if w == nil || !w.IsVisible() || w.IsMinimised() || w.IsFullscreen() {
		return
	}
	placed := true
	if runtime.GOOS == "linux" {
		_, wayland := gdkWaylandSocket(os.Getenv)
		placed = !wayland
	}
	was := s.mainPlace()
	now := leftAt(was, w.Bounds(), w.IsMaximised(), placed)
	if now == was {
		return
	}
	if err := s.store.SetMainPlace(now); err != nil {
		log.Printf("window: %v", err)
	}
}

// leftAt is the place to keep for a window with these bounds. A maximised one
// keeps the place it returns to, which is in was, and without placed only the
// size is known.
func leftAt(was deskset.Place, bounds application.Rect, maximised, placed bool) deskset.Place {
	was.Maximised = maximised
	if maximised {
		return was
	}
	was.Width, was.Height = bounds.Width, bounds.Height
	if placed {
		was.X, was.Y, was.Placed = bounds.X, bounds.Y, true
	}
	return was
}
