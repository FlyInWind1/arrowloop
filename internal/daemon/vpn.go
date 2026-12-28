package daemon

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"slices"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/hold"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
)

// ErrVPNDown is a run of a job that goes through the VPN whose tunnel did not
// come up. Nothing was synced, since the run would otherwise have gone out
// over the machine's own network.
var ErrVPNDown = errors.New("the VPN did not come up, so the run did not start")

// ErrVPNUnreached is the same for a look at a job's sides that somebody asked
// for outside a run, such as its trash or a preview.
var ErrVPNUnreached = errors.New("the VPN did not come up, so the job's sides could not be reached")

// ErrNoVPN is a job that goes through the VPN on an engine that has none.
var ErrNoVPN = errors.New("this job goes through the VPN, and ArrowLoop has no built-in VPN here")

// ErrVPNRefused is a job that goes through the VPN with a side whose
// connections the VPN cannot carry.
var ErrVPNRefused = errors.New("this job goes through the VPN, but one of its sides cannot")

// ErrLeftWifi is a run that went direct on a wifi its job's VPN trusts and
// was stopped when the device left that wifi.
var ErrLeftWifi = errors.New("the device left the wifi that lets this job go without its VPN, so the run stopped and the next one goes through the VPN")

// wifiPoll is how often a run that goes direct looks whether it still may.
var wifiPoll = time.Second

// SetVPN gives the runner the built-in VPN for the jobs that go through it.
// Without one, every run of such a job fails with ErrNoVPN. A job of a file
// from before there could be several tunnels is written back with the one
// that was in use then.
func (r *Runner) SetVPN(m *vpnconn.Manager) {
	r.mu.Lock()
	r.vpn = m
	r.mu.Unlock()
	if m != nil {
		m.NameJobs(r.nameOf)
		r.adoptFormerVPN(m.Former())
	}
}

// SetWifi tells the runner which wifi the machine is on, for the VPNs that
// let their jobs go direct on some, such as the one at home. wifi returns ""
// when that is not certain, and a job then goes through its VPN.
func (r *Runner) SetWifi(wifi func() string) {
	r.mu.Lock()
	r.wifi = wifi
	r.mu.Unlock()
}

// trustedWifi is the wifi the machine is on when j's VPN lets the job go
// direct there, and "" otherwise.
func (r *Runner) trustedWifi(m *vpnconn.Manager, j job.Job) string {
	if name := r.wifiName(); m.Trusts(r.tunnelOf(m, j), name) {
		return name
	}
	return ""
}

func (r *Runner) wifiName() string {
	r.mu.Lock()
	wifi := r.wifi
	r.mu.Unlock()
	if wifi == nil {
		return ""
	}
	return wifi()
}

// whileTrusted is ctx for connections that go past j's VPN on a wifi it
// trusts. It ends with ErrLeftWifi once the machine is on any other network. A
// phone may stop naming the wifi when its screen goes dark, so without a name
// the addresses the traffic leaves from tell whether it is still there.
func (r *Runner) whileTrusted(ctx context.Context, m *vpnconn.Manager, j job.Job) (_ context.Context, done func()) {
	ctx, stop := context.WithCancelCause(ctx)
	leaves := r.leaves
	if leaves == nil {
		leaves = hold.Leaves
	}
	home := leaves()
	go func() {
		look := time.NewTicker(wifiPoll)
		defer look.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-look.C:
			}
			name, from := r.wifiName(), leaves()
			if m.Trusts(r.tunnelOf(m, j), name) {
				home = from
				continue
			}
			known := func(a netip.Addr) bool { return slices.Contains(home, a) }
			if name != "" || len(from) > 0 && !slices.ContainsFunc(from, known) {
				stop(ErrLeftWifi)
				return
			}
		}
	}()
	return ctx, func() { stop(nil) }
}

