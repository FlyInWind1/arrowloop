// Package job turns a configuration file into runnable sync jobs.
package job

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"reflect"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/notify/legacy"
	"github.com/robfig/cron/v3"
	"golang.org/x/text/collate"
	"golang.org/x/text/language"

	"github.com/junkerderprovinz/arrowloop/internal/appdata"
	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/container"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/filter"
	"github.com/junkerderprovinz/arrowloop/internal/jobid"
	"github.com/junkerderprovinz/arrowloop/internal/notify"
	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/shares"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
)

// Config is the whole file.
type Config struct {
	Jobs []Job `json:"jobs"`

	// Groups are the headings the list gathers jobs under, in their order.
	Groups []Group `json:"groups,omitempty"`

	// History is where run records go. Empty means alongside the config file.
	History string `json:"history,omitempty"`

	// BwLimit is process-wide because rclone's token bucket is. It takes
	// rclone's syntax, so "1M" or a timetable like "08:00,512k 19:00,off".
	BwLimit string `json:"bwlimit,omitempty"`

	// HistoryKeep is how long a run record is kept. Empty means ninety days,
	// and "0" keeps them for ever.
	HistoryKeep string `json:"historyKeep,omitempty"`

	// ParallelJobs is how many jobs may run at once. The default is one,
	// because two jobs share one line and one disk and mostly slow each other
	// down.
	ParallelJobs int `json:"parallelJobs,omitempty"`

	// PauseAutomatic holds every job's automatic runs, as pausing each one
	// would, and leaves the jobs' own pause alone. A job still runs when it is
	// started by hand.
	PauseAutomatic bool `json:"pauseAutomatic,omitempty"`

	Notify Notify `json:"notify,omitempty"`

	// Retry is what happens after a scheduled run fails.
	Retry Retry `json:"retry,omitempty"`

	// Anomalies is what the engine reports about a job beyond a failed run.
	Anomalies Anomalies `json:"anomalies,omitempty"`

	// ExcludeSets are reusable pattern lists that a job asks for by name. The
	// lists read from the lists folder are among them.
	ExcludeSets map[string][]string `json:"excludeSets,omitempty"`

	// Language is the interface language the phone app was set to. It lives
	// here because the app reads it from the engine at start, and a settings
	// backup carries this file. Empty means the phone's own.
	Language string `json:"language,omitempty"`

	// SpeedUnit is how the phone app shows a speed: "bits" for Mbit/s,
	// "bytes" or empty for MB/s.
	SpeedUnit string `json:"speedUnit,omitempty"`

	// KeepJobOrder lists the jobs in the order the file holds them rather than
	// by name. The interface sets it when somebody first moves a job.
	KeepJobOrder bool `json:"keepJobOrder,omitempty"`

	// AutoBackup is the copy of this file the engine keeps on its own.
	AutoBackup AutoBackup `json:"autoBackup,omitempty"`

	// AutoCheck is the check of every job's files the engine makes on its own.
	AutoCheck AutoCheck `json:"autoCheck,omitempty"`

	// UpdateCheck has a container ask GitHub once a day whether a newer
	// release is out and report it. A container is updated the way it was
	// deployed, so this only asks.
	UpdateCheck bool `json:"updateCheck,omitempty"`

	// Shares are the folders this instance shares with the other instances
	// of its group.
	Shares []shares.Share `json:"shares,omitempty"`

	// AllowedHosts are the names beyond those of the home network under which
	// the interface answers while it asks for no password.
	AllowedHosts []string `json:"allowedHosts,omitempty"`

	// dir is where the file was read from, so relative paths inside it are
	// relative to the file.
	dir string
	// path and raw let the editor write the file back without losing anything
	// it did not touch.
	path string
	raw  []byte

	// retired lists field names in the file that this program no longer
	// understands, so a caller can say what was ignored.
	retired []string

	// fileLists are the shared lists read from the lists folder, and
	// listStamp what that folder held when they were read.
	fileLists map[string][]string
	listStamp string

	// unsettled is set when a job in the file had no id of its own, or one
	// an earlier job had, or no creation time, so Load writes what it gave
	// them back.
	unsettled bool

	// guessed holds the ids of the jobs load dated by the file, which
	// Backdate may move to an earlier first run.
	guessed map[string]bool

	// converted is set when the file holds settings in the shape of an older
	// version, which load reads in today's and Load writes back that way.
	converted bool
}

// Retry is what a scheduled run does after it fails: a few more tries, each
// after a longer wait, and then the job waits for its next scheduled time.
//
// Without the limit a failed job stays due and runs at every tick, which on a
// phone spends a night's battery on a remote that is still down. It is
// engine-wide because patience after a failure depends on the machine, not on
// a folder pair.
type Retry struct {
	// Attempts is how many further tries a failed job gets before it waits for
	// its next scheduled time. Zero means none; nil means the default.
	Attempts *int `json:"attempts,omitempty"`

	// Wait is how long to wait before the first further try. Each try after
	// that waits twice as long. Empty means the default.
	Wait string `json:"wait,omitempty"`
}

// Defaults for the retry policy. Three tries starting at five minutes are over
// inside forty minutes, so a nightly job still has the night to finish in.
const (
	DefaultRetryAttempts = 3
	DefaultRetryWait     = 5 * time.Minute
)

// RetryCap stops the doubling from putting the last try days out.
const RetryCap = 6 * time.Hour

// AttemptCount is Retry.Attempts with the default applied. A negative number
// means none rather than an error, so the program still starts over it.
func (r Retry) AttemptCount() int {
	if r.Attempts == nil {
		return DefaultRetryAttempts
	}
	if *r.Attempts < 0 {
		return 0
	}
	return *r.Attempts
}

// WaitFor is how long to wait before try number n, counting from one. The wait
// doubles up to RetryCap, and an unparseable or non-positive wait falls back to
// the default.
func (r Retry) WaitFor(n int) time.Duration {
	base := DefaultRetryWait
	if raw := strings.TrimSpace(r.Wait); raw != "" {
		if d, err := time.ParseDuration(raw); err == nil && d > 0 {
			base = d
		}
	}
	if n < 1 {
		n = 1
	}
	wait := base
	for i := 1; i < n; i++ {
		wait *= 2
		if wait >= RetryCap {
			return RetryCap
		}
	}
	return wait
}

// Anomalies sets the two notes that hold nothing, and who is told about a
// finding. The brakes that hold a job are settings of the job itself, since
// what is implausible depends on the folder.
type Anomalies struct {
	// Off switches the notes off. The brakes keep holding, since they are the
	// safety net's and have limits of their own; a held job is then answered
	// on its own page.
	Off bool `json:"off,omitempty"`

	// FailingAfter is how many failed runs in a row make a note. Zero means
	// never; nil means the default.
	FailingAfter *int `json:"failingAfter,omitempty"`

	// OverdueDays is how many days a scheduled job may miss its turn before
	// it makes a note. Zero means never; nil means the default.
	OverdueDays *int `json:"overdueDays,omitempty"`

	// Unusual says whether a run far outside what its job usually does makes
	// a note. Nil means it does.
	Unusual *bool `json:"unusual,omitempty"`

	// NotifyHeld and NotifyNotes say whether a held job and a note are sent
	// where runs report to. Nil means the default, which tells about a held
	// job and stays quiet about a note.
	NotifyHeld  *bool `json:"notifyHeld,omitempty"`
	NotifyNotes *bool `json:"notifyNotes,omitempty"`
}

// Defaults for the notes. Three failures in a row are past the retries of one
// scheduled turn, and two days cover a weekend the machine spent switched off.
const (
	DefaultFailingAfter = 3
	DefaultOverdueDays  = 2
)

// FailingCount is FailingAfter with the default applied. Zero means the note
// is off.
func (a Anomalies) FailingCount() int {
	if a.Off {
		return 0
	}
	if a.FailingAfter == nil {
		return DefaultFailingAfter
	}
	return max(*a.FailingAfter, 0)
}

// OverdueAfter is OverdueDays as a duration with the default applied. Zero
// means the note is off.
func (a Anomalies) OverdueAfter() time.Duration {
	if a.Off {
		return 0
	}
	days := DefaultOverdueDays
	if a.OverdueDays != nil {
		days = max(*a.OverdueDays, 0)
	}
	return time.Duration(days) * 24 * time.Hour
}

