package main

import (
	"bytes"
	"image/png"
	"testing"
)

func TestTheWindowIconFitsWhatGTKSetsOnAnX11Window(t *testing.T) {
	img, err := png.Decode(bytes.NewReader(windowIcon(appIcon)))
	if err != nil {
		t.Fatal(err)
	}
	w, h := img.Bounds().Dx(), img.Bounds().Dy()
	// gdk_x11_window_set_icon_list leaves _NET_WM_ICON unset for an icon
	// whose 2+w*h longs exceed 262144.
	if 2+w*h > 262144 {
		t.Errorf("a %dx%d icon is dropped by GTK on X11, and the panel shows a placeholder", w, h)
	}
	if w < 128 || w != h {
		t.Errorf("a %dx%d icon looks blurred in a large panel", w, h)
	}
}
