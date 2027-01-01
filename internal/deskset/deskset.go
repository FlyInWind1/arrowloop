// Package deskset holds the settings that only exist when there is a window.
//
// They live in their own file, apart from the job configuration, so a container
// never carries them and the interface can tell from whether the endpoint
// answers whether to show them.
package deskset

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
)

// Settings is what a person can decide about the window itself.
type Settings struct {
	// Tray asks for an icon in the notification area. Without it the two
	// settings below have nowhere to send the window, so they are cleared too.
	Tray bool `json:"tray"`

	// CloseToTray sends the window to the notification area when the close
	// button is pressed, instead of ending the program. It is off by default
	// because a close button that does not close hides a running program.
	CloseToTray bool `json:"closeToTray"`

	// MinimiseToTray sends the window to the notification area instead of the
	// taskbar when it is minimised.
	MinimiseToTray bool `json:"minimiseToTray"`

	// NotOnBattery holds automatic runs while the machine is on battery. It is
	// a property of this machine rather than of the job, since the same
	// configuration can run on a laptop and a server. Manual runs are never
	// held.
	NotOnBattery bool `json:"notOnBattery"`

	// NotOnMetered does the same for a metered connection such as a phone
	// hotspot.
	NotOnMetered bool `json:"notOnMetered"`

	// Paused holds every automatic run until the person resumes. Only the tray
	// changes it, so saving an unrelated switch on the settings page cannot
	// resume syncing behind somebody's back.
	Paused bool `json:"paused"`

	// AutoUpdate lets the desktop app download a newer release in the
	// background and start it next time. A file that does not name it reads
	// as on, like a fresh install.
	AutoUpdate bool `json:"autoUpdate"`
}

// Words are the tray's few lines in the language the interface shows. The
// translations live in the interface, which sends them here, and they are kept
// so the menu is right on the next start before the interface has loaded.
type Words struct {
	Open    string `json:"open"`
	SyncNow string `json:"syncNow"`
	Pause   string `json:"pause"`
	Resume  string `json:"resume"`
	Quit    string `json:"quit"`
	Paused  string `json:"paused"`
	// Running carries a {count} placeholder.
	Running string `json:"running"`
	Done    string `json:"done"`

	// Held and Note are the notification about a finding. Both carry a {job}
	// placeholder, and Held a {what} one, filled with one of the kinds.
	Held        string `json:"held"`
	Note        string `json:"note"`
	KindDelete  string `json:"kindDelete"`
	KindChange  string `json:"kindChange"`
	KindEmpty   string `json:"kindEmpty"`
	KindFailing string `json:"kindFailing"`
	KindOverdue string `json:"kindOverdue"`
	KindUnusual string `json:"kindUnusual"`
	KindDiffers string `json:"kindDiffers"`
	KindWaiting string `json:"kindWaiting"`
	KindDamaged string `json:"kindDamaged"`

	// Failures are the history's sentences for the kinds of failure
	// internal/failure names, keyed by kind, or by kind and side as in
	// "permissionDenied.right". EngineSaid leads the engine's own words where
	// none of them fits.
	Failures   map[string]string `json:"failures,omitempty"`
	EngineSaid string            `json:"engineSaid"`
}

// Failed says why a failing job's runs failed, from the finding's detail, the
// way the history says it beside the run.
func (w Words) Failed(detail string) string {
	if f := failure.Of(detail); f != nil {
		said, ok := w.Failures[f.Code+"."+f.Params["side"]]
		if !ok {
			said, ok = w.Failures[f.Code]
		}
		if ok {
			// What a command printed or which files were left; a VPN's own
			// English is left to the history.
			if out := f.Params["output"]; out != "" && !strings.HasPrefix(f.Code, "vpn") {
				return said + " " + out
			}
			return said
		}
	}
	lead := w.EngineSaid
	if lead == "" {
		lead = DefaultWords().EngineSaid
	}
	return lead + " " + detail
}