// ReportsUnusual reports whether an unusual run makes a note.
func (a Anomalies) ReportsUnusual() bool {
	return !a.Off && (a.Unusual == nil || *a.Unusual)
}

// Tells reports whether a finding is worth a message: a held job unless that
// was switched off, a note only when it was switched on.
func (a Anomalies) Tells(held bool) bool {
	if held {
		return a.NotifyHeld == nil || *a.NotifyHeld
	}
	return !a.Off && a.NotifyNotes != nil && *a.NotifyNotes
}

// AutoCheck says whether the engine compares the content of every job's files
// once a month. It is on unless switched off, since a file that went bad is
// only noticed when somebody needs it.
type AutoCheck struct {
	Off bool `json:"off,omitempty"`
}

// On reports whether the engine makes the checks at all.
func (c AutoCheck) On() bool { return !c.Off }

// AutoBackup says how often and at what time the engine copies this file into
// a backup folder, and how many copies it keeps. It is on unless switched off,
// since nobody thinks of a backup until they need one.
type AutoBackup struct {
	Off bool `json:"off,omitempty"`

	// EveryDays is how many days pass between two backups. Zero means the
	// default.
	EveryDays int `json:"everyDays,omitempty"`

	// At is the time of day the backup is due, as HH:MM on the engine's own
	// clock. Empty means DefaultBackupAt.
	At string `json:"at,omitempty"`

	// Keep is how many backups stay in the folder. Zero means the default.
	Keep int `json:"keep,omitempty"`

	// Folder is where the backups go. Empty means DefaultBackupDir beside
	// this file, and a relative path is relative to the file.
	Folder string `json:"folder,omitempty"`

	// Credentials says whether the sign-ins of the targets go into backups
	// and exports, sealed with the password. Nil means true, so a
	// file from before the setting keeps them where a password was set.
	Credentials *bool `json:"credentials,omitempty"`
}

// The backup defaults are a week of daily copies. The limits stop a typo from
// leaving the schedule on while nothing is ever written, or from filling a disk.
const (
	DefaultBackupEveryDays = 1
	DefaultBackupAt        = "03:00"
	DefaultBackupKeep      = 7
	DefaultBackupDir       = "backups"
	maxBackupEveryDays     = 365
	maxBackupKeep          = 1000
)

// maxMinAgeDays is a century, far past any photo worth keeping on a phone and
// far short of the days a time.Duration can count.
const maxMinAgeDays = 36500

// A run waits for a lost connection for at least as long as the pause before
// its first try, and for up to four days, which covers a long weekend.
const (
	minReconnectFor = 5 * time.Second
	maxReconnectFor = 100 * time.Hour
)

// On reports whether automatic backups are made.
func (b AutoBackup) On() bool { return !b.Off }

// Schedule is when the backups are due, with the defaults for what is left
// out.
func (b AutoBackup) Schedule() autobackup.Schedule {
	days := b.EveryDays
	if days < 1 {
		days = DefaultBackupEveryDays
	}
	at := b.At
	if at == "" {
		at = DefaultBackupAt
	}
	// Load refused any other time, so this only ever reads a valid one.
	clock, _ := parseClock(at)
	return autobackup.Schedule{EveryDays: min(days, maxBackupEveryDays), Hour: clock.Hour(), Minute: clock.Minute()}
}

func (b AutoBackup) check() error {
	if b.At == "" {
		return nil
	}
	if _, err := parseClock(b.At); err != nil {
		return fmt.Errorf("autoBackup says at %q; it has to be a time of day from 00:00 to 23:59, such as %s", b.At, DefaultBackupAt)
	}
	return nil
}

func parseClock(s string) (time.Time, error) {
	return time.Parse("15:04", s)
}

// KeepsCredentials reports whether the sign-ins of the targets go into
// backups and exports. They still need a password to go in.
func (b AutoBackup) KeepsCredentials() bool { return b.Credentials == nil || *b.Credentials }

// KeepCount is Keep with the default for anything below one, since keeping
// none would delete the backup just written.
func (b AutoBackup) KeepCount() int {
	if b.Keep < 1 {
		return DefaultBackupKeep
	}
	return min(b.Keep, maxBackupKeep)
}

// BackupDir is the folder automatic backups go to.
func (c *Config) BackupDir() string {
	if c.AutoBackup.Folder == "" {
		return filepath.Join(c.dir, DefaultBackupDir)
	}
	return c.resolve(c.AutoBackup.Folder)
}

// KeepHistoryFor is HistoryKeep as a duration, with the default applied. The
// second value is false for "keep for ever", which a zero duration could not
// tell apart from unset.
func (c *Config) KeepHistoryFor() (time.Duration, bool) {
	raw := strings.TrimSpace(c.HistoryKeep)
	if raw == "" {
		return 90 * 24 * time.Hour, true
	}
	d, err := time.ParseDuration(raw)
	if err != nil || d < 0 {
		// A typo must not switch off pruning.
		return 90 * 24 * time.Hour, true
	}
	if d == 0 {
		return 0, false
	}
	return d, true
}

// VPNTunnel is the id of a tunnel of the VPN settings. A file from before
// there could be several says true, which reads as FormerVPN until the engine
// puts in the tunnel that was in use then.
type VPNTunnel string

// FormerVPN is the tunnel a job of such a file goes through.
const FormerVPN VPNTunnel = "true"

// UnmarshalJSON reads an id, and true or false from an older file.
func (v *VPNTunnel) UnmarshalJSON(data []byte) error {
	var on bool
	if err := json.Unmarshal(data, &on); err == nil {
		*v = ""
		if on {
			*v = FormerVPN
		}
		return nil
	}
	var id string
	if err := json.Unmarshal(data, &id); err != nil {
		return fmt.Errorf("vpn: %w", err)
	}
	*v = VPNTunnel(id)
	return nil
}

// MarshalJSON writes FormerVPN back as the file had it.
func (v VPNTunnel) MarshalJSON() ([]byte, error) {
	if v == FormerVPN {
		return []byte("true"), nil
	}
	return json.Marshal(string(v))
}

// AtStart says whether a job runs when the program starts: not at all, every
// time, or only when it is due, as run-due would decide.
type AtStart string

const (
	AtStartAlways  AtStart = "always"
	AtStartWhenDue AtStart = "due"
)

// UnmarshalJSON reads "due", and true or false from before there was a choice.
func (a *AtStart) UnmarshalJSON(data []byte) error {
	var on bool
	if err := json.Unmarshal(data, &on); err == nil {
		*a = ""
		if on {
			*a = AtStartAlways
		}
		return nil
	}
	var s string
	if err := json.Unmarshal(data, &s); err != nil || s != string(AtStartWhenDue) {
		return fmt.Errorf("runAtStart is %s; it has to be true, false or \"due\"", data)
	}
	*a = AtStartWhenDue
	return nil
}

// MarshalJSON writes AtStartAlways as true, which every version reads.
func (a AtStart) MarshalJSON() ([]byte, error) {
	if a == AtStartAlways {
		return []byte("true"), nil
	}
	return json.Marshal(string(a))
}

// Notify says where messages go: one channel per destination, in the format
// of the kit's notify package, Shoutrrr's beside the kit's kinds. A file from
// before the list holds one block per service instead, which is read into
// channels as the kit's legacy package reads it, and Load then writes the
// channels beside those keys.
type Notify struct {
	Channels []notify.Channel `json:"channels"`

	// older marks channels read from the blocks of an older file, and changed
	// a file that has such blocks beside channels that differ from theirs.
	older, changed bool
}

// UnmarshalJSON reads either shape. Once a file has a channel list, the
// older keys beside it are not read.
func (n *Notify) UnmarshalJSON(data []byte) error {
	var keys map[string]json.RawMessage
	if err := json.Unmarshal(data, &keys); err != nil {
		return err
	}
	for k, raw := range keys {
		if !strings.EqualFold(k, "channels") {
			continue
		}
		dec := json.NewDecoder(bytes.NewReader(raw))
		dec.DisallowUnknownFields()
		*n = Notify{}
		if err := dec.Decode(&n.Channels); err != nil {
			return fmt.Errorf("notify channels: %w", err)
		}
		delete(keys, k)
		n.changed = len(keys) > 0 && !sameAsOlder(n.Channels, keys)
		return nil
	}
	channels, err := legacy.FromNested(data)
	if err != nil {
		return fmt.Errorf("notify: %w", err)
	}
	*n = Notify{Channels: notify.FromKit(channels), older: len(channels) > 0}
	return nil
}

