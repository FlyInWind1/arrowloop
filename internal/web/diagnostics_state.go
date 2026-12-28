package web

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/group"

	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
	"github.com/junkerderprovinz/arrowloop/internal/vpnconn"
)

// diagReachTimeout bounds the look at one target.
var diagReachTimeout = 3 * time.Second

// diagTools is tools.json: the programs and libraries this build carries.
type diagTools struct {
	versions
	SQLite string `json:"sqlite"`
}

func (s *Server) toolsDiagnostics() diagTools {
	v := currentVersions()
	v.Installer = s.Installer
	return diagTools{versions: v, SQLite: moduleVersion("github.com/ncruces/go-sqlite3")}
}

// diagState is state.json: how the parts that run on their own stand.
type diagState struct {
	Pairing  diagPairing  `json:"pairing"`
	Fortress diagFortress `json:"fortress"`
	LAN      diagLAN      `json:"lan"`
	VPN      []diagTunnel `json:"vpn"`
	// AutomaticPaused holds every job's automatic runs.
	AutomaticPaused bool `json:"automaticPaused"`
	// Schedules is each job's schedule, "" for one that runs by hand.
	Schedules map[string]string `json:"schedules"`
	Jobs      diagJobs          `json:"jobs"`
	Targets   []reach           `json:"targets"`
}

// diagPairing counts the instances of the group and says how the relay
// stands. Their names and keys stay out, and so does the relay's address,
// which for a relay of one's own can carry a token.
type diagPairing struct {
	Active         bool   `json:"active"`
	RelayMode      string `json:"relayMode,omitempty"`
	RelayConnected bool   `json:"relayConnected"`
	RelayServed    bool   `json:"relayServed"`
	RelayClients   int    `json:"relayClients"`
	Members        int    `json:"members"`
	InReach        int    `json:"inReach"`
	Away           int    `json:"away"`
	Pending        int    `json:"pending"`
	MemberSeen     bool   `json:"memberSeen"`
}

type diagFortress struct {
	Joined        bool `json:"joined"`
	Members       int  `json:"members"`
	Online        int  `json:"online"`
	Behind        int  `json:"behind"`
	PhraseChanged bool `json:"phraseChanged"`
	RemovedHere   bool `json:"removedHere"`
}

// diagLAN is how the instances on this network find each other.
type diagLAN struct {
	Listening bool `json:"listening"`
	Members   int  `json:"members"`
	Strangers int  `json:"strangers"`
}

// diagTunnel is one tunnel of the built-in VPN without its login, its
// endpoint and the wifi it trusts.
type diagTunnel struct {
	Provider string `json:"provider"`
	Status   string `json:"status"`
	Jobs     int    `json:"jobs"`
	Error    string `json:"error,omitempty"`
}

type diagJobs struct {
	Running []string `json:"running"`
	Queued  []string `json:"queued"`
	// Waiting are the jobs that wait for a drive or a folder that is not
	// there.
	Waiting []string `json:"waiting"`
}

func (s *Server) stateDiagnostics(ctx context.Context, cfg *job.Config, clean func(string) string) diagState {
	out := diagState{
		VPN:             []diagTunnel{},
		AutomaticPaused: cfg.PauseAutomatic,
		Schedules:       map[string]string{},
		Jobs:            diagJobs{Running: []string{}, Queued: []string{}, Waiting: []string{}},
		Targets:         s.reachDiagnostics(ctx, cfg, clean),
	}
	if s.Pairing != nil {
		st := s.Pairing.Get()
		out.Pairing = diagPairing{
			Active: st.Secret != nil, RelayMode: st.Mode(), RelayConnected: s.relayConnected(),
			RelayServed: s.serving(st), MemberSeen: !st.MemberSeenAt.IsZero(),
		}
		if out.Pairing.RelayServed {
			out.Pairing.RelayClients = s.servedRelay().Len()
		}
		for _, m := range s.instances() {
			switch {
			case m.State == group.StatePending:
				out.Pairing.Pending++
			case m.Online():
				out.Pairing.Members++
				if m.Direct || m.Linked {
					out.Pairing.InReach++
				}
			case m.State == group.StateApproved:
				out.Pairing.Away++
			}
		}
		out.Fortress = diagFortress{Joined: st.Fortress, RemovedHere: st.RemovedHere}
		if f := s.fortressNow(); f != nil {
			out.Fortress.PhraseChanged = f.PhraseChanged()
			out.Fortress.Behind = len(f.Behind())
			for _, m := range memberViews(f.Members()) {
				out.Fortress.Members++
				if m.Online {
					out.Fortress.Online++
				}
			}
		}
		if n := s.network(); n != nil {
			out.LAN = diagLAN{Listening: true, Members: len(n.Members()), Strangers: len(n.Strangers())}
		}
	}
	if s.VPN != nil {
		for _, t := range s.VPN.State().Tunnels {
			out.VPN = append(out.VPN, diagTunnel{Provider: t.Provider, Status: string(t.Status), Jobs: len(t.Jobs), Error: clean(t.Error)})
		}
	}
	running, queued := s.Runner.Running(), s.Runner.Queued()
	for _, j := range cfg.Jobs {
		out.Schedules[j.Name] = j.Schedule
		switch {
		case queued[j.Name]:
			out.Jobs.Queued = append(out.Jobs.Queued, j.Name)
		case running[j.Name]:
			out.Jobs.Running = append(out.Jobs.Running, j.Name)
		}
		if _, ok := s.Runner.WaitingFor(j.Key()); ok {
			out.Jobs.Waiting = append(out.Jobs.Waiting, j.Name)
		}
	}
	return out
}

