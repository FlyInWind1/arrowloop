// Package hold carries a reason, reported from outside, to stop automatic runs.
//
// A phone knows whether it is charging and whether its connection is metered,
// but only through Android APIs in Kotlin, so the app reports it here. What
// holds every job comes as a sentence for the log, and the network as facts,
// since each job says for itself which networks it uses. Manual runs are never
// held; the runner only asks before an automatic run.
package hold

import (
	"context"
	"errors"
	"net/netip"
	"reflect"
	"slices"
	"sync"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// Stale is how long a report is believed. The app sending reports can be
// killed, and a hold that never expired would block every scheduled run from
// then on. The app reports a change as it happens and renews its report every
// few minutes, so ten minutes is generous. An expired report lets runs
// through, like a failing power API on the desktop, apart from the jobs that
// name the wifis they start on, which wait until one is reported.
const Stale = 10 * time.Minute

// pulse is how often a store that watches for sleep looks at the clock, and
// asleep the gap between two looks that means the process stood still.
const (
	pulse  = 15 * time.Second
	asleep = time.Minute
)

// State is what was last reported, and when.
type State struct {
	// Reason is empty when nothing is holding runs back; otherwise it is the
	// reporter's sentence for the log.
	Reason string `json:"reason"`

	// Offline is set when the device has no network at all. It holds only the
	// jobs with a side off the device, so it is not part of Reason.
	Offline bool `json:"offline"`

	// At is when it was reported. Zero means nothing ever has been.
	At time.Time `json:"at"`

	// Stale reports whether At is too old to believe, so a client sees the
	// same judgement the condition makes.
	Stale bool `json:"stale"`
}

// Wifi is the wireless network a device says its traffic leaves by: its name
// and the addresses the device has on it. A device that cannot tell, such as a
// phone without location access, reports none.
type Wifi struct {
	Name      string       `json:"name"`
	Addresses []netip.Addr `json:"addresses"`
}

// Device is one report.
type Device struct {
	// Reason holds every automatic run while it is set.
	Reason string `json:"reason"`

	// Offline is set when the device has no network at all.
	Offline bool `json:"offline"`

	// Mobile is set on mobile data, Metered on any connection that costs, such
	// as another phone's hotspot, and Roaming on a foreign network.
	Mobile  bool `json:"mobile"`
	Metered bool `json:"metered"`
	Roaming bool `json:"roaming"`

	Wifi Wifi `json:"wifi"`
}

// Store is the last report. The HTTP handler and the runner use it from
// different goroutines.
type Store struct {
	mu   sync.RWMutex
	last Device
	at   time.Time

	// reported is closed by the first report.
	reported chan struct{}
	once     sync.Once

	// now is the clock, swapped in tests. Nil means time.Now.
	now func() time.Time

	// routed, when set, is asked before a job that needs a network.
	routed func() bool

	// awake is when the process was last seen running, zero while nobody
	// watches for sleep. slept is set from a gap in it until the next report.
	awake time.Time
	slept bool

	// leaves is where this machine's traffic leaves from, swapped in tests.
	// Nil means Leaves.
	leaves func() []netip.Addr
}

// New returns an empty store that holds nothing.
func New() *Store { return &Store{reported: make(chan struct{})} }

func (s *Store) clock() time.Time {
	if s.now != nil {
		return s.now()
	}
	return time.Now()
}

// CheckRoutes has the condition ask routed as well before a job that needs a
// network, and hold the job when there is no route. A report can be older than
// the network it describes: Android freezes a cached app together with its
// engine, and the engine's clock, thawed, can start a run before the app has
// said that the network went in the meantime.
func (s *Store) CheckRoutes(routed func() bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.routed = routed
}

// WatchForSleep stops the store from naming a wifi that was reported before the
// process stood still, until ctx ends. The device may have moved to a network
// that hands out the same addresses in the meantime, and the engine's clock can
// start a run before the app has reported it.
func (s *Store) WatchForSleep(ctx context.Context) {
	s.mu.Lock()
	s.awake = s.clock().Round(0)
	s.mu.Unlock()
	go func() {
		tick := time.NewTicker(pulse)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				s.mu.Lock()
				s.noticeSleep()
				s.mu.Unlock()
			}
		}
	}()
}