// sameAsOlder reports whether channels are the ones the older keys give.
func sameAsOlder(channels []notify.Channel, keys map[string]json.RawMessage) bool {
	block, err := json.Marshal(keys)
	if err != nil {
		return false
	}
	older, err := legacy.FromNested(block)
	return err == nil && slices.EqualFunc(channels, notify.FromKit(older), func(a, b notify.Channel) bool { return reflect.DeepEqual(a, b) })
}

// check refuses a channel list that is not one: an unknown service, two
// channels under one id, a "when" that means nothing. What a channel still
// lacks is not checked here, since the settings page saves a channel while
// it is being filled in; such a channel stays quiet until it is complete.
func (n Notify) check() error {
	shape := make([]notify.Channel, len(n.Channels))
	for i, c := range n.Channels {
		c.Enabled = false
		shape[i] = c
	}
	return notify.Validate(shape)
}

// Job is one pairing of two ends.
type Job struct {
	// ID stays with the job through every rename, and the job's runs and
	// findings are kept under it. Load gives a job without one an id and
	// writes it back.
	ID    string `json:"id,omitempty"`
	Name  string `json:"name"`
	Left  string `json:"left"`
	Right string `json:"right"`
	State string `json:"state"`

	// Schedule is a cron expression. Empty, the job runs only when somebody
	// asks for it by name.
	Schedule string `json:"schedule,omitempty"`

	// Watch runs the job when a local side changes. It does not replace the
	// schedule: a watcher that misses an event cannot know it did, and the
	// schedule catches what it missed.
	Watch bool `json:"watch,omitempty"`

	// WatchSettle is how long the tree must stay quiet before a change counts,
	// so copying a folder in starts one run rather than one per file.
	WatchSettle string `json:"watchSettle,omitempty"`

	// RunAtStart runs the job once when the program starts, so a machine that
	// was off overnight does not wait for the next scheduled turn. It fires
	// once per program start, never on a configuration reload.
	RunAtStart AtStart `json:"runAtStart,omitempty"`

	Disabled bool `json:"disabled,omitempty"`

	// KeepVersions keeps the last N contents of a file that gets overwritten,
	// under the same reserved directory the trash uses. It is off by default,
	// since most trees are never edited in place and a copy of every overwrite
	// would double them.
	KeepVersions int `json:"keepVersions,omitempty"`

	// ReportOnly plans on every automatic turn and writes the result to the
	// run log without applying anything. A run started by hand applies
	// normally.
	ReportOnly bool `json:"reportOnly,omitempty"`

	// NoTrash deletes outright instead of moving into the side's own trash, so
	// no .arrowloop folder appears inside the synced tree. It is negative so
	// that the zero value keeps the trash. With it on, a deletion and the
	// losing side of a conflict are final.
	NoTrash bool `json:"noTrash,omitempty"`

	// NewerWins settles every conflict for the version changed last instead
	// of keeping both, and sends the other version to the trash.
	NewerWins bool `json:"newerWins,omitempty"`

	// IgnoreDenied keeps a file the job has no permission for from failing a
	// run when it is left for later twice in a row. Such a file is still left
	// alone and listed with its reason.
	IgnoreDenied bool `json:"ignoreDenied,omitempty"`

	// CheckAfterRun lists both sides again once a run is done, carries what
	// is still to do in one more pass and leaves what still differs for later
	// by name. See engine.CheckAfter.
	CheckAfterRun bool `json:"checkAfterRun,omitempty"`

	Exclude           []string `json:"exclude,omitempty"`
	NoDefaultExcludes bool     `json:"noDefaultExcludes,omitempty"`

	// Include narrows the job to the files these patterns match. Empty takes
	// every file, and an exclusion still wins over it.
	Include []string `json:"include,omitempty"`

	// ExcludeSets names shared lists, defined under excludeSets at the top of
	// the file, whose patterns this job keeps out. They are added to Exclude
	// rather than replacing it. An undefined name is an error at load, because
	// a filter that silently matches nothing syncs what it was meant to keep
	// out.
	ExcludeSets []string `json:"excludeSets,omitempty"`

	// IncludeSets names shared lists from the same place whose patterns this
	// job takes, added to Include. A job whose inclusions all come from lists
	// that are empty takes no files, never every file.
	IncludeSets []string `json:"includeSets,omitempty"`

	// Direction says which way this job may write: "both" (the default),
	// "leftToRight" or "rightToLeft". A one-way job still compares both sides
	// to know what changed.
	Direction string `json:"direction,omitempty"`

	// Mode is what a one-way job does beyond copying: "sync" (the default,
	// which deletes nothing), "mirror" (the destination becomes an exact copy),
	// "move" (a file leaves the source once it has landed on the other side) or
	// "once" (a file is sent once, whatever becomes of it on the other side).
	// It is separate from Direction because it answers a separate question.
	Mode string `json:"mode,omitempty"`

	// MinAgeDays keeps a file on the source of a one-way job until it is this
	// many days old, so recent photos stay on the phone for a while. Zero
	// sends every file. A two-way job is refused it, because a file kept out
	// of sight on one side would look deleted there.
	MinAgeDays int `json:"minAgeDays,omitempty"`

	QuietPeriod string `json:"quietPeriod,omitempty"`
	ModWindow   string `json:"modWindow,omitempty"`
	// CompareBy is "size", "content" or "name", or "auto" or empty for checksums
	// where a side keeps them and size and time elsewhere.
	CompareBy string `json:"compareBy,omitempty"`
	Transfers int    `json:"transfers,omitempty"`

	EmptyDirs bool `json:"emptyDirs,omitempty"`
	Metadata  bool `json:"metadata,omitempty"`

	// Links keeps a symlink on a local or SFTP side a symlink on the other
	// side, instead of naming it as something the job does not carry or
	// copying what it points at. See engine.Options.Links.
	Links bool `json:"links,omitempty"`

	// BrakePercent, ChangePercent and BrakeFloor are pointers because "0"
	// switches a brake off, and that has to be typed on purpose.
	BrakePercent  *int `json:"brakePercent,omitempty"`
	ChangePercent *int `json:"changePercent,omitempty"`
	BrakeFloor    *int `json:"brakeFloor,omitempty"`

	// EmptyGuard holds a run that finds a side empty which held files before.
	// Left out it is on, as for every job from before it could be switched off.
	EmptyGuard *bool `json:"emptyGuard,omitempty"`

	// ConfirmDeletes lets every deletion wait until somebody confirms it in the
	// preview, while a run carries everything else.
	ConfirmDeletes bool `json:"confirmDeletes,omitempty"`

	// ReconnectFor is how long a run waits for a lost connection to a side
	// before it stops. Left out, it takes the engine's own, three minutes.
	ReconnectFor string `json:"reconnectFor,omitempty"`

	// FoldCase overrides what the two backends say about case sensitivity.
	// The engine folds when either side cannot tell "Bild.jpg" from
	// "bild.jpg", but a Windows share mounted on Linux reports itself
	// case-sensitive and is not, and the pair then grows by one file per run.
	// It is decided per pair, because one folding side against a matching that
	// does not fold makes the engine oscillate.
	FoldCase *bool `json:"foldCase,omitempty"`

	// VPN names the tunnel of the VPN settings every connection the job's
	// runs make goes through, "" for none. The tunnel comes up for the run
	// and goes down after the last run that needs it. A run whose tunnel does
	// not come up fails rather than syncing over the machine's own network.
	VPN VPNTunnel `json:"vpn,omitempty"`

	// NoMobile and NoRoaming keep the automatic runs off mobile data, which a
	// metered hotspot counts as, and off a foreign network. Wifis names the
	// only wifis they use, empty for any. The first two wait for what a phone
	// reports, while the desktop app can tell the wifi as well. On a server
	// none of them hold anything.
	NoMobile  bool     `json:"noMobile,omitempty"`
	NoRoaming bool     `json:"noRoaming,omitempty"`
	Wifis     []string `json:"wifis,omitempty"`

	// Before and After are shell commands run around every run of the job.
	// Before failing cancels the run. They can only be written in the file
	// itself: every save from the interface keeps what the file on disk says,
	// since anybody who can reach the interface could otherwise run anything
	// on this machine.
	Before string `json:"before,omitempty"`
	After  string `json:"after,omitempty"`

	// Then is the id or name of the job that starts once a run of this one
	// ends well. A failed or stopped run ends the chain there.
	Then string `json:"then,omitempty"`

	// Group is the id of the group the job is listed in.
	Group string `json:"group,omitempty"`

	// Color is one of Colors or a mixed #rrggbb, for the job's row in the list.
	Color string `json:"color,omitempty"`

	// Created is when the job was first saved, in RFC 3339, for the list's
	// sort by creation. The engine sets it; see created.go.
	Created string `json:"created,omitempty"`

	refused error
}

