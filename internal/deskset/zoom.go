package deskset

import "math"

// ZoomSteps are the sizes the desktop app's interface can take, the steps a
// browser zooms in. The interface offers the same list in web/src/lib/desk.ts.
var ZoomSteps = []float64{0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3}

// NearestZoom returns the step closest to zoom. What is no size at all reads
// as the interface's own.
func NearestZoom(zoom float64) float64 {
	if zoom <= 0 || math.IsNaN(zoom) || math.IsInf(zoom, 0) {
		return 1
	}
	return ZoomSteps[nearestStep(zoom)]
}

// StepZoom returns the step by places from the one closest to zoom, held at
// either end of the list.
func StepZoom(zoom float64, by int) float64 {
	i := nearestStep(NearestZoom(zoom)) + by
	return ZoomSteps[max(0, min(len(ZoomSteps)-1, i))]
}

func nearestStep(zoom float64) int {
	best := 0
	for i, step := range ZoomSteps {
		if math.Abs(step-zoom) < math.Abs(ZoomSteps[best]-zoom) {
			best = i
		}
	}
	return best
}