// reach is how one target answered: a folder that is there, a storage target
// that lets itself be listed. Checked is false where nothing was tried, as for
// a connection string or a target behind a VPN that is down.
type reach struct {
	Target    string `json:"target"`
	Kind      string `json:"kind"`
	Checked   bool   `json:"checked"`
	Reachable bool   `json:"reachable"`
	Millis    int64  `json:"ms,omitempty"`
	Error     string `json:"error,omitempty"`
}

// reachDiagnostics looks at every storage target and every folder a job syncs
// at once, so the report waits for the slowest alone.
func (s *Server) reachDiagnostics(ctx context.Context, cfg *job.Config, clean func(string) string) []reach {
	type look struct {
		row   reach
		check func(context.Context) error
	}
	var looks []look
	seen := map[string]bool{}
	for _, r := range remotes.List() {
		seen[r.Name] = true
		name := r.Name
		looks = append(looks, look{reach{Target: name, Kind: r.Type}, func(ctx context.Context) error {
			ctx, err := s.targetVPN(ctx, name, false)
			if err != nil {
				return err
			}
			return remotes.Check(ctx, name)
		}})
	}
	for _, j := range cfg.Jobs {
		for _, side := range []string{j.Left, j.Right} {
			shown := scrub.Side(side)
			if _, _, ok := remotes.Split(side); ok || seen[side] || seen[shown] {
				continue
			}
			seen[side], seen[shown] = true, true
			if strings.HasPrefix(side, ":") {
				looks = append(looks, look{row: reach{Target: shown, Kind: "connection string"}})
				continue
			}
			looks = append(looks, look{reach{Target: shown, Kind: "folder"}, func(context.Context) error {
				path, err := volume.Resolve(side)
				if err != nil {
					return err
				}
				return folderThere(path)
			}})
		}
	}

	out := make([]reach, len(looks))
	var wg sync.WaitGroup
	for i, l := range looks {
		out[i] = l.row
		if l.check == nil {
			continue
		}
		wg.Go(func() {
			began := time.Now()
			err := answerWithin(ctx, diagReachTimeout, l.check)
			out[i].Checked, out[i].Millis = true, time.Since(began).Milliseconds()
			switch {
			case errors.Is(err, vpnconn.ErrNotUp):
				out[i].Checked, out[i].Millis, out[i].Error = false, 0, "behind a VPN that is down"
			case err != nil:
				out[i].Error = clean(err.Error())
			default:
				out[i].Reachable = true
			}
		})
	}
	wg.Wait()
	slices.SortStableFunc(out, func(a, b reach) int { return strings.Compare(a.Target, b.Target) })
	return out
}

// answerWithin runs check and gives up after wait, leaving a check that is still
// stuck behind: rclone does not stop every backend on time.
func answerWithin(ctx context.Context, wait time.Duration, check func(context.Context) error) error {
	ctx, cancel := context.WithTimeout(ctx, wait)
	done := make(chan error, 1)
	go func() {
		defer cancel()
		done <- check(ctx)
	}()
	select {
	case err := <-done:
		return err
	case <-time.After(wait):
		return errSilent
	}
}

// folderThere reports why path is no folder, nil where it is one.
func folderThere(path string) error {
	info, err := os.Stat(path)
	switch {
	case errors.Is(err, fs.ErrNotExist):
		return errNoFolder
	case err == nil && !info.IsDir():
		return errNotAFolder
	}
	return err
}

var (
	errNoFolder   = errors.New("the folder does not exist")
	errNotAFolder = errors.New("not a folder")
)

// memberNames are the names and the ids the instances of the group and the
// fortress go by, which the log quotes and the report leaves out. The log also
// shortens an id to its end.
func (s *Server) memberNames() []string {
	if s.Pairing == nil {
		return nil
	}
	names := []string{s.Pairing.Get().Name}
	add := func(id, name string) {
		names = append(names, name, id, id[max(0, len(id)-8):])
	}
	add(s.groupID(), "")
	for _, m := range s.instances() {
		add(m.ID, m.Name)
	}
	if f := s.fortressNow(); f != nil {
		for _, m := range f.Members() {
			add(m.ID, m.Device)
		}
		for _, m := range f.Behind() {
			add(m.ID, m.Name)
		}
	}
	return slices.DeleteFunc(names, func(n string) bool { return len(strings.TrimSpace(n)) < 3 })
}