// Refused says why the job cannot run as it is written, or is nil. Such a job
// is loaded with the others, so one bad job does not stop all of them, and
// every run of it fails with this reason.
func (j Job) Refused() error { return j.refused }

// IncludesNothing reports whether the job asks for shared lists to include and
// they, with its own inclusions, came out empty, so it takes no files.
func (j Job) IncludesNothing() bool {
	return len(j.IncludeSets) > 0 && len(j.Include) == 0
}

// Key is what the job's runs and findings are kept under.
func (j Job) Key() string { return jobid.Key(j.ID, j.Name) }

// retiredFields names fields that older versions wrote and this one does not
// understand. Load strips them before the strict decoder, which would
// otherwise refuse a file the program wrote itself. The list is closed so the
// unknown-field check still catches a typo such as "excludes" for "exclude".
var retiredFields = map[string]bool{
	// A per-job choice of which side wins the very first run.
	"firstRun": true,
}

// withoutRetired removes retired field names from the top level of a raw
// configuration and from its jobs, and reports which ones it found. Deeper
// keys are left alone, since some of them are names somebody chose. An
// unparseable document comes back untouched, so the decoder reports the real
// error.
func withoutRetired(data []byte) ([]byte, []string) {
	var doc map[string]any
	if err := json.Unmarshal(data, &doc); err != nil {
		return data, nil
	}
	var found []string
	for _, m := range append(docJobs(doc), doc) {
		for key := range m {
			if retiredFields[key] {
				delete(m, key)
				found = append(found, key)
			}
		}
	}
	if len(found) == 0 {
		return data, nil
	}
	out, err := json.Marshal(doc)
	if err != nil {
		return data, nil
	}
	sort.Strings(found)
	return out, found
}

// FileMode is who may read a configuration file. It holds the tokens of the
// notification channels, so on a computer it is for its owner alone. In a
// container the owner edits it through a share of the settings folder, often as
// another user.
func FileMode() fs.FileMode {
	if container.Inside() {
		return 0o644
	}
	return 0o600
}

// Retired reports the retired fields found in the file this was loaded from.
func (c *Config) Retired() []string { return c.retired }

// Load reads and validates a configuration file. Everything is checked here,
// so a bad cron expression fails at start rather than when the job first runs.
// Notifications in the shape from before the channel list are written back
// as channels, and settings in the shape of an older version in today's, after
// the file as it was has gone into the automatic backups. The older shape goes
// once the channels have changed, or it would keep the secrets of a channel
// somebody removed.
func Load(path string) (*Config, error) {
	cfg, err := load(path)
	if err != nil || !cfg.Notify.older && !cfg.Notify.changed && !cfg.unsettled && !cfg.converted {
		return cfg, err
	}
	// The older shapes and the ids load derives read the same way every time,
	// so a file that cannot be written, or backed up first, loses nothing and
	// is converted on a later start.
	if cfg.converted {
		doc, err := autobackup.OpenLock(cfg.dir, sealed.Key()).Lock(cfg.raw)
		if err != nil {
			return cfg, nil
		}
		if _, _, err := autobackup.Save(cfg.BackupDir(), doc, time.Now(), cfg.AutoBackup.KeepCount()); err != nil {
			return cfg, nil
		}
	}
	// save writes every job's id on the way.
	saved, err := cfg.save(func(doc map[string]any) {
		convert(doc)
		for k, v := range doc {
			block, ok := v.(map[string]any)
			if !ok || !strings.EqualFold(k, "notify") {
				continue
			}
			switch {
			case cfg.Notify.older:
				block["channels"] = cfg.Notify.Channels
			case cfg.Notify.changed:
				doc[k] = map[string]any{"channels": cfg.Notify.Channels}
			}
		}
	})
	if err != nil {
		return cfg, nil
	}
	return saved, nil
}

func load(path string) (*Config, error) {
	data, err := sealed.ReadFile(path)
	if err != nil {
		return nil, fmt.Errorf("read config: %w", err)
	}
	return parse(path, data)
}

