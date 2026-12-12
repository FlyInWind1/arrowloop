package main

import (
	"bytes"
	"image"
	"image/draw"
	"image/png"

	xdraw "golang.org/x/image/draw"
)

// windowSide is the window icon's width and height. GTK drops an X11 window
// icon over 262144 pixels without a word, and XFCE and other X11 panels then
// show a placeholder.
const windowSide = 256

// windowIcon is the mark a Linux window carries, scaled down to windowSide.
func windowIcon(source []byte) []byte {
	src, err := png.Decode(bytes.NewReader(source))
	if err != nil || src.Bounds().Dx() <= windowSide {
		return source
	}
	out := image.NewNRGBA(image.Rect(0, 0, windowSide, windowSide))
	xdraw.CatmullRom.Scale(out, out.Bounds(), src, src.Bounds(), draw.Src, nil)
	small, err := encode(out)
	if err != nil {
		return source
	}
	return small
}
