package web

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/fspath"

	kitfortress "github.com/junkerderprovinz/parleyport/kit/fortress"
	"github.com/junkerderprovinz/parleyport/kit/group"

	"github.com/junkerderprovinz/arrowloop/internal/appdata"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
)

// guest is who sends a request in the owner's stead.
type guest int

const (
	// program is one that sends the token from APITokenEnv.
	program guest = iota + 1
	// window is a window another instance opened on this one.
	window
)

type guestKey struct{}

func asGuest(r *http.Request, g guest) *http.Request {
	return r.WithContext(context.WithValue(r.Context(), guestKey{}, g))
}

func guestOf(r *http.Request) guest {
	g, _ := r.Context().Value(guestKey{}).(guest)
	return g
}

// fromGuest reports whether a request comes from anything but this instance's
// own interface: a program, a window, or a page the fortress opened.
func fromGuest(r *http.Request) bool {
	_, opened := kitfortress.Opened(r)
	return opened || guestOf(r) != 0
}

// seesNoLogin reports whether r is answered without the parameters of the
// sides, which can hold a login.
func seesNoLogin(r *http.Request) bool {
	_, member := group.CallerOf(r.Context())
	return member || guestOf(r) != 0
}

// fitGuestJobs makes the job list a guest sends what it may save over stored,
// the jobs as the file holds them, or says what it may not change.
func (s *Server) fitGuestJobs(r *http.Request, cfg *job.Config, sent, stored []map[string]any) error {
	if !fromGuest(r) {
		return nil
	}
	for _, entry := range sent {
		if err := namedOnce(entry, "id", "name", "left", "right"); err != nil {
			return err
		}
		var was map[string]any
		for _, key := range []string{"id", "name"} {
			ref, _ := field(entry, key).(string)
			if at := jobAt(cfg, stored, ref); was == nil && at >= 0 {
				was = stored[at]
			}
		}
		if guestOf(r) == window {
			keepSides(entry, was)
			if err := keepsCommandSides(entry, was); err != nil {
				return err
			}
		}
		if err := s.guestSides(entry, was); err != nil {
			return err
		}
		// A new job may take the name another gives up in the same list, and
		// two jobs on one record delete each other's files.
		id := field(was, "id")
		if field(entry, "id") != id && slices.ContainsFunc(sent, func(j map[string]any) bool { return field(j, "id") == id }) {
			was = nil
		}
		keepState(entry, was)
	}
	return nil
}

// keepState leaves it to this instance where a job keeps its record. The file
// is written by the job's runs and deleted with it, so a guest naming one could
// reach any file here.
func keepState(entry, stored map[string]any) {
	for _, k := range keysLike(entry, "state") {
		delete(entry, k)
	}
	if was := field(stored, "state"); was != nil {
		entry["state"] = was
	}
}

// doors are the settings that open what is closed to a guest: the names a
// website may come under while nobody signs in, and where the history and the
// backups, which can hold the whole configuration in clear, are written.
type doors struct {
	AllowedHosts []string `json:"allowedHosts"`
	History      string   `json:"history"`
	AutoBackup   struct {
		Folder string `json:"folder"`
	} `json:"autoBackup"`
}

// changesDoors reports whether a settings update sets one of the doors to
// anything but what is stored.
func changesDoors(update, stored map[string]any) bool {
	for key, v := range update {
		sent, err := doorsIn(key, v)
		if err != nil {
			// Saving refuses a value of the wrong type.
			continue
		}
		have, err := doorsIn(key, field(stored, key))
		if err != nil || !slices.Equal(sent.AllowedHosts, have.AllowedHosts) || sent.History != have.History || sent.AutoBackup != have.AutoBackup {
			return true
		}
	}
	return false
}

// doorsIn reads one setting as Load does, which takes a key in any case.
func doorsIn(key string, value any) (doors, error) {
	var d doors
	raw, err := json.Marshal(map[string]any{key: value})
	if err == nil {
		err = json.Unmarshal(raw, &d)
	}
	return d, err
}

// refuseClosed answers a guest at a closed door.
func refuseClosed(w http.ResponseWriter, r *http.Request) {
	code, why := closedFromInstance, "this is not done from another instance; open ArrowLoop on its own address for it"
	if _, opened := kitfortress.Opened(r); opened {
		code, why = closedThroughFortress, "this is not done through the fortress; open ArrowLoop on its own address for it"
	}
	writeJSON(w, http.StatusForbidden, map[string]string{"code": code, "error": why})
}

// guestSides refuses sides a guest may not give a job, unless they are as
// stored. A nil stored is a new job.
func (s *Server) guestSides(entry, stored map[string]any) error {
	if err := s.offSettings(entry, stored); err != nil {
		return err
	}
	for key, v := range entry {
		side, _ := v.(string)
		if !strings.EqualFold(key, "left") && !strings.EqualFold(key, "right") || side == field(stored, key) {
			continue
		}
		if parsed, err := fspath.Parse(strings.TrimSpace(side)); err == nil && namesServer(parsed) {
			return &refusedSide{code: sideServer, side: parsed.Name, why: "this side names a server with settings of its own, which only this instance itself can add to a job. Here, save the server as a target and pick that"}
		}
	}
	return nil
}

// namesServer reports whether a side brings settings along, for a server of
// its own or in place of a saved target's, whose login would then go wherever
// they point.
func namesServer(side fspath.Parsed) bool {
	return strings.HasPrefix(side.Name, ":") || side.Config != nil
}