// parse reads data as the configuration at path.
func parse(path string, data []byte) (*Config, error) {
	var cfg Config
	cleaned, dropped := withoutRetired(data)
	cleaned, converted := inTodaysShape(cleaned)
	dec := json.NewDecoder(strings.NewReader(string(cleaned)))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&cfg); err != nil {
		return nil, fmt.Errorf("parse %s: %w", path, err)
	}
	cfg.retired = dropped
	cfg.converted = converted
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	cfg.dir = filepath.Dir(abs)
	cfg.path = abs
	cfg.raw = data
	if cfg.History == "" {
		cfg.History = filepath.Join(cfg.dir, "history.db")
	} else {
		cfg.History = cfg.resolve(cfg.History)
	}
	// Checked here as well as where it is applied, so the settings page cannot
	// save a value that stops the next start.
	if err := engine.ValidateBwLimit(cfg.BwLimit); err != nil {
		return nil, err
	}
	if cfg.ParallelJobs <= 0 {
		cfg.ParallelJobs = 1
	}
	if err := cfg.Notify.check(); err != nil {
		return nil, err
	}
	if err := cfg.AutoBackup.check(); err != nil {
		return nil, err
	}
	if err := shares.Check(cfg.Shares); err != nil {
		return nil, err
	}
	if cfg.AllowedHosts, err = cleanHosts(cfg.AllowedHosts); err != nil {
		return nil, err
	}
	if err := cfg.readFileLists(); err != nil {
		return nil, err
	}

	// No jobs at all is valid: it is the state before the first job is created
	// and after the last one is deleted.
	seen := map[string]bool{}
	cfg.unsettled = cfg.giveIDs()
	if info, err := os.Stat(path); err == nil && cfg.giveCreated(info.ModTime()) {
		cfg.unsettled = true
	}
	gaveGroups, err := cfg.checkGroups()
	if err != nil {
		return nil, err
	}
	cfg.unsettled = cfg.unsettled || gaveGroups
	excludes := make([]*filter.Set, len(cfg.Jobs))
	for i := range cfg.Jobs {
		j := &cfg.Jobs[i]
		if j.Name == "" {
			return nil, fmt.Errorf("job %d has no name", i+1)
		}
		if seen[j.Name] {
			return nil, fmt.Errorf("two jobs are both called %q; a name is how a job is asked for by hand and told apart in every list", j.Name)
		}
		seen[j.Name] = true
		// Two of the modes delete, so an unknown spelling is refused rather
		// than quietly run as a plain copy.
		switch j.Mode {
		case "", "sync", "mirror", "move", "once":
		default:
			return nil, fmt.Errorf("job %q says mode %q; it has to be sync, mirror, move or once", j.Name, j.Mode)
		}
		// Every other mode names one side the source, so none can run both
		// ways, and guessing one direction would delete something.
		if j.Mode != "" && j.Mode != "sync" && plan.ParseDirection(j.Direction) == plan.Both {
			j.refused = fmt.Errorf(
				"job %q is set to %s and runs both ways; %s needs a one-way direction, because one side has to be the source",
				j.Name, j.Mode, j.Mode)
		}
		if j.MinAgeDays < 0 || j.MinAgeDays > maxMinAgeDays {
			return nil, fmt.Errorf("job %q says minAgeDays %d; it has to be a number of days from 0 to %d", j.Name, j.MinAgeDays, maxMinAgeDays)
		}
		if j.MinAgeDays > 0 && plan.ParseDirection(j.Direction) == plan.Both {
			j.refused = fmt.Errorf(
				"job %q waits %d days before it sends a file and runs both ways; a minimum age needs a one-way direction, because a file kept back on one side would look deleted there",
				j.Name, j.MinAgeDays)
		}
		// Sets are folded into the job's own list here, so nothing downstream
		// needs to know they exist.
		for _, name := range j.ExcludeSets {
			patterns, ok := cfg.ExcludeSets[name]
			if !ok {
				return nil, fmt.Errorf("job %q excludes the shared list %q, and no list of that name is defined", j.Name, name)
			}
			j.Exclude = append(j.Exclude, patterns...)
		}
		for _, name := range j.IncludeSets {
			patterns, ok := cfg.ExcludeSets[name]
			if !ok {
				return nil, fmt.Errorf("job %q includes the shared list %q, and no list of that name is defined", j.Name, name)
			}
			if slices.Contains(j.ExcludeSets, name) {
				j.refused = fmt.Errorf(
					"job %q both includes and excludes the shared list %q, so every file the list matches would be taken and kept out at once; pick it on one side only",
					j.Name, name)
			}
			j.Include = append(j.Include, patterns...)
		}
		// A disabled job may be half written, and a job with no sides at all
		// is a draft, which is what the editor's "add a job" button creates.
		// A job with only one side is refused.
		draft := j.Left == "" && j.Right == ""
		if !j.Disabled && !draft && (j.Left == "" || j.Right == "") {
			return nil, fmt.Errorf("job %q needs both a left and a right side", j.Name)
		}
		for _, s := range []string{j.Left, j.Right} {
			if atShareList(s) {
				j.refused = fmt.Errorf(
					"job %q has the side %s at the top of an SMB server, which only lists the server's shares; add the share to the side, as in %s",
					j.Name, s, strings.TrimSuffix(strings.TrimSpace(s), "/")+"share/folder")
			}
		}
		for _, side := range j.written() {
			if appdata.Root.Holds(side) {
				j.refused = fmt.Errorf(
					"job %q would write to %s, and the phone's Root target only reads; it can be the source of a one-way job that does not move files",
					j.Name, side)
			}
		}
		if j.State == "" {
			return nil, fmt.Errorf("job %q needs a state database path; without one it can never tell a new file from a deleted one", j.Name)
		}
		j.State = cfg.resolve(j.State)
		if ownfiles.IsConfiguration(j.State) {
			j.refused = fmt.Errorf("job %q keeps its record in %s, which is ArrowLoop's own configuration; give it a state database of its own", j.Name, j.State)
		}
		opts, err := j.Options()
		if err != nil {
			return nil, fmt.Errorf("job %q: %w", j.Name, err)
		}
		excludes[i] = opts.Exclude
		if err := j.Clash(j.Left, j.Right, opts.Exclude); err != nil && !draft {
			j.refused = err
		}
		if j.Schedule != "" {
			if _, err := ParseSchedule(j.Schedule); err != nil {
				return nil, fmt.Errorf("job %q schedule %q: %w", j.Name, j.Schedule, err)
			}
		}
		if j.WatchSettle != "" {
			if _, err := time.ParseDuration(j.WatchSettle); err != nil {
				return nil, fmt.Errorf("job %q watchSettle %q: %w", j.Name, j.WatchSettle, err)
			}
		}
		if j.Watch && j.Schedule == "" {
			return nil, fmt.Errorf("job %q watches but has no schedule; watching can miss an event and never know it did, so it needs a schedule behind it", j.Name)
		}
	}
	cfg.refuseSharedRecords()
	cfg.refuseRings(excludes)
	if err := cfg.checkChains(); err != nil {
		return nil, err
	}
	if !cfg.KeepJobOrder {
		// As a person reads names rather than by bytes, so case and accents
		// do not split the alphabet. A collator is not safe for concurrent use.
		alphabet := collate.New(language.Und)
		sort.SliceStable(cfg.Jobs, func(a, b int) bool {
			if c := alphabet.CompareString(cfg.Jobs[a].Name, cfg.Jobs[b].Name); c != 0 {
				return c < 0
			}
			return cfg.Jobs[a].Name < cfg.Jobs[b].Name
		})
	}
	return &cfg, nil
}

// checkChains refuses a job that comes back to itself through the jobs it
// starts next, since that chain would never stop running. A next job that is
// not there ends the chain, which the run that hands on to it reports.
func (c *Config) checkChains() error {
	for _, start := range c.Jobs {
		names := []string{start.Name}
		seen := map[string]bool{start.Key(): true}
		for j := start; j.Then != ""; {
			next, ok := c.Find(j.Then)
			if !ok {
				break
			}
			if next.Key() == start.Key() {
				if len(names) == 1 {
					return fmt.Errorf("job %q starts itself once it ends, so it would never stop running", start.Name)
				}
				quoted := make([]string, len(names))
				for i, n := range names {
					quoted[i] = strconv.Quote(n)
				}
				return fmt.Errorf("jobs %s start each other in a ring, so they would never stop running; one of them has to end the chain", strings.Join(quoted, ", "))
			}
			// A ring further on is reported when its own jobs are checked.
			if seen[next.Key()] {
				break
			}
			seen[next.Key()] = true
			names = append(names, next.Name)
			j = next
		}
	}
	return nil
}

// written is the sides a run of the job may change.
func (j Job) written() []string {
	switch plan.ParseDirection(j.Direction) {
	case plan.LeftToRight:
		if j.Mode == "move" {
			return []string{j.Left, j.Right}
		}
		return []string{j.Right}
	case plan.RightToLeft:
		if j.Mode == "move" {
			return []string{j.Left, j.Right}
		}
		return []string{j.Left}
	}
	return []string{j.Left, j.Right}
}

// Clash is why the job cannot run between left and right, its two sides or the
// folders they stand for right now: they are one place, or one lies inside the
// other where exclude does not hide it.
//
// One place would be scanned as two, and a mirror or move job would act on its
// own source. Two folders on this machine are compared by what the disk says,
// so a symlink or a second spelling is caught as well, and two targets by the
// server and account their settings name. A target that cannot be looked up
// here is let through, since the run reports it.
func (j Job) Clash(left, right string, exclude *filter.Set) error {
	if sameSide(left, right) {
		return fmt.Errorf(
			"job %q has both sides pointing at %s, so it would be a snake eating its own tail: every file would be its own copy, and in mirror or move mode the job would act on the very place it read from",
			j.Name, left)
	}
	// The outer side's scan would list the inner side and copy it into itself,
	// one folder deeper on every run, unless the filter keeps it out.
	inner, rel, ok := nested(left, right)
	if !ok || keptOut(exclude, rel) {
		return nil
	}
	side, other := right, left
	if inner == "left" {
		side, other = left, right
	}
	return fmt.Errorf(
		"job %q has its %s side %s inside the other side %s, so every run would copy its own copies into itself again; pick a folder outside the other side, or keep %s out of the job with an exclusion",
		j.Name, inner, side, other, rel)
}

// sideAt is locate for comparing the two sides of a job. What a drive stands
// for is only known while it is attached, but two folders on one drive compare
// like any others.
func sideAt(side string) (place, error) {
	drive, ok := strings.CutPrefix(strings.TrimSpace(side), volume.Prefix)
	if !ok {
		return locate(side)
	}
	id, at, _ := strings.Cut(drive, "/")
	return place{target: volume.Prefix + id, path: strings.Trim(path.Clean("/"+at), "/")}, nil
}