// Found is the sentence a notification says about a finding. Words an older
// interface never handed over are said in English.
func (w Words) Found(job, kind string, held bool) string {
	said := DefaultWords()
	pick := func(have, fallback string) string {
		if have == "" {
			return fallback
		}
		return have
	}
	what := map[string]string{
		"delete":  pick(w.KindDelete, said.KindDelete),
		"change":  pick(w.KindChange, said.KindChange),
		"empty":   pick(w.KindEmpty, said.KindEmpty),
		"failing": pick(w.KindFailing, said.KindFailing),
		"overdue": pick(w.KindOverdue, said.KindOverdue),
		"unusual": pick(w.KindUnusual, said.KindUnusual),
		"differs": pick(w.KindDiffers, said.KindDiffers),
		"waiting": pick(w.KindWaiting, said.KindWaiting),
		"damaged": pick(w.KindDamaged, said.KindDamaged),
	}[kind]
	if !held {
		return strings.ReplaceAll(pick(w.Note, said.Note), "{job}", job) + ": " + what
	}
	text := strings.ReplaceAll(pick(w.Held, said.Held), "{job}", job)
	return strings.ReplaceAll(text, "{what}", what)
}

// DefaultWords is English, for a first start before the interface has said
// which language it shows.
func DefaultWords() Words {
	return Words{
		Open:    "Open",
		SyncNow: "Force sync",
		Pause:   "Pause sync",
		Resume:  "Resume sync",
		Quit:    "Quit",
		Paused:  "Sync is paused",
		Running: "jobs running: {count}",
		Done:    "done",

		Held:        `"{job}" is held: {what}`,
		Note:        `A note about "{job}"`,
		KindDelete:  "Mass deletion",
		KindChange:  "Mass change",
		KindEmpty:   "Empty side",
		KindFailing: "Failing repeatedly",
		KindOverdue: "Overdue",
		KindUnusual: "Unusual run",
		KindDiffers: "Sides still differ",
		KindWaiting: "Deletions waiting",
		KindDamaged: "The check found damaged files",
		EngineSaid:  "The engine reported:",
	}
}

// Default is what a fresh install gets: an icon in the notification area, both
// buttons doing what their labels say, and updates.
func Default() Settings { return Settings{Tray: true, AutoUpdate: true} }

// Size is a window's width and height.
type Size struct {
	Width  int `json:"width"`
	Height int `json:"height"`
}

// Place is where a window was left. Size and position are those it returns to
// when it is no longer maximised.
type Place struct {
	X int `json:"x"`
	Y int `json:"y"`
	// Placed is whether X and Y were ever known.
	Placed    bool `json:"placed"`
	Width     int  `json:"width"`
	Height    int  `json:"height"`
	Maximised bool `json:"maximised"`
}

// file is window.json. The settings stay at the top level, where every
// earlier version wrote them.
type file struct {
	Settings
	Words *Words `json:"words,omitempty"`
	// Activity is the size the small window at the tray icon was left at.
	Activity *Size `json:"activity,omitempty"`
	// Main is where the main window was left.
	Main *Place `json:"main,omitempty"`
	// InTray says the main window was in the notification area.
	InTray bool `json:"inTray,omitempty"`
	// Zoom is the size of the main window's interface, absent until somebody
	// changes it.
	Zoom float64 `json:"zoom,omitempty"`
}

// Store is the settings file. The window reads it on close while the interface
// writes it from another goroutine, hence the lock.
type Store struct {
	mu       sync.RWMutex
	path     string
	now      Settings
	words    Words
	activity *Size
	main     *Place
	inTray   bool
	zoom     float64
	watches  []func()
	// autoUpdatePath is the file set by KeepAutoUpdateIn, or "".
	autoUpdatePath string
}

// Open reads the settings beside the given configuration file. A missing,
// unreadable or corrupt file yields the defaults.
func Open(configPath string) *Store {
	s := &Store{
		path:  filepath.Join(filepath.Dir(configPath), "window.json"),
		now:   Default(),
		words: DefaultWords(),
	}
	body, err := os.ReadFile(s.path)
	if err != nil {
		return s
	}
	// Decoded over the defaults, so a setting added after the file was written
	// keeps its default. Every version wrote the three window switches.
	read := file{Settings: Default()}
	if err := json.Unmarshal(body, &read); err != nil {
		return s
	}
	s.now = read.Settings
	if read.Words != nil {
		s.words = *read.Words
	}
	s.activity = read.Activity
	s.main = read.Main
	s.inTray = read.InTray
	s.zoom = read.Zoom
	return s
}

