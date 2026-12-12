package peerfs

import "time"

// ShortenCrowdedPause lets a test see the pause without sitting through it.
func ShortenCrowdedPause(d time.Duration) (restore func()) {
	was := crowdedPause
	crowdedPause = d
	return func() { crowdedPause = was }
}
