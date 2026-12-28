package hold

import (
	"context"
	"errors"
	"net/netip"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// at builds a store whose clock the test moves by hand.
func at(start time.Time) (*Store, *time.Time) {
	now := start
	s := New()
	s.now = func() time.Time { return now }
	return s, &now
}

func TestNothingReportedHoldsNothing(t *testing.T) {
	if err := New().Condition()(context.Background(), job.Job{}); err != nil {
		t.Fatalf("a store nothing was reported to held a run: %v", err)
	}
}

func TestAReportedReasonHoldsARun(t *testing.T) {
	s, _ := at(time.Now())
	s.Report(Device{Reason: "this phone is on battery"})

	err := s.Condition()(context.Background(), job.Job{})
	if err == nil {
		t.Fatal("a reported reason did not hold the run")
	}
	// The log needs the reporter's words to say which condition stopped it.
	if err.Error() != "this phone is on battery" {
		t.Fatalf("the reason was rewritten: %q", err.Error())
	}
}

func TestAnEmptyReportClearsTheHold(t *testing.T) {
	s, _ := at(time.Now())
	s.Report(Device{Reason: "this phone is on battery"})
	s.Report(Device{})

	if err := s.Condition()(context.Background(), job.Job{}); err != nil {
		t.Fatalf("the hold survived being cleared: %v", err)
	}
}

func TestAReportSaysWhetherItCanChangeWhatIsHeld(t *testing.T) {
	s, now := at(time.Now())
	home := func() Device {
		return Device{Wifi: Wifi{Name: "Home", Addresses: []netip.Addr{netip.MustParseAddr("192.168.1.23")}}}
	}
	if !s.Report(home()) {
		t.Error("the first report changed nothing")
	}
	if s.Report(home()) {
		t.Error("a renewed report counts as a change")
	}
	if !s.Report(Device{Mobile: true, Metered: true}) {
		t.Error("leaving the wifi changed nothing")
	}
	*now = now.Add(2 * Stale)
	if !s.Report(Device{Mobile: true, Metered: true}) {
		t.Error("a report after one that had expired changed nothing")
	}
}

// A killed app stops reporting, so its last hold must expire.
func TestAStaleReportStopsHolding(t *testing.T) {
	s, now := at(time.Now())
	s.Report(Device{Reason: "this phone is on battery"})

	*now = now.Add(Stale - time.Minute)
	if err := s.Condition()(context.Background(), job.Job{}); err == nil {
		t.Fatal("the hold expired early, while the report was still fresh")
	}

	*now = now.Add(2 * time.Minute)
	if err := s.Condition()(context.Background(), job.Job{}); err != nil {
		t.Fatalf("a report older than %v still held a run: %v", Stale, err)
	}
}

func TestTheStateSaysWhatTheConditionDoes(t *testing.T) {
	s, now := at(time.Now())
	s.Report(Device{Reason: "this connection is metered"})

	if got := s.State(); got.Reason != "this connection is metered" || got.Stale {
		t.Fatalf("a fresh report read back wrong: %+v", got)
	}

	*now = now.Add(Stale + time.Second)
	if got := s.State(); !got.Stale {
		t.Fatalf("a state a run would ignore did not say it was stale: %+v", got)
	}
}

// A phone without a network holds the jobs that reach a server, and only them.
func TestNoNetworkHoldsOnlyJobsThatNeedOne(t *testing.T) {
	s, _ := at(time.Now())
	s.Report(Device{Offline: true})

	remote := job.Job{Left: t.TempDir(), Right: "cloud:photos"}
	if err := s.Condition()(context.Background(), remote); !errors.Is(err, job.ErrNoNetwork) {
		t.Errorf("a job with a server side came to %v with no network, want ErrNoNetwork", err)
	}
	local := job.Job{Left: t.TempDir(), Right: t.TempDir()}
	if err := s.Condition()(context.Background(), local); err != nil {
		t.Errorf("a job between two folders on the phone was held for want of a network: %v", err)
	}

	s.Report(Device{})
	if err := s.Condition()(context.Background(), remote); err != nil {
		t.Errorf("the network came back and the job was still held: %v", err)
	}
}

// Android can freeze the app together with its engine. The app's last report
// then predates the network going away, and on thawing the engine's clock
// starts a run before the app has caught up, so the engine looks for a route
// itself.
func TestNoRouteHoldsJobsThatNeedANetworkWhateverWasReported(t *testing.T) {
	s, now := at(time.Now())
	routed := false
	s.CheckRoutes(func() bool { return routed })
	remote := job.Job{Left: t.TempDir(), Right: "cloud:photos"}
	local := job.Job{Left: t.TempDir(), Right: t.TempDir()}
	held := func(j job.Job) error { return s.Condition()(context.Background(), j) }

	if err := held(remote); !errors.Is(err, job.ErrNoNetwork) {
		t.Errorf("before any report, a job with a server side came to %v, want ErrNoNetwork", err)
	}
	s.Report(Device{})
	if err := held(remote); !errors.Is(err, job.ErrNoNetwork) {
		t.Errorf("a report of a network that is gone let the job through: %v", err)
	}
	*now = now.Add(Stale + time.Minute)
	if err := held(remote); !errors.Is(err, job.ErrNoNetwork) {
		t.Errorf("a stale report let the job through with no route: %v", err)
	}
	if err := held(local); err != nil {
		t.Errorf("a job between two folders on the phone was held for want of a route: %v", err)
	}

	routed = true
	if err := held(remote); err != nil {
		t.Errorf("the route came back and the job was still held: %v", err)
	}
}

// A route says nothing about the charger or a metered connection, so the
// reported reason still holds.
func TestARouteDoesNotLiftAReportedReason(t *testing.T) {
	s, _ := at(time.Now())
	s.CheckRoutes(func() bool { return true })
	s.Report(Device{Reason: "this phone is not charging"})

	if err := s.Condition()(context.Background(), job.Job{Left: t.TempDir(), Right: "cloud:photos"}); err == nil {
		t.Error("having a route lifted the reported reason")
	}
}

// home is a report from a phone on the wifi called Home.
func home(s *Store) {
	s.Report(Device{Wifi: Wifi{Name: "Home", Addresses: []netip.Addr{netip.MustParseAddr("192.168.1.23"), netip.MustParseAddr("fe80::1%wlan0")}}})
}

func leavingFrom(s *Store, addrs ...string) {
	s.leaves = func() []netip.Addr {
		out := []netip.Addr{}
		for _, a := range addrs {
			out = append(out, netip.MustParseAddr(a))
		}
		return out
	}
}

func TestAReportedWifiIsTheOneTrafficLeavesBy(t *testing.T) {
	s, _ := at(time.Now())
	leavingFrom(s, "192.168.1.23")
	home(s)
	if got := s.Wifi(); got != "Home" {
		t.Fatalf("the wifi is %q, want Home", got)
	}
}

func TestNoWifiIsKnownBeforeAReport(t *testing.T) {
	s, _ := at(time.Now())
	leavingFrom(s, "192.168.1.23")
	if got := s.Wifi(); got != "" {
		t.Fatalf("with nothing reported the wifi is %q", got)
	}
	s.Report(Device{})
	if got := s.Wifi(); got != "" {
		t.Fatalf("after a report without a wifi it is %q", got)
	}
}

func TestAStaleWifiIsNotBelieved(t *testing.T) {
	s, now := at(time.Now())
	leavingFrom(s, "192.168.1.23")
	home(s)
	*now = now.Add(Stale + time.Second)
	if got := s.Wifi(); got != "" {
		t.Fatalf("a report older than %v still says %q", Stale, got)
	}
}

// Android can freeze the app with its engine, so the report may still name the
// wifi at home while the phone is out on mobile data. The engine then sees its
// traffic leave from an address the phone did not report for that wifi.
func TestAWifiTheTrafficNoLongerLeavesByIsNotBelieved(t *testing.T) {
	s, _ := at(time.Now())
	home(s)

	leavingFrom(s, "10.64.12.7")
	if got := s.Wifi(); got != "" {
		t.Errorf("leaving from a mobile address, the wifi is %q", got)
	}
	leavingFrom(s, "192.168.1.23", "2a02:8070::5")
	if got := s.Wifi(); got != "" {
		t.Errorf("with IPv6 leaving elsewhere, the wifi is %q", got)
	}
	leavingFrom(s)
	if got := s.Wifi(); got != "" {
		t.Errorf("with no way out at all, the wifi is %q", got)
	}
}

func TestAWifiReportedBeforeThePhoneSleptIsNotBelieved(t *testing.T) {
	s, now := at(time.Now())
	home(s)
	leavingFrom(s, "192.168.1.23")
	s.WatchForSleep(t.Context())
	*now = now.Add(pulse)
	if got := s.Wifi(); got != "Home" {
		t.Fatalf("Wifi() = %q on a phone that stayed awake, want Home", got)
	}

	*now = now.Add(2 * asleep)
	for range 2 {
		if got := s.Wifi(); got != "" {
			t.Errorf("Wifi() = %q after the phone slept, want none", got)
		}
	}
	if !s.Report(s.last) {
		t.Error("the first report after the sleep changed nothing")
	}
	if got := s.Wifi(); got != "Home" {
		t.Errorf("Wifi() = %q after a new report, want Home", got)
	}
}

func TestAnAddressInIPv6FormStillMatches(t *testing.T) {
	s, _ := at(time.Now())
	leavingFrom(s, "::ffff:192.168.1.23")
	home(s)
	if got := s.Wifi(); got != "Home" {
		t.Fatalf("the wifi is %q, want Home", got)
	}
}

func TestTheFirstReportIsAwaitable(t *testing.T) {
	s := New()
	reported := s.Reported()
	select {
	case <-reported:
		t.Fatal("a store nothing was reported to says it has a report")
	default:
	}
	s.Report(Device{})
	s.Report(Device{Reason: "this phone is on battery"})
	select {
	case <-reported:
	default:
		t.Fatal("the first report was not told")
	}
}

// overNetwork is a job with a server side and the network settings of n.
func overNetwork(t *testing.T, n job.Job) job.Job {
	n.Left, n.Right = t.TempDir(), "cloud:photos"
	return n
}

func TestAJobWithoutMobileDataWaitsForWifi(t *testing.T) {
	s, _ := at(time.Now())
	held := s.Condition()
	j := overNetwork(t, job.Job{NoMobile: true})

	for name, d := range map[string]Device{
		"mobile data":       {Mobile: true, Metered: true},
		"a flat rate":       {Mobile: true},
		"a metered hotspot": {Metered: true, Wifi: Wifi{Name: "Phone"}},
	} {
		s.Report(d)
		if err := held(context.Background(), j); !errors.Is(err, job.HeldMobile) {
			t.Errorf("on %s the job came to %v, want HeldMobile", name, err)
		}
		if err := held(context.Background(), overNetwork(t, job.Job{})); err != nil {
			t.Errorf("on %s a job that may use mobile data was held: %v", name, err)
		}
	}
	s.Report(Device{})
	if err := held(context.Background(), j); err != nil {
		t.Errorf("on wifi the job was held: %v", err)
	}
}

func TestAJobWithoutRoamingUsesMobileDataAtHomeOnly(t *testing.T) {
	s, _ := at(time.Now())
	j := overNetwork(t, job.Job{NoRoaming: true})

	s.Report(Device{Mobile: true, Metered: true, Roaming: true})
	if err := s.Condition()(context.Background(), j); !errors.Is(err, job.HeldRoaming) {
		t.Errorf("while roaming the job came to %v, want HeldRoaming", err)
	}
	s.Report(Device{Mobile: true, Metered: true})
	if err := s.Condition()(context.Background(), j); err != nil {
		t.Errorf("on mobile data at home the job was held: %v", err)
	}
}

func TestAJobWithNamedWifisWaitsForOneOfThem(t *testing.T) {
	s, _ := at(time.Now())
	leavingFrom(s, "192.168.1.23")
	held := func(j job.Job) error { return s.Condition()(context.Background(), overNetwork(t, j)) }

	home(s)
	if err := held(job.Job{Wifis: []string{"Office", "Home"}}); err != nil {
		t.Errorf("on a named wifi the job was held: %v", err)
	}
	if err := held(job.Job{Wifis: []string{"Office"}}); !errors.Is(err, job.HeldOtherWifi) {
		t.Errorf("on another wifi the job came to %v, want HeldOtherWifi", err)
	}
	s.Report(Device{})
	if err := held(job.Job{Wifis: []string{"Home"}}); !errors.Is(err, job.HeldUnknownWifi) {
		t.Errorf("on a wifi Android does not name the job came to %v, want HeldUnknownWifi", err)
	}
	s.Report(Device{Mobile: true, Metered: true})
	if err := held(job.Job{Wifis: []string{"Home"}}); err != nil {
		t.Errorf("the named wifis held a job on the mobile data it may use: %v", err)
	}
}

// Whoever names a metered hotspot wants the job to run on it.
func TestANamedWifiIsNoMobileDataHoweverMetered(t *testing.T) {
	s, _ := at(time.Now())
	leavingFrom(s, "192.168.1.23")
	s.Report(Device{Metered: true, Wifi: Wifi{Name: "Car", Addresses: []netip.Addr{netip.MustParseAddr("192.168.1.23")}}})

	j := overNetwork(t, job.Job{NoMobile: true, Wifis: []string{"Car"}})
	if err := s.Condition()(context.Background(), j); err != nil {
		t.Errorf("the job was held on the wifi it names: %v", err)
	}
}

func TestNetworkSettingsHoldOnlyJobsThatNeedANetwork(t *testing.T) {
	s, _ := at(time.Now())
	s.Report(Device{Mobile: true, Metered: true, Roaming: true})
	local := job.Job{Left: t.TempDir(), Right: t.TempDir(), NoMobile: true, NoRoaming: true, Wifis: []string{"Home"}}
	if err := s.Condition()(context.Background(), local); err != nil {
		t.Errorf("a job between two folders on the phone waited for a network: %v", err)
	}
}

// A server reports no network, so what a job says about networks holds nothing
// there.
func TestNetworkSettingsHoldNothingWhereNoNetworkIsReported(t *testing.T) {
	s, _ := at(time.Now())
	j := overNetwork(t, job.Job{NoMobile: true, Wifis: []string{"Home"}})
	if err := s.Condition()(context.Background(), j); err != nil {
		t.Errorf("with nothing reported the job was held: %v", err)
	}
}

func TestAJobWithNamedWifisWaitsForAFreshReport(t *testing.T) {
	s, now := at(time.Now())
	leavingFrom(s, "192.168.1.23")
	held := func(j job.Job) error { return s.Condition()(context.Background(), overNetwork(t, j)) }
	home(s)
	*now = now.Add(Stale + time.Minute)

	if err := held(job.Job{Wifis: []string{"Home"}}); !errors.Is(err, job.HeldUnknownWifi) {
		t.Errorf("with a stale report the job came to %v, want HeldUnknownWifi", err)
	}
	if err := held(job.Job{NoMobile: true, NoRoaming: true}); err != nil {
		t.Errorf("a stale report held a job that names no wifi: %v", err)
	}
	home(s)
	if err := held(job.Job{Wifis: []string{"Home"}}); err != nil {
		t.Errorf("with a fresh report the job was held: %v", err)
	}
}