// KeepAutoUpdateIn reads and writes the AutoUpdate switch in its own file at
// path. An installed copy on Windows is updated by a task that runs as the
// system rather than as any user, and reads the switch from there.
func (s *Store) KeepAutoUpdateIn(path string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.autoUpdatePath = path
	s.now.AutoUpdate = ReadAutoUpdate(path)
}

// autoUpdateFile is the file KeepAutoUpdateIn names. The installer writes it
// with the language its welcome page chose, which the switch must not wipe.
type autoUpdateFile struct {
	AutoUpdate bool   `json:"autoUpdate"`
	Language   string `json:"language,omitempty"`
}

// ReadAutoUpdate reads the switch from a file KeepAutoUpdateIn named. A
// missing, unreadable or corrupt file reads as on, like a fresh install.
func ReadAutoUpdate(path string) bool {
	body, err := os.ReadFile(path)
	if err != nil {
		return true
	}
	f := autoUpdateFile{AutoUpdate: true}
	if json.Unmarshal(body, &f) != nil {
		return true
	}
	return f.AutoUpdate
}

// ReadLanguage reads the language an installer wrote into the file at path, or
// "" when it names none. Only a code of two small letters passes, since the
// window hands it on in the interface's address.
func ReadLanguage(path string) string {
	body, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	var f struct {
		Language string `json:"language"`
	}
	if json.Unmarshal(body, &f) != nil || !isLanguageCode(f.Language) {
		return ""
	}
	return f.Language
}

func isLanguageCode(code string) bool {
	if len(code) != 2 {
		return false
	}
	for _, r := range code {
		if r < 'a' || r > 'z' {
			return false
		}
	}
	return true
}

// writeAutoUpdate sets the switch in the shared file and keeps its other keys.
func writeAutoUpdate(path string, on bool) error {
	return writeField(path, "autoUpdate", on)
}

// RequestUpdate leaves the time of an Update now in the file KeepAutoUpdateIn
// named. The task that updates the copy installed for all users runs as the
// system account, and this file is all it reads of what a user wants.
func (s *Store) RequestUpdate(at time.Time) error {
	s.mu.RLock()
	path := s.autoUpdatePath
	s.mu.RUnlock()
	if path == "" {
		return errors.New("no shared file to leave an update request in")
	}
	return writeField(path, "updateRequested", at.UTC().Format(time.RFC3339Nano))
}

// UpdateRequested returns when RequestUpdate last asked for an update in the
// file at path, or the zero time.
func UpdateRequested(path string) time.Time {
	body, err := os.ReadFile(path)
	if err != nil {
		return time.Time{}
	}
	var f struct {
		UpdateRequested string `json:"updateRequested"`
	}
	if json.Unmarshal(body, &f) != nil {
		return time.Time{}
	}
	at, err := time.Parse(time.RFC3339Nano, f.UpdateRequested)
	if err != nil {
		return time.Time{}
	}
	return at
}

// writeField rewrites one key of the shared file in place and keeps the
// others, such as the installer's language. Its folder belongs to the
// administrators and only the file is open to every user, so there is nowhere
// to put a temporary file.
func writeField(path, key string, value any) error {
	fields := map[string]json.RawMessage{}
	if old, err := os.ReadFile(path); err == nil && json.Unmarshal(old, &fields) != nil {
		fields = map[string]json.RawMessage{}
	}
	raw, err := json.Marshal(value)
	if err != nil {
		return err
	}
	fields[key] = raw
	body, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	if err := os.WriteFile(path, append(body, '\n'), 0o644); err != nil {
		return fmt.Errorf("write %s: %w", path, err)
	}
	return nil
}

// Get returns the current settings.
func (s *Store) Get() Settings {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.now
}

// Words returns the tray's lines.
func (s *Store) Words() Words {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.words
}