func (r *Runner) adoptFormerVPN(tunnel string) {
	cfg := r.config()
	if tunnel == "" || !slices.ContainsFunc(cfg.Jobs, func(j job.Job) bool { return j.VPN == job.FormerVPN }) {
		return
	}
	jobs, err := cfg.JobsAsMaps()
	if err != nil {
		r.log("the jobs that go through the VPN keep it as they had it: %v", err)
		return
	}
	for _, j := range jobs {
		if on, _ := j["vpn"].(bool); on {
			j["vpn"] = tunnel
		}
	}
	next, err := cfg.SaveJobs(jobs)
	if err != nil {
		// ThroughVPN reads the older switch the same way, so nothing is lost
		// until a later start writes it.
		r.log("the jobs that go through the VPN keep it as they had it: %v", err)
		return
	}
	r.Reload(next)
}

// ThroughVPN returns the context a job's connections are made with: for a job
// that goes through the VPN, one that sends them all into the tunnel, which it
// holds up until done is called. It fails rather than hand back a context
// whose connections would leave past the tunnel, unless the machine is on a
// wifi the job's VPN trusts, where they go direct. It is for a look at the
// job's sides, so a tunnel that does not come up is ErrVPNUnreached.
func (r *Runner) ThroughVPN(ctx context.Context, j job.Job) (_ context.Context, done func(), err error) {
	return r.through(ctx, j, ErrVPNUnreached)
}

func (r *Runner) through(ctx context.Context, j job.Job, down error) (_ context.Context, done func(), err error) {
	if j.VPN == "" {
		return ctx, func() {}, nil
	}
	r.mu.Lock()
	m := r.vpn
	r.mu.Unlock()
	if m == nil {
		return nil, nil, ErrNoVPN
	}
	if err := carriable(j); err != nil {
		return nil, nil, err
	}
	if wifi := r.trustedWifi(m, j); wifi != "" {
		r.log("%s: on the wifi %s, which its VPN trusts, so it connects directly", j.Name, wifi)
		ctx, done := r.whileTrusted(ctx, m, j)
		return ctx, done, nil
	}
	lease, err := m.Acquire(ctx, r.tunnelOf(m, j), j.Key())
	if err != nil {
		return nil, nil, fmt.Errorf("%w: %w", down, err)
	}
	return lease.Context(ctx), lease.Release, nil
}

// carriable fails with ErrVPNRefused when a side of j would connect past the
// VPN.
func carriable(j job.Job) error {
	for _, side := range []struct{ name, spec string }{{"left", j.Left}, {"right", j.Right}} {
		path, err := volume.Resolve(side.spec)
		if err != nil {
			// A drive that is not attached is a folder on this machine, which
			// makes no connection.
			continue
		}
		if err := vpnconn.Unroutable(path); err != nil {
			return fmt.Errorf("%w: the %s side: %w", ErrVPNRefused, side.name, err)
		}
	}
	return nil
}

// JoinVPN is ThroughVPN for a look at the job nobody asked for, such as a
// count on every page: it joins the job's tunnel only while a run holds it up,
// and otherwise fails with vpnconn.ErrNotUp rather than log in at the provider.
func (r *Runner) JoinVPN(ctx context.Context, j job.Job) (_ context.Context, done func(), err error) {
	if j.VPN == "" {
		return ctx, func() {}, nil
	}
	r.mu.Lock()
	m := r.vpn
	r.mu.Unlock()
	if m == nil {
		return nil, nil, ErrNoVPN
	}
	if err := carriable(j); err != nil {
		return nil, nil, err
	}
	if r.trustedWifi(m, j) != "" {
		ctx, done := r.whileTrusted(ctx, m, j)
		return ctx, done, nil
	}
	lease, err := m.Join(r.tunnelOf(m, j), j.Key())
	if err != nil {
		return nil, nil, err
	}
	return lease.Context(ctx), lease.Release, nil
}

func (r *Runner) tunnelOf(m *vpnconn.Manager, j job.Job) string {
	if j.VPN == job.FormerVPN {
		return m.Former()
	}
	return string(j.VPN)
}