// sameSide reports whether two sides are known to be one place, by the same
// name or by what the names point at. Trailing separators are ignored, since
// /fotos and /fotos/ are the same folder to every backend. Case is folded only
// where the backend never tells it apart, because the job's fold-case answer
// is not known this early.
func sameSide(left, right string) bool {
	trim := func(s string) string {
		s = strings.TrimSpace(s)
		// A lone separator is a real path (`/`), so it keeps its character.
		for len(s) > 1 && (strings.HasSuffix(s, "/") || strings.HasSuffix(s, `\`)) {
			s = s[:len(s)-1]
		}
		return s
	}
	left, right = trim(left), trim(right)
	if left == "" || right == "" {
		return false
	}
	if left == right {
		return true
	}
	a, errA := sideAt(left)
	b, errB := sideAt(right)
	if errA != nil || errB != nil {
		return false
	}
	same, _ := a.match(b)
	return same
}

// nested reports which side lies inside the other, "left" or "right", and
// where in the other it lies. Sides that cannot be placed are taken to be apart.
func nested(left, right string) (inner, rel string, ok bool) {
	a, errA := sideAt(left)
	b, errB := sideAt(right)
	if errA != nil || errB != nil {
		return "", "", false
	}
	if rel, ok := a.holds(b); ok {
		return "right", rel, true
	}
	if rel, ok := b.holds(a); ok {
		return "left", rel, true
	}
	return "", "", false
}

// keptOut reports whether a scan never lists the folder rel, because the
// filter hides it or a folder above it, which the scan does not open.
func keptOut(f *filter.Set, rel string) bool {
	for dir := rel; dir != "."; dir = path.Dir(dir) {
		if f.ExcludesTree(dir) {
			return true
		}
	}
	return false
}

// resolve makes a relative path in the file relative to the file itself, not
// to the directory the daemon started in.
func (c *Config) resolve(p string) string {
	if p == "" || filepath.IsAbs(p) {
		return p
	}
	return filepath.Join(c.dir, p)
}

// Dir is the directory the configuration was read from.
func (c *Config) Dir() string { return c.dir }

// RunsOnItsOwn reports whether j may start without being asked: neither the
// job nor automatic runs as a whole are paused.
func (c *Config) RunsOnItsOwn(j Job) bool {
	return !j.Disabled && !c.PauseAutomatic
}

// Find returns the job with this id or, failing that, this name. A caller
// holding the id finds the job through a rename, and one that only knows
// names, such as an older paired instance, still finds it.
func (c *Config) Find(ref string) (Job, bool) {
	for _, j := range c.Jobs {
		if j.ID != "" && j.ID == ref {
			return j, true
		}
	}
	return c.named(ref)
}

func (c *Config) named(name string) (Job, bool) {
	for _, j := range c.Jobs {
		if j.Name == name {
			return j, true
		}
	}
	return Job{}, false
}

// giveIDs gives every job without an id, or with one an earlier job in the
// file has, the id derived from its name, and reports whether it gave any.
// Derived rather than drawn, so a file that cannot be written gets the same
// ids on every start.
func (c *Config) giveIDs() bool {
	taken := map[string]bool{}
	gave := false
	for i := range c.Jobs {
		j := &c.Jobs[i]
		if j.ID == "" || taken[j.ID] {
			j.ID = jobid.Legacy(j.Name)
			gave = true
		}
		taken[j.ID] = true
	}
	return gave
}

// ParseSchedule accepts standard five-field cron and the @every and @daily
// shorthands. Seconds are not enabled: a job that has to react within seconds
// wants file watching, not a faster cron.
func ParseSchedule(spec string) (cron.Schedule, error) {
	return cron.ParseStandard(spec)
}

// ScheduleFrom parses spec like ParseSchedule and counts an @every interval
// from last, when the job's last turn ended, so a restart or a saved job does
// not push the next run back. A zero last counts from whenever it is asked.
func ScheduleFrom(spec string, last time.Time) (cron.Schedule, error) {
	parsed, err := ParseSchedule(spec)
	if err != nil {
		return nil, err
	}
	if every, ok := parsed.(cron.ConstantDelaySchedule); ok && !last.IsZero() {
		return sinceLast{every: every.Delay, last: last}, nil
	}
	return parsed, nil
}

// sinceLast is an interval laid out from the end of the last turn. A turn
// nobody was there for is skipped, as a cron expression skips its missed
// times, and the rhythm stays.
type sinceLast struct {
	every time.Duration
	last  time.Time
}

func (s sinceLast) Next(t time.Time) time.Time {
	turns := max(t.Sub(s.last)/s.every+1, 1)
	return s.last.Add(turns * s.every)
}

// Options turns a job's settings into what the engine takes, filling in the
// defaults for everything left out.
func (j Job) Options() (engine.Options, error) {
	compare := plan.DefaultOptions()
	compare.Direction = plan.ParseDirection(j.Direction)
	compare.Mode = plan.ParseMode(j.Mode)
	compare.NewerWins = j.NewerWins

	if j.QuietPeriod != "" {
		d, err := time.ParseDuration(j.QuietPeriod)
		if err != nil {
			return engine.Options{}, fmt.Errorf("quietPeriod %q: %w", j.QuietPeriod, err)
		}
		compare.QuietPeriod = d
	}
	if j.ModWindow != "" {
		d, err := time.ParseDuration(j.ModWindow)
		if err != nil {
			return engine.Options{}, fmt.Errorf("modWindow %q: %w", j.ModWindow, err)
		}
		compare.ModWindow = d
	}
	by, err := plan.ParseCompareBy(j.CompareBy)
	if err != nil {
		return engine.Options{}, fmt.Errorf("compareBy %q: %w", j.CompareBy, err)
	}
	compare.CompareBy = by
	if j.Transfers > 0 {
		compare.Transfers = j.Transfers
	}
	compare.Transfers = j.fitTransfers(compare.Transfers)
	compare.MinAge = time.Duration(j.MinAgeDays) * 24 * time.Hour
	if j.BrakePercent != nil {
		compare.BrakePercent = *j.BrakePercent
	}
	if j.ChangePercent != nil {
		compare.ChangePercent = *j.ChangePercent
	}
	if j.BrakeFloor != nil {
		compare.BrakeFloor = *j.BrakeFloor
	}
	compare.AllowEmpty = j.EmptyGuard != nil && !*j.EmptyGuard
	compare.ConfirmDeletes = j.ConfirmDeletes
	if j.ReconnectFor != "" {
		d, err := time.ParseDuration(j.ReconnectFor)
		if err != nil {
			return engine.Options{}, fmt.Errorf("reconnectFor %q: %w", j.ReconnectFor, err)
		}
		if d < minReconnectFor || d > maxReconnectFor {
			return engine.Options{}, fmt.Errorf("reconnectFor %q: it has to be from %s to %s", j.ReconnectFor, minReconnectFor, maxReconnectFor)
		}
		compare.ReconnectFor = d
	}

	// Shared lists were merged into Exclude and Include at load, so this also
	// works on a Job built without a Config.
	patterns := append([]string(nil), j.Exclude...)
	if !j.NoDefaultExcludes {
		patterns = append(patterns, filter.InProgress...)
		patterns = append(patterns, filter.Binned...)
	}
	excl, err := filter.New(patterns)
	if err != nil {
		return engine.Options{}, err
	}
	if excl, err = excl.Only(j.Include); err != nil {
		return engine.Options{}, err
	}
	if j.IncludesNothing() {
		excl = excl.Nothing()
	}

	return engine.Options{
		Compare:   compare,
		Exclude:   excl,
		EmptyDirs: j.EmptyDirs,
		Metadata:  j.Metadata,
		Links:     j.Links,
		// Nil means ask the backends.
		ForceFoldCase: j.FoldCase,
	}, nil
}

// SettleFor returns how long this job's watcher waits for quiet.
func (j Job) SettleFor() time.Duration {
	d, err := time.ParseDuration(j.WatchSettle)
	if err != nil {
		return defaultWatchSettle
	}
	return d
}

const defaultWatchSettle = 2 * time.Second

// Raw returns the configuration file exactly as it was read. The editor works
// on these bytes, so unknown fields survive and relative paths stay relative.
func (c *Config) Raw() []byte { return append([]byte(nil), c.raw...) }

// Path is where the configuration was read from.
func (c *Config) Path() string { return c.path }

// SaveJobs writes a new set of jobs back over the configuration file. The
// result goes through Load before it replaces anything, so the editor cannot
// save a file the daemon would refuse. A job new to the file gets a database
// named after its id.
func (c *Config) SaveJobs(jobs []map[string]any) (*Config, error) {
	return c.save(func(doc map[string]any) {
		doc["jobs"] = jobs
		c.dropMadeUpIDs(doc)
		c.settleIDs(doc)
		c.nameNewDatabases(doc)
	})
}

// AddJobs appends jobs to the file and leaves the others as they are. It goes
// through the same validation as SaveJobs, so either all of them land or none,
// and names their databases the same way.
func (c *Config) AddJobs(add ...map[string]any) (*Config, error) {
	return c.save(func(doc map[string]any) {
		key := jobsKey(doc)
		jobs, _ := doc[key].([]any)
		for _, j := range add {
			jobs = append(jobs, j)
		}
		doc[key] = jobs
		c.dropMadeUpIDs(doc)
		c.settleIDs(doc)
		c.nameNewDatabases(doc)
	})
}

// SaveOrder writes the jobs in the order refs gives, each an id or a name, and
// keeps that order from then on. A job missing from refs stays, after the
// ordered ones, since the list refs came from may be older than the file.
func (c *Config) SaveOrder(refs []string) (*Config, error) {
	return c.save(func(doc map[string]any) { c.order(doc, refs) })
}

// order sorts the file's jobs as refs lists them and keeps that order.
func (c *Config) order(doc map[string]any, refs []string) {
	place := make(map[string]int, len(refs))
	for i, ref := range refs {
		if j, ok := c.Find(ref); ok {
			place[j.ID] = i
		}
	}
	key := jobsKey(doc)
	jobs, _ := doc[key].([]any)
	at := func(j any) int {
		m, _ := j.(map[string]any)
		if i, ok := place[c.idIn(m)]; ok {
			return i
		}
		return len(refs)
	}
	sort.SliceStable(jobs, func(a, b int) bool { return at(jobs[a]) < at(jobs[b]) })
	doc[key] = jobs
	doc["keepJobOrder"] = true
}

// jobsKey is the job list's key as the file spells it, since Load reads it in
// any case.
func jobsKey(doc map[string]any) string {
	for k := range doc {
		if strings.EqualFold(k, "jobs") {
			return k
		}
	}
	return "jobs"
}

// SaveSettings writes the top-level keys other than the job list, such as the
// bandwidth limit, parallelism, history and notifications. A key whose value
// arrives empty is deleted rather than written as "", so it cannot override a
// default later.
func (c *Config) SaveSettings(settings map[string]any) (*Config, error) {
	return c.save(func(doc map[string]any) {
		for k, v := range settings {
			// A caller handing back the whole document would otherwise drop a
			// job added in another window, and an older one would bring the
			// defaults block back.
			if strings.EqualFold(k, "jobs") || strings.EqualFold(k, "defaults") {
				continue
			}
			if isBlank(v) {
				delete(doc, k)
				continue
			}
			doc[k] = v
		}
	})
}

// isBlank reports whether a value carries no setting at all.
func isBlank(v any) bool {
	switch t := v.(type) {
	case nil:
		return true
	case string:
		return t == ""
	case float64:
		return t == 0
	case map[string]any:
		return len(t) == 0
	}
	return false
}

// Replace writes a whole configuration document over this one, as an import
// that brings its own databases does. A job it gives another name or side runs
// no commands afterwards. It takes bytes so keys this build does not know
// survive, and the result is validated by Load like every other write.
func (c *Config) Replace(doc []byte) (*Config, error) {
	return c.replace(doc, func(map[string]any) {}, keepUnmovedCommands)
}

// Reinstate is Replace for a configuration that was this install's own, so its
// jobs bring the commands they had.
func (c *Config) Reinstate(doc []byte) (*Config, error) {
	asWritten := func(*Config, map[string]any) {}
	return c.replace(doc, func(map[string]any) {}, asWritten)
}

// Restore writes a backup of the configuration alone over this one. The jobs
// keep the databases they use here when the backup names ones that are gone.
func (c *Config) Restore(doc []byte) (*Config, error) {
	return c.replace(doc, c.settleRestored, keepCommands)
}

// Restored is the configuration Restore would leave, without writing it.
func (c *Config) Restored(doc []byte) (*Config, error) {
	base, edit, err := c.replacement(doc, c.settleRestored)
	if err != nil {
		return nil, err
	}
	next, err := c.edited(base, edit, keepCommands)
	if err != nil {
		return nil, err
	}
	restored, err := parse(c.path, next)
	if err != nil {
		return nil, err
	}
	if err := base.newlyRefused(restored); err != nil {
		return nil, err
	}
	return restored, nil
}

func (c *Config) settleRestored(doc map[string]any) {
	c.settleIDs(doc)
	c.keepDatabases(doc)
}

func (c *Config) replace(doc []byte, settle func(map[string]any), commands func(onDisk *Config, doc map[string]any)) (*Config, error) {
	base, edit, err := c.replacement(doc, settle)
	if err != nil {
		return nil, err
	}
	return c.write(base, edit, commands)
}

// replacement is the edit that puts doc in the place of base, the whole file.
func (c *Config) replacement(doc []byte, settle func(map[string]any)) (base *Config, edit func(map[string]any), err error) {
	// Parsed here only to give a clear error for something that is not JSON.
	var probe map[string]any
	if err := json.Unmarshal(doc, &probe); err != nil {
		return nil, nil, fmt.Errorf("this is not a configuration file: %w", err)
	}
	base, err = c.OnDisk()
	if err != nil {
		// A restore is how a file that does not load is put right.
		base = c
	}
	return base, func(into map[string]any) {
		for k := range into {
			delete(into, k)
		}
		for k, v := range probe {
			into[k] = v
		}
		// A defaults block holds the brakes of the jobs that leave them out.
		convert(into)
		for _, j := range docJobs(into) {
			giveBrakes(j, unsetBrakes())
		}
		settle(into)
	}, nil
}

// SettingsAsMap returns the file's top-level keys apart from the jobs, in
// whatever case the file spells them, since Load reads them in any.
func (c *Config) SettingsAsMap() (map[string]any, error) {
	var doc map[string]any
	if err := json.Unmarshal(c.raw, &doc); err != nil {
		return nil, fmt.Errorf("re-read the configuration: %w", err)
	}
	for k := range doc {
		if strings.EqualFold(k, "jobs") {
			delete(doc, k)
		}
	}
	if doc == nil {
		doc = map[string]any{}
	}
	return doc, nil
}

// save applies one edit to the document as the file reads now.
func (c *Config) save(edit func(map[string]any)) (*Config, error) {
	base, err := c.OnDisk()
	if err != nil {
		return nil, err
	}
	return c.write(base, edit, keepCommands)
}

// write applies one edit to base, writes the result beside the real file,
// validates it with Load and only then renames it into place, so a crash or a
// refused edit leaves the old file intact.
func (c *Config) write(base *Config, edit func(map[string]any), commands func(onDisk *Config, doc map[string]any)) (*Config, error) {
	next, err := c.edited(base, edit, commands)
	if err != nil {
		return nil, err
	}
	err = sealed.Replace(c.path, next, FileMode(), func(tmp string) error {
		checked, err := load(tmp)
		if err != nil {
			return err
		}
		return base.newlyRefused(checked)
	})
	if err != nil {
		return nil, err
	}
	saved, err := Load(c.path)
	if err != nil {
		return nil, err
	}
	saved.guessed = c.guessed
	return saved, nil
}

// newlyRefused is why a job of next cannot run. A job refused for the same
// reason in c does not count, since the edit may be about something else
// entirely.
func (c *Config) newlyRefused(next *Config) error {
	for _, j := range next.Jobs {
		if j.refused == nil {
			continue
		}
		if was, ok := c.Find(j.Name); !ok || was.refused == nil || was.refused.Error() != j.refused.Error() {
			return j.refused
		}
	}
	return nil
}

// edited is the file with one edit applied to base.
func (c *Config) edited(base *Config, edit func(map[string]any), commands func(onDisk *Config, doc map[string]any)) ([]byte, error) {
	var doc map[string]any
	if err := json.Unmarshal(base.raw, &doc); err != nil {
		return nil, fmt.Errorf("re-read the configuration: %w", err)
	}
	if doc == nil {
		doc = map[string]any{}
	}
	edit(doc)
	base.settleIDs(doc)
	c.settleCreated(doc, base, time.Now())
	c.startBrakes(doc, base)
	settleGroupIDs(doc)
	base.followRenames(doc)
	commands(base, doc)

	next, err := json.MarshalIndent(doc, "", "  ")
	if err != nil {
		return nil, fmt.Errorf("write the configuration: %w", err)
	}
	return append(next, '\n'), nil
}

// OnDisk is the configuration as its file reads now. The file is edited by
// hand while the engine runs, and commands are set nowhere else. A file that
// no longer loads is somebody's unfinished edit and is not saved over.
func (c *Config) OnDisk() (*Config, error) {
	data, err := sealed.ReadFile(c.path)
	if err != nil {
		return nil, fmt.Errorf("read config: %w", err)
	}
	if bytes.Equal(data, c.raw) {
		return c, nil
	}
	fresh, err := load(c.path)
	if err != nil {
		return nil, fmt.Errorf("%s was changed outside ArrowLoop and does not load, so nothing is saved over it: %w", c.path, err)
	}
	return fresh, nil
}

// JobsAsMaps returns the jobs as they stand in the file, for editing. A job that
// leaves its brakes out gets the ones it runs with, so whoever edits it sees
// them.
func (c *Config) JobsAsMaps() ([]map[string]any, error) {
	var doc struct {
		Jobs []map[string]any `json:"jobs"`
	}
	if err := json.Unmarshal(c.raw, &doc); err != nil {
		return nil, fmt.Errorf("re-read the configuration: %w", err)
	}
	for _, j := range doc.Jobs {
		giveBrakes(j, unsetBrakes())
	}
	return doc.Jobs, nil
}

// commandKeys are the job fields that run programs, which only the file on
// disk may set.
var commandKeys = []string{"before", "after"}

// keepCommands gives every job in doc the commands the job with its id has in
// the file on disk, and none if there is no such job, whatever the edit put
// there. A renamed job keeps its commands, and a job given another's name
// does not take that job's. Keys are compared without regard to case, because
// Load's decoder matches them that way.
func keepCommands(onDisk *Config, doc map[string]any) {
	kept := onDisk.entries()
	for _, j := range docJobs(doc) {
		for key := range j {
			if IsCommandKey(key) {
				delete(j, key)
			}
		}
		for _, key := range commandKeys {
			if v, ok := kept[idOf(j)][key]; ok {
				j[key] = v
			}
		}
	}
}

// entries are the jobs as they stand in the file, by their ids.
func (c *Config) entries() map[string]map[string]any {
	var doc struct {
		Jobs []map[string]any `json:"jobs"`
	}
	// load has parsed the same bytes.
	_ = json.Unmarshal(c.raw, &doc)
	out := map[string]map[string]any{}
	for _, j := range doc.Jobs {
		out[c.idIn(j)] = j
	}
	return out
}

// keepUnmovedCommands is keepCommands for a document from somebody else. The
// commands read the job's name and sides from the environment, so one that
// arrives with others loses them.
func keepUnmovedCommands(onDisk *Config, doc map[string]any) {
	keepCommands(onDisk, doc)
	kept := onDisk.entries()
	for _, j := range docJobs(doc) {
		was := kept[idOf(j)]
		if slices.Equal(environment(j), environment(was)) {
			continue
		}
		for _, key := range commandKeys {
			delete(j, key)
		}
	}
}

// environment is what a job's commands read of it, under every spelling of the
// keys.
func environment(j map[string]any) []string {
	var out []string
	for k, v := range j {
		if key := strings.ToLower(k); key == "name" || key == "left" || key == "right" {
			out = append(out, fmt.Sprintf("%s=%v", key, v))
		}
	}
	slices.Sort(out)
	return out
}

// dropMadeUpIDs takes an id away that is neither in the file nor of the form
// ArrowLoop gives one. The database is named after the id, and an id that
// reads like another job's name would be found in that job's place.
func (c *Config) dropMadeUpIDs(doc map[string]any) {
	for _, j := range docJobs(doc) {
		for k, v := range j {
			id, ok := v.(string)
			if !ok || !strings.EqualFold(k, "id") || jobid.Made(id) {
				continue
			}
			if was, ok := c.Find(id); !ok || was.ID != id {
				delete(j, k)
			}
		}
	}
}

// settleIDs gives every job in doc an id of its own. A job keeps the id it
// carries unless another job carries it too; of those the one still called
// what the file on disk calls that job keeps it, or else the first. A job
// left without one takes the id of its namesake on disk if no other job holds
// it, so a list from a client that drops ids, or a backup from before them,
// still meets its history, and otherwise gets a new id.
func (c *Config) settleIDs(doc map[string]any) {
	jobs := docJobs(doc)
	owner := map[string]int{}
	for i, j := range jobs {
		id := idOf(j)
		if id == "" {
			continue
		}
		at, seen := owner[id]
		if !seen {
			owner[id] = i
			continue
		}
		if was, ok := c.Find(id); ok && was.ID == id && nameOf(j) == was.Name && nameOf(jobs[at]) != was.Name {
			owner[id] = i
		}
	}
	for i, j := range jobs {
		id := idOf(j)
		if id != "" && owner[id] == i {
			setID(j, id)
			continue
		}
		id = jobid.New()
		if was, ok := c.named(nameOf(j)); ok {
			if _, held := owner[was.ID]; !held {
				id = was.ID
			}
		}
		owner[id] = i
		setID(j, id)
	}
}

// followRenames moves what the notification settings keep for a job by its
// name, its own Healthchecks check, to the job's new name.
func (c *Config) followRenames(doc map[string]any) {
	renamed := map[string]string{}
	for _, j := range docJobs(doc) {
		if was, ok := c.Find(idOf(j)); ok && was.ID == idOf(j) && was.Name != nameOf(j) {
			renamed[was.Name] = nameOf(j)
		}
	}
	if len(renamed) == 0 {
		return
	}
	for _, block := range objectsIn(doc, "notify") {
		for _, channels := range listsIn(block, "channels") {
			for _, raw := range channels {
				ch, _ := raw.(map[string]any)
				for _, hc := range objectsIn(ch, "healthchecks") {
					for _, byKey := range objectsIn(hc, "byKey") {
						moved := map[string]any{}
						for name, check := range byKey {
							if to, ok := renamed[name]; ok {
								delete(byKey, name)
								moved[to] = check
							}
						}
						for name, check := range moved {
							byKey[name] = check
						}
					}
				}
			}
		}
	}
}

// objectsIn returns the objects m holds under key in any case, as Load reads
// them.
func objectsIn(m map[string]any, key string) []map[string]any {
	var out []map[string]any
	for k, v := range m {
		if o, ok := v.(map[string]any); ok && strings.EqualFold(k, key) {
			out = append(out, o)
		}
	}
	return out
}

func listsIn(m map[string]any, key string) [][]any {
	var out [][]any
	for k, v := range m {
		if l, ok := v.([]any); ok && strings.EqualFold(k, key) {
			out = append(out, l)
		}
	}
	return out
}

// idIn is the id of a job as the file holds it, or for a file written before
// ids, the one load gave the job.
func (c *Config) idIn(j map[string]any) string {
	if id := idOf(j); id != "" {
		return id
	}
	was, _ := c.named(nameOf(j))
	return was.ID
}

// idOf reads a job's id in whatever case its key is spelt.
func idOf(j map[string]any) string {
	for k, v := range j {
		if s, ok := v.(string); ok && strings.EqualFold(k, "id") {
			return s
		}
	}
	return ""
}

// setID writes id under the one spelling of the key.
func setID(j map[string]any, id string) {
	for k := range j {
		if strings.EqualFold(k, "id") {
			delete(j, k)
		}
	}
	j["id"] = id
}

func nameOf(j map[string]any) string {
	for k, v := range j {
		if s, ok := v.(string); ok && strings.EqualFold(k, "name") {
			return s
		}
	}
	return ""
}

// docJobs is the job list of a document as save edits it.
func docJobs(doc map[string]any) []map[string]any {
	var out []map[string]any
	for top, list := range doc {
		if strings.EqualFold(top, "jobs") {
			out = append(out, jobMaps(list)...)
		}
	}
	return out
}

// jobMaps returns the jobs in a list as SaveJobs hands it over, typed, or as a
// decoded file holds it, as []any.
func jobMaps(list any) []map[string]any {
	switch list := list.(type) {
	case []map[string]any:
		return list
	case []any:
		var jobs []map[string]any
		for _, raw := range list {
			if j, ok := raw.(map[string]any); ok {
				jobs = append(jobs, j)
			}
		}
		return jobs
	}
	return nil
}

// IsCommandKey reports whether key names one of a job's commands, in any
// case, as Load reads it.
func IsCommandKey(key string) bool {
	for _, k := range commandKeys {
		if strings.EqualFold(key, k) {
			return true
		}
	}
	return false
}