// ActivitySize returns the size the small window at the tray icon was left
// at, and false while nobody has resized it.
func (s *Store) ActivitySize() (Size, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.activity == nil {
		return Size{}, false
	}
	return *s.activity, true
}

// SetActivitySize keeps the small window's size for the next start. No
// setting depends on it, so the watchers are not told.
func (s *Store) SetActivitySize(size Size) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.activity = &size
	return s.write()
}

// MainPlace returns where the main window was left, and false before it has
// been open once.
func (s *Store) MainPlace() (Place, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.main == nil {
		return Place{}, false
	}
	return *s.main, true
}

// SetMainPlace keeps the main window's place for the next time it opens. No
// setting depends on it, so the watchers are not told.
func (s *Store) SetMainPlace(place Place) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.main = &place
	return s.write()
}

// InTray reports whether the main window was in the notification area when
// the program last said where it was.
func (s *Store) InTray() bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.inTray
}

// SetInTray records where the main window is. A program ended from outside
// cannot say so on its way out, so every move is written. No setting depends
// on it, so the watchers are not told.
func (s *Store) SetInTray(on bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.inTray == on {
		return nil
	}
	s.inTray = on
	return s.write()
}

// Zoom returns the size of the main window's interface, 1 being its own.
func (s *Store) Zoom() float64 {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return NearestZoom(s.zoom)
}

// SetZoom keeps the size of the main window's interface, the nearest of
// ZoomSteps, and tells the watchers so the window follows.
func (s *Store) SetZoom(zoom float64) error {
	return s.change(func() { s.zoom = NearestZoom(zoom) })
}

// Watch registers a function called after every change, from the goroutine
// that made it. The desktop shell uses it to follow the settings page without
// a restart.
func (s *Store) Watch(f func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.watches = append(s.watches, f)
}

// Set stores what the settings page decides. The pause belongs to the tray and
// is carried over, whatever the page sent.
func (s *Store) Set(next Settings) error {
	return s.change(func() {
		if !next.Tray {
			next.CloseToTray = false
			next.MinimiseToTray = false
		}
		next.Paused = s.now.Paused
		s.now = next
	})
}

// SetPaused holds or releases every automatic run.
func (s *Store) SetPaused(on bool) error {
	return s.change(func() { s.now.Paused = on })
}

// SetWords stores the tray's lines in the interface's language.
func (s *Store) SetWords(w Words) error {
	return s.change(func() { s.words = w })
}

// change applies one edit under the lock, writes the file, and tells the
// watchers once the lock is released, so a watcher may read the store.
func (s *Store) change(edit func()) error {
	s.mu.Lock()
	wasAuto := s.now.AutoUpdate
	edit()
	var err error
	if s.autoUpdatePath != "" && s.now.AutoUpdate != wasAuto {
		// When the file refuses the change, the page goes on showing the
		// switch as the updates see it.
		if err = writeAutoUpdate(s.autoUpdatePath, s.now.AutoUpdate); err != nil {
			s.now.AutoUpdate = wasAuto
		}
	}
	if werr := s.write(); err == nil {
		err = werr
	}
	watches := append([]func(){}, s.watches...)
	s.mu.Unlock()

	for _, f := range watches {
		f()
	}
	return err
}

// write replaces the file in one step, so a crash leaves the old settings
// rather than half of the new ones. The caller holds the lock.
func (s *Store) write() error {
	words := s.words
	body, err := json.MarshalIndent(file{Settings: s.now, Words: &words, Activity: s.activity, Main: s.main, InTray: s.inTray, Zoom: s.zoom}, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return fmt.Errorf("prepare %s: %w", filepath.Dir(s.path), err)
	}
	tmp := s.path + ".writing"
	if err := os.WriteFile(tmp, append(body, '\n'), 0o644); err != nil {
		return fmt.Errorf("write %s: %w", tmp, err)
	}
	if err := fsretry.Rename(tmp, s.path); err != nil {
		os.Remove(tmp)
		return fmt.Errorf("replace %s: %w", s.path, err)
	}
	return nil
}
