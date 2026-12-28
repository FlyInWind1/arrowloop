package ownfiles

import (
	"testing"

	"github.com/junkerderprovinz/parleyport/kit/hostpath"
)

// MountedAs has the mount table hold these mounts for one test.
func MountedAs(t *testing.T, held ...hostpath.Mount) {
	was := mounts
	mounts = func() (hostpath.Table, error) { return hostpath.Table{Mounts: held}, nil }
	t.Cleanup(func() { mounts = was })
}