// noticeSleep compares the wall clock, since the monotonic one stands still
// with a suspended phone. The caller holds the lock.
func (s *Store) noticeSleep() {
	if s.awake.IsZero() {
		return
	}
	now := s.clock().Round(0)
	if now.Sub(s.awake) > asleep {
		s.slept = true
	}
	s.awake = now
}

// Report records what a device says about itself and tells whether that can
// change what is held. An empty reason on a device with a network clears the
// hold.
func (s *Store) Report(d Device) (changed bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.noticeSleep()
	changed = s.at.IsZero() || s.stale() || s.slept || !reflect.DeepEqual(s.last, d)
	s.last = d
	s.at = s.clock()
	s.slept = false
	s.once.Do(func() { close(s.reported) })
	return changed
}

// Reported is closed once something has been reported, so a run that must
// know the device's state can wait for it.
func (s *Store) Reported() <-chan struct{} { return s.reported }

// Wifi returns the name of the wifi this machine's traffic leaves by, or ""
// when that is not certain: no wifi was reported, the report is stale or from
// before the process slept, or the traffic leaves from an address the device
// did not report for that wifi. The last is looked up on every call, since a
// report can be older than the network it describes, as CheckRoutes explains.
func (s *Store) Wifi() string {
	s.mu.Lock()
	s.noticeSleep()
	wifi, old, leaves := s.last.Wifi, s.stale() || s.slept, s.leaves
	s.mu.Unlock()
	if wifi.Name == "" || old {
		return ""
	}
	if leaves == nil {
		leaves = Leaves
	}
	from := leaves()
	if len(from) == 0 {
		return ""
	}
	for _, a := range from {
		if !slices.ContainsFunc(wifi.Addresses, func(b netip.Addr) bool { return bare(b) == bare(a) }) {
			return ""
		}
	}
	return wifi.Name
}

// bare is an address without its zone, and an IPv4 address in IPv6 form as
// IPv4.
func bare(a netip.Addr) netip.Addr { return a.Unmap().WithZone("") }

// State returns the last report with its staleness worked out.
func (s *Store) State() State {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return State{Reason: s.last.Reason, Offline: s.last.Offline, At: s.at, Stale: s.stale()}
}

// stale reports whether the last report is too old to act on. The caller holds
// the lock.
func (s *Store) stale() bool {
	if s.at.IsZero() {
		return false
	}
	return s.clock().Sub(s.at) > Stale
}

// Condition returns the check to hand the runner. It reads the store on every
// call, so plugging in a charger lets the next scheduled run go ahead.
//
// Without a network a job that reaches a server would only fail, and a failure
// uses up its retries, so a nightly job would wait for the next night. Held
// instead, it stays due and runs with the first wake-up that has a network.
func (s *Store) Condition() func(context.Context, job.Job) error {
	return func(_ context.Context, j job.Job) error {
		s.mu.RLock()
		d, routed := s.last, s.routed
		reports := !s.at.IsZero()
		known := reports && !s.stale()
		if !known {
			d = Device{}
		}
		s.mu.RUnlock()
		if d.Reason != "" {
			return errors.New(d.Reason)
		}
		if !j.OnNetwork() {
			return nil
		}
		if d.Offline || routed != nil && !routed() {
			return job.ErrNoNetwork
		}
		if known && j.LimitsNetwork() {
			return s.wrongNetwork(d, j)
		}
		if reports && len(j.Wifis) > 0 {
			return job.HeldUnknownWifi
		}
		return nil
	}
}

// wrongNetwork says which of the job's settings keeps it off the network d
// describes, or nil. A wifi the job names is never mobile data to it, metered
// or not.
func (s *Store) wrongNetwork(d Device, j job.Job) error {
	if d.Roaming && j.NoRoaming {
		return job.HeldRoaming
	}
	if !d.Mobile && len(j.Wifis) > 0 {
		switch wifi := s.Wifi(); {
		case wifi == "":
			return job.HeldUnknownWifi
		case !slices.Contains(j.Wifis, wifi):
			return job.HeldOtherWifi
		}
		return nil
	}
	if j.NoMobile && (d.Mobile || d.Metered) {
		return job.HeldMobile
	}
	return nil
}
