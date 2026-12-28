package web

import (
	"maps"
	"strings"

	"github.com/rclone/rclone/fs/fspath"

	"github.com/junkerderprovinz/arrowloop/internal/importer"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
	"github.com/junkerderprovinz/arrowloop/internal/security"
)

// restorePlan is what a backup of ArrowLoop's own leaves: every job there is
// afterwards, and every target, by what happens to it.
type restorePlan struct {
	Source   string            `json:"source"`
	Jobs     []restoredJob     `json:"jobs"`
	Targets  []importer.Target `json:"targets"`
	Replaced []importer.Target `json:"replaced"`
	Kept     []importer.Target `json:"kept"`
	// Plain says the jobs lie in the file in clear although a password locks
	// the backups made here, so anyone could have written them.
	Plain   bool            `json:"plain"`
	FillIn  []importer.Note `json:"fillIn"`
	Skipped []importer.Note `json:"skipped"`
}

type restoredJob struct {
	Name      string `json:"name"`
	Left      string `json:"left"`
	Right     string `json:"right"`
	Direction string `json:"direction"`
	Mode      string `json:"mode"`
}

func (s *Server) restorePlan(doc []byte, password string) (restorePlan, error) {
	p := restorePlan{
		Source: importer.ArrowLoop, Jobs: []restoredJob{},
		Targets: []importer.Target{}, Replaced: []importer.Target{}, Kept: []importer.Target{},
		FillIn: []importer.Note{}, Skipped: []importer.Note{},
	}
	cfg := s.Runner.Config()
	b, err := unpackBackup(doc, password, cfg)
	if err != nil {
		return p, err
	}
	next, err := cfg.Restored(b.config)
	if err != nil {
		return p, err
	}
	_, locked := security.BackupMark(doc)
	p.Plain = !locked && s.Box != nil && s.Box.State().Recoverable

	after := remotes.AfterRestore(b.targets)
	names := shownNames(after)
	for _, j := range next.Jobs {
		p.Jobs = append(p.Jobs, restoredJob{
			Name: j.Name, Left: shownSide(j.Left, names), Right: shownSide(j.Right, names),
			Direction: directionName(plan.ParseDirection(j.Direction)), Mode: j.Mode,
		})
	}
	for _, r := range after {
		t := importer.Target{Name: names[r.Name], Type: r.Type, Settings: maps.Clone(r.Leads)}
		if wrapped := t.Settings["remote"]; wrapped != "" {
			t.Settings["remote"] = shownSide(wrapped, names)
		}
		if several := t.Settings["upstreams"]; several != "" {
			t.Settings["upstreams"] = scrub.Secrets(several)
		}
		switch r.Change {
		case remotes.Arrives:
			p.Targets = append(p.Targets, t)
		case remotes.Changes:
			p.Replaced = append(p.Replaced, t)
		default:
			p.Kept = append(p.Kept, t)
		}
	}
	return p, nil
}

// shownNames maps the targets' ids to what they go by on screen. Two targets
// of one label, which only a backup can bring about, go by their ids.
func shownNames(targets []remotes.Restored) map[string]string {
	labels := map[string]int{}
	for _, t := range targets {
		labels[t.Label]++
	}
	names := map[string]string{}
	for _, t := range targets {
		names[t.Name] = t.Label
		if labels[t.Label] > 1 {
			names[t.Name] = t.Name
		}
	}
	return names
}

// shownSide is a side with its target by name and the server a connection
// string in it leads to, and without the string's other parameters, which can
// hold a password.
func shownSide(side string, names map[string]string) string {
	at, err := fspath.Parse(side)
	if err != nil {
		return scrub.Secrets(scrub.WithoutParameters(side))
	}
	out := side
	if at.Name != "" {
		name := at.Name
		if shown, ok := names[name]; ok {
			name = shown
		}
		out = name + ":" + at.Path
	}
	if strings.Contains(out, "://") {
		out = scrub.Secrets(out)
	}
	for _, key := range []string{"host", "url", "endpoint"} {
		if server := at.Config[key]; server != "" {
			return out + " (" + scrub.Secrets(server) + ")"
		}
	}
	return out
}
