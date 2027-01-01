package main

import (
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/junkerderprovinz/arrowloop/internal/deskset"
)

func TestAMaximisedWindowKeepsTheSizeItReturnsTo(t *testing.T) {
	was := deskset.Place{X: 40, Y: 60, Placed: true, Width: 1400, Height: 900}
	want := was
	want.Maximised = true
	if got := leftAt(was, application.Rect{X: -8, Y: -8, Width: 2576, Height: 1416}, true, true); got != want {
		t.Errorf("maximised it is kept as %+v, want %+v", got, want)
	}
}

func TestAMovedWindowIsKeptWhereItWasLeft(t *testing.T) {
	was := deskset.Place{X: 40, Y: 60, Placed: true, Width: 1400, Height: 900, Maximised: true}
	want := deskset.Place{X: 200, Y: 90, Placed: true, Width: 1200, Height: 800}
	if got := leftAt(was, application.Rect{X: 200, Y: 90, Width: 1200, Height: 800}, false, true); got != want {
		t.Errorf("kept as %+v, want %+v", got, want)
	}
}

// Wayland tells no program where its window is.
func TestAWindowWithoutAKnownPositionKeepsItsSize(t *testing.T) {
	want := deskset.Place{Width: 1400, Height: 900}
	if got := leftAt(firstPlace, application.Rect{Width: 1400, Height: 900}, false, false); got != want {
		t.Errorf("kept as %+v, want %+v", got, want)
	}
}

func TestTheMainWindowOpensOnTheScreensThereAre(t *testing.T) {
	left := application.Rect{Width: 1920, Height: 1040}
	right := application.Rect{X: 1920, Width: 1920, Height: 1040}
	small := application.Rect{Width: 1024, Height: 728}
	at := func(x, y, w, h int) deskset.Place {
		return deskset.Place{X: x, Y: y, Placed: true, Width: w, Height: h}
	}
	centred := at(410, 140, 1100, 760)
	for name, tc := range map[string]struct {
		left  deskset.Place
		areas []application.Rect
		want  deskset.Place
	}{
		"the only screen":             {at(100, 100, 1100, 760), []application.Rect{left}, at(100, 100, 1100, 760)},
		"the second screen":           {at(2000, 100, 1100, 760), []application.Rect{left, right}, at(2000, 100, 1100, 760)},
		"the second screen unplugged": {at(2000, 100, 1100, 760), []application.Rect{left}, centred},
		"snapped to the left half":    {at(-7, 0, 974, 1047), []application.Rect{left}, at(-7, 0, 974, 1047)},
		"title bar above the screen":  {at(100, -200, 1100, 760), []application.Rect{left}, centred},
		"only a sliver to grab":       {at(1900, 100, 1100, 760), []application.Rect{left}, centred},
		"larger than the screen":      {at(0, 0, 1900, 1000), []application.Rect{small}, at(0, 0, 1024, 728)},
		"first start, small screen":   {firstPlace, []application.Rect{small}, at(0, 0, 1024, 728)},
		"first start":                 {firstPlace, []application.Rect{left}, firstPlace},
		"no screen named":             {at(2000, 100, 1100, 760), nil, at(2000, 100, 1100, 760)},
	} {
		if got := fitted(tc.left, tc.areas); got != tc.want {
			t.Errorf("%s: %+v, want %+v", name, got, tc.want)
		}
	}
}
