// Package wifi holds a job's automatic runs to the wifis it names, on a
// machine that can tell which one it is on.
package wifi

import (
	"context"
	"fmt"
	"slices"

	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// State is the wifi a machine is connected to.
type State struct {
	// Name is empty on a cable, offline, and when the system keeps it back.
	Name string `json:"name"`

	// Denied is set when the system keeps the name back until the app is
	// allowed to use the machine's location.
	Denied bool `json:"denied"`
}

// Reader asks a machine with a wifi adapter about its wifi.
type Reader interface {
	Read() (State, error)

	// Ask opens the place where the system lets the app see the name.
	Ask() error
}

// Condition holds a job with wifis of its own while the machine is on none of
// them. A name that cannot be read holds it too, since the job would otherwise
// run on any wifi.
func Condition(on Reader) func(context.Context, job.Job) error {
	return func(_ context.Context, j job.Job) error {
		if len(j.Wifis) == 0 || !j.OnNetwork() {
			return nil
		}
		now, err := on.Read()
		switch {
		case err != nil:
			return fmt.Errorf("%w: %w", job.HeldUnknownWifi, err)
		case now.Denied:
			return job.HeldUnknownWifi
		case !slices.Contains(j.Wifis, now.Name):
			return job.HeldOtherWifi
		}
		return nil
	}
}