// offSettings refuses a job on ArrowLoop's settings or their backups unless both
// sides are as stored. A nil stored is a new job.
func (s *Server) offSettings(entry, stored map[string]any) error {
	moved := false
	var sides []string
	for key, v := range entry {
		for _, side := range []string{"left", "right"} {
			if strings.EqualFold(key, side) {
				text, _ := v.(string)
				sides = append(sides, text)
				moved = moved || stored == nil || v != field(stored, side)
			}
		}
	}
	if !moved {
		return nil
	}
	for _, side := range sides {
		if s.onSettings(side) {
			return private(side)
		}
	}
	return nil
}

// onSettings reports whether a side is, holds or lies in ArrowLoop's own
// settings folder, the folder of the automatic backups, which hold the same,
// or on a phone the app's.
func (s *Server) onSettings(side string) bool {
	backups := s.Runner.Config().BackupDir()
	return slices.ContainsFunc(localFolders(side, 8), func(dir string) bool {
		file := config.GetConfigPath()
		return ownfiles.Check(dir) != nil || ownfiles.In(dir) ||
			ownfiles.Under(backups, dir) || ownfiles.Under(dir, backups) || inPhoneApp(file, dir) || abovePhoneApp(file, dir)
	})
}

// phoneApp is a file in the folder Android keeps an app's own files in.
var phoneApp = regexp.MustCompile(`^/data/(?:data|user/\d+)/([^/]+)/`)

// inPhoneApp reports whether dir may lie in the folder of the app that keeps
// file, which also holds the passwords of the app's own servers. A rooted phone
// shows that folder in more places than the app can look into, so the name
// decides.
func inPhoneApp(file, dir string) bool {
	app := phoneApp.FindStringSubmatch(file)
	if app == nil {
		return false
	}
	parts := strings.Split(strings.Trim(path.Clean(filepath.ToSlash(dir)), "/"), "/")
	return parts[0] == "proc" || parts[0] == "data_mirror" || parts[0] == "data" && slices.Contains(parts, app[1])
}

// aboveApps are the folders on a phone that hold those of all apps.
var aboveApps = regexp.MustCompile(`^/(?:data(?:/data|/user(?:_de)?(?:/\d+)?)?)?$`)

// abovePhoneApp reports whether dir holds the folder of the app that keeps
// file.
func abovePhoneApp(file, dir string) bool {
	return phoneApp.MatchString(file) && aboveApps.MatchString(path.Clean(filepath.ToSlash(dir)))
}

// localFolders are the folders on this machine a side lands in, also on a
// marked drive, on a rooted phone's Root target and through targets that wrap
// others, at most deep of them in a row, since they can wrap each other in a
// circle.
func localFolders(side string, deep int) []string {
	side = strings.TrimSpace(side)
	if side == "" || deep == 0 {
		return nil
	}
	if strings.HasPrefix(side, volume.Prefix) {
		// The settings are on no drive that is away.
		dir, err := volume.Resolve(side)
		if err != nil {
			return nil
		}
		return []string{dir}
	}
	backend, _, at, settings, err := rclonefs.ConfigFs(side)
	if err != nil {
		return nil
	}
	if appdata.Root.Holds(side) {
		return []string{filepath.FromSlash(path.Clean("/" + at))}
	}
	if backend.Name == "local" {
		if at == "" {
			return nil
		}
		return []string{at}
	}
	var out []string
	through := func(remote, at string) {
		out = append(out, localFolders(fspath.JoinRootPath(remote, at), deep-1)...)
	}
	if remote, _ := settings.Get("remote"); remote != "" {
		through(remote, at)
	}
	var upstreams rclonefs.SpaceSepList
	if list, _ := settings.Get("upstreams"); upstreams.Set(list) != nil {
		return out
	}
	for _, upstream := range upstreams {
		if backend.Name != "combine" {
			for _, mode := range []string{":ro", ":nc", ":writeback"} {
				upstream = strings.TrimSuffix(upstream, mode)
			}
			through(upstream, at)
			continue
		}
		name, remote, _ := strings.Cut(upstream, "=")
		if top, rest, _ := strings.Cut(at, "/"); top == "" || top == name {
			through(remote, rest)
		}
	}
	return out
}

// keepSides puts a stored side back where entry holds it as forOthers shows
// it.
func keepSides(entry, stored map[string]any) {
	for _, key := range []string{"left", "right"} {
		was, _ := field(stored, key).(string)
		for k, v := range entry {
			if side, _ := v.(string); strings.EqualFold(k, key) && was != "" && strings.TrimSpace(side) == scrub.WithoutParameters(strings.TrimSpace(was)) {
				entry[k] = was
			}
		}
	}
}

// keepsCommandSides refuses another name or side for a job that runs
// commands. They read both from the environment, so a side from elsewhere
// would hand its own path to a command that runs here.
func keepsCommandSides(entry, stored map[string]any) error {
	if !runsCommands(stored) {
		return nil
	}
	for _, key := range []string{"name", "left", "right"} {
		if fmt.Sprint(field(entry, key)) != fmt.Sprint(field(stored, key)) {
			return &refusedSide{code: jobCommands, why: "this job runs commands before or after its runs here, so its name and its sides are changed on this instance itself"}
		}
	}
	return nil
}

// namedOnce refuses an entry with one of keys in two spellings. Load takes a
// key in any case, so the second could count while a check reads the first.
func namedOnce(entry map[string]any, keys ...string) error {
	for _, key := range keys {
		n := 0
		for k := range entry {
			if strings.EqualFold(k, key) {
				n++
			}
		}
		if n > 1 {
			return fmt.Errorf("the job names its %s more than once", key)
		}
	}
	return nil
}
