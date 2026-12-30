// Package history keeps a record of what every run did, so a job that has
// quietly done nothing for weeks can be noticed.
package history

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"maps"
	"math"
	"strings"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/dbfile"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/jobid"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/parleyport/kit/sealeddb"
)

// Run is one execution of one job.
type Run struct {
	ID  int64
	Job string
	// JobID is the id of the job, which its runs are kept under. Job is the
	// name it goes by.
	JobID       string `json:",omitempty"`
	Started     time.Time
	Finished    time.Time
	Copied      int
	Moved       int
	Trashed     int
	Conflicts   int
	Undecided   int // those of Conflicts that kept both versions
	DirsMade    int
	DirsRemoved int
	Unchanged   int
	Skipped     int
	Err         string
	// Running marks a run that has not finished. Its counts are what it has
	// done so far and Finished is zero; see Live.
	Running bool
	// Answered marks a run somebody allowed or took back after a brake held
	// the job. It did what they asked, not what the job usually does.
	Answered bool `json:",omitempty"`
	// NoTrash marks a run of a job without a trash, so what it counts as
	// Trashed was deleted outright.
	NoTrash bool `json:",omitempty"`
	// Stopped marks a run somebody stopped, or that ended with the program.
	// It has no Err, since nothing went wrong, and it is no success either:
	// what it left undone is still owed.
	Stopped bool `json:",omitempty"`
	// StopReason says what stopped a Stopped run, one of the Stopped values.
	StopReason string `json:",omitempty"`
	// Offline marks a run that left files for later because the network went
	// while it ran. It has no Err either and is no success: the job is owed
	// again as soon as there is a network, not at its next turn.
	Offline bool `json:",omitempty"`
	// Twice is what Err names when the run failed over files left for later
	// twice, which goes out as part of the failure.
	Twice *failure.Twice `json:"-"`
	// Bytes is how much the files the run copied hold together.
	Bytes int64
}

// Key is what the run is filed under: its job's id.
func (r Run) Key() string { return jobid.Key(r.JobID, r.Job) }

// Failed reports whether the run ended badly.
func (r Run) Failed() bool { return r.Err != "" }

// MarshalJSON adds what kind of failure Err is, so the interface can say it in
// the reader's language. It is read from Err as it stands, which covers runs
// recorded before there were kinds and an Err the bug report has scrubbed.
func (r Run) MarshalJSON() ([]byte, error) {
	type plain Run
	f := failure.Of(r.Err)
	if f != nil && f.Code == failure.LeftTwice {
		f.Twice = r.Twice
	}
	return json.Marshal(struct {
		plain
		Failure *failure.Failure `json:",omitempty"`
	}{plain(r), f})
}

// Changed reports whether the run actually moved anything, which is what makes
// it worth mentioning.
func (r Run) Changed() bool {
	return r.Copied+r.Moved+r.Trashed+r.Conflicts+r.DirsMade+r.DirsRemoved > 0
}

// The kinds of the lines a run writes about itself rather than about what it
// did to a file: its connection to a side (see apply.KindConnection), the
// listing of each side, the comparison and the check after the run (see
// engine.KindCheck).
const (
	ConnectionKind = "connection"
	ListKind       = "list"
	CompareKind    = "compare"
	CheckKind      = "check"
)

// runKinds is those kinds as a list for SQL.
const runKinds = "'" + ConnectionKind + "', '" + ListKind + "', '" + CompareKind + "', '" + CheckKind + "'"

func aboutTheRun(kind string) bool {
	return kind == ConnectionKind || kind == ListKind || kind == CompareKind || kind == CheckKind
}

// Entry is one thing a run did to one path. The counts on a Run do not say
// which file failed or how a conflict was decided; entries do.
type Entry struct {
	Kind string // copy, move, trash, conflict, mkdir, rmdir, skip, error
	Side string // left, right, or empty where the action has no side
	Path string
	// Note is the error's own words, or which way a conflict was resolved.
	// Empty for the ordinary case.
	Note string
	// Size is how big the file was. Zero for a folder, a skip and an error,
	// where it does not apply.
	Size int64
	// Code and Vars are a skip's reason for an interface to word in its
	// reader's language, beside the English Note. An entry recorded before
	// they were kept has neither.
	Code string            `json:",omitempty"`
	Vars map[string]string `json:",omitempty"`
	// At is when the run wrote the line. A line recorded by an older build
	// has none.
	At time.Time `json:",omitzero"`
}

// storedVars is how an entry's values are kept: as JSON, or empty for none.
func storedVars(vars map[string]string) string {
	if len(vars) == 0 {
		return ""
	}
	// A map of strings always marshals.
	text, _ := json.Marshal(vars)
	return string(text)
}

// storedAt is how a line's time is kept: in nanoseconds, or zero for none.
func storedAt(at time.Time) int64 {
	if at.IsZero() {
		return 0
	}
	return at.UnixNano()
}

func readAt(n int64) time.Time {
	if n == 0 {
		return time.Time{}
	}
	return time.Unix(0, n)
}

// varsColumn reads stored values back into an entry's map.
type varsColumn struct{ to *map[string]string }

func (c varsColumn) Scan(src any) error {
	text, _ := src.(string)
	if text == "" {
		return nil
	}
	if err := json.Unmarshal([]byte(text), c.to); err != nil {
		return err
	}
	*c.to = withoutSecrets(*c.to)
	return nil
}

// withoutSecrets is vars with the error they hold, if any, as proseColumn
// reads one. The other values are names and numbers.
func withoutSecrets(vars map[string]string) map[string]string {
	text, ok := vars["error"]
	if !ok {
		return vars
	}
	out := maps.Clone(vars)
	out["error"] = scrub.Secrets(text)
	return out
}

// twiceColumn reads a run's stored Twice back, kept as JSON like an entry's
// values.
type twiceColumn struct{ to **failure.Twice }

func (c twiceColumn) Scan(src any) error {
	text, _ := src.(string)
	if text == "" {
		return nil
	}
	return json.Unmarshal([]byte(text), c.to)
}

// proseColumn reads an error's words without the secrets it may quote, which
// runs from before the log left them out still hold.
type proseColumn struct{ to *string }

func (c proseColumn) Scan(src any) error {
	text, _ := src.(string)
	*c.to = scrub.Secrets(text)
	return nil
}

func storedTwice(t *failure.Twice) string {
	if t == nil {
		return ""
	}
	// Strings and a number always marshal.
	text, _ := json.Marshal(t)
	return string(text)
}

// DB is the run log.
type DB struct {
	sql *sealeddb.DB
	live
	beat
}

const schema = `
CREATE TABLE IF NOT EXISTS runs (
	id           INTEGER PRIMARY KEY AUTOINCREMENT,
	job          TEXT    NOT NULL,
	job_id       TEXT    NOT NULL DEFAULT '',
	started      INTEGER NOT NULL,
	finished     INTEGER NOT NULL,
	copied       INTEGER NOT NULL,
	moved        INTEGER NOT NULL,
	trashed      INTEGER NOT NULL,
	conflicts    INTEGER NOT NULL,
	dirs_made    INTEGER NOT NULL,
	dirs_removed INTEGER NOT NULL,
	unchanged    INTEGER NOT NULL,
	skipped      INTEGER NOT NULL,
	err          TEXT    NOT NULL,
	answered     INTEGER NOT NULL DEFAULT 0,
	no_trash     INTEGER NOT NULL DEFAULT 0,
	stopped      INTEGER NOT NULL DEFAULT 0,
	stop_reason  TEXT    NOT NULL DEFAULT '',
	twice        TEXT    NOT NULL DEFAULT '',
	offline      INTEGER NOT NULL DEFAULT 0,
	bytes        INTEGER,
	undecided    INTEGER
);

CREATE TABLE IF NOT EXISTS entries (
	run  INTEGER NOT NULL,
	seq  INTEGER NOT NULL,
	kind TEXT    NOT NULL,
	side TEXT    NOT NULL,
	path TEXT    NOT NULL,
	note TEXT    NOT NULL,
	size INTEGER NOT NULL DEFAULT 0,
	code TEXT    NOT NULL DEFAULT '',
	vars TEXT    NOT NULL DEFAULT '',
	at   INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (run, seq)
);

CREATE TABLE IF NOT EXISTS openings (
	id     INTEGER PRIMARY KEY AUTOINCREMENT,
	at     INTEGER NOT NULL,
	app    TEXT    NOT NULL,
	device TEXT    NOT NULL,
	member TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS going (
	key          TEXT    PRIMARY KEY,
	job          TEXT    NOT NULL,
	job_id       TEXT    NOT NULL DEFAULT '',
	started      INTEGER NOT NULL,
	beat         INTEGER NOT NULL,
	copied       INTEGER NOT NULL,
	moved        INTEGER NOT NULL,
	trashed      INTEGER NOT NULL,
	conflicts    INTEGER NOT NULL,
	dirs_made    INTEGER NOT NULL,
	dirs_removed INTEGER NOT NULL,
	skipped      INTEGER NOT NULL,
	no_trash     INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS going_entries (
	key  TEXT    NOT NULL,
	seq  INTEGER NOT NULL,
	kind TEXT    NOT NULL,
	side TEXT    NOT NULL,
	path TEXT    NOT NULL,
	note TEXT    NOT NULL,
	size INTEGER NOT NULL,
	code TEXT    NOT NULL DEFAULT '',
	vars TEXT    NOT NULL DEFAULT '',
	at   INTEGER NOT NULL DEFAULT 0,
	PRIMARY KEY (key, seq)
);

CREATE TABLE IF NOT EXISTS system_log (
	id     INTEGER PRIMARY KEY AUTOINCREMENT,
	at     INTEGER NOT NULL,
	source TEXT    NOT NULL,
	text   TEXT    NOT NULL,
	count  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS check_jobs (
	job_id TEXT    PRIMARY KEY,
	sides  TEXT    NOT NULL,
	seen   INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS checks (
	job_id   TEXT    NOT NULL,
	going    INTEGER NOT NULL,
	began    INTEGER NOT NULL,
	finished INTEGER NOT NULL,
	after    TEXT    NOT NULL,
	tries    INTEGER NOT NULL,
	done     INTEGER NOT NULL,
	total    INTEGER NOT NULL,
	compared INTEGER NOT NULL,
	unread   INTEGER NOT NULL,
	found    INTEGER NOT NULL,
	findings TEXT    NOT NULL,
	PRIMARY KEY (job_id, going)
);

CREATE TABLE IF NOT EXISTS pruned (
	id INTEGER PRIMARY KEY CHECK (id = 1),
	at INTEGER NOT NULL
);
`

// migrations are the ALTERs an existing database needs, since the schema
// leaves a table that already exists alone. Each must be harmless when it has
// already run; they are separate so that one failing does not stop the rest.
var migrations = []string{
	`ALTER TABLE entries ADD COLUMN size INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE runs ADD COLUMN answered INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE runs ADD COLUMN no_trash INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE going ADD COLUMN no_trash INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE runs ADD COLUMN stopped INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE runs ADD COLUMN job_id TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE going ADD COLUMN job_id TEXT NOT NULL DEFAULT ''`,
	`DROP INDEX IF EXISTS runs_job_started`,
	`CREATE INDEX IF NOT EXISTS runs_job_id_started ON runs (job_id, started DESC)`,
	`ALTER TABLE entries ADD COLUMN code TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE entries ADD COLUMN vars TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE going_entries ADD COLUMN code TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE going_entries ADD COLUMN vars TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE runs ADD COLUMN twice TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE runs ADD COLUMN offline INTEGER NOT NULL DEFAULT 0`,
	// Left empty by a build that did not know it, and filled from the entries
	// by the next one that does.
	`ALTER TABLE runs ADD COLUMN bytes INTEGER`,
	`UPDATE runs SET bytes = ` + transferred + ` WHERE bytes IS NULL`,
	`ALTER TABLE runs ADD COLUMN stop_reason TEXT NOT NULL DEFAULT ''`,
	`ALTER TABLE entries ADD COLUMN at INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE going_entries ADD COLUMN at INTEGER NOT NULL DEFAULT 0`,
	`ALTER TABLE runs ADD COLUMN undecided INTEGER`,
	`UPDATE runs SET undecided = ` + keptTwice + ` WHERE undecided IS NULL`,
}

// What stopped a run, for Run.StopReason.
const (
	StoppedByHand   = "byHand"
	StoppedPaused   = "paused"
	StoppedRemoved  = "removed"
	StoppedEnding   = "ending"
	StoppedByChange = "byChange"
)

// transferred is what the files a run copied hold together. A file that left
// for the other side has its copy counted and its removal not.
const transferred = `(SELECT COALESCE(SUM(size), 0) FROM entries WHERE entries.run = runs.id AND kind = 'copy')`

// keptBoth is the note of a conflict nobody decided, plan.KeepBoth in words.
const keptBoth = "keep both"

// keptTwice counts a run's undecided conflicts, at most those it met, since
// keeping both on the Conflicts page writes the same line.
const keptTwice = `MIN(conflicts, (SELECT COUNT(*) FROM entries WHERE entries.run = runs.id AND kind = 'conflict' AND note = '` + keptBoth + `'))`

func countBytes(ctx context.Context, tx *sql.Tx, run int64) error {
	_, err := tx.ExecContext(ctx, `UPDATE runs SET bytes = `+transferred+` WHERE id = ?`, run)
	return err
}

// version is the history's layout. It goes up when a newer layout would be
// misread by this build.
const version = 1

// Open opens or creates the history database.
func Open(ctx context.Context, path string) (*DB, error) {
	// The path is configurable, and a nested one may not exist yet.
	if err := dbfile.EnsureDir(path); err != nil {
		return nil, err
	}
	handle, err := sealed.Database(ctx, path)
	if err != nil {
		return nil, fmt.Errorf("open history: %w", err)
	}
	dbfile.Restrict(path)
	if err := dbfile.Stamp(ctx, handle.DB, path, version); err != nil {
		handle.Close()
		return nil, err
	}
	if _, err := handle.ExecContext(ctx, schema); err != nil {
		handle.Close()
		return nil, fmt.Errorf("create history schema: %w", err)
	}
	for _, m := range migrations {
		// The expected error is "duplicate column", meaning the migration has
		// already run. A real failure shows up on the next read.
		_, _ = handle.ExecContext(ctx, m)
	}
	if err := adopt(ctx, handle.DB); err != nil {
		handle.Close()
		return nil, err
	}
	d := &DB{sql: handle, beat: beat{owner: newOwner(), stop: make(chan struct{}), done: make(chan struct{})}}
	// A failure here is retried on every beat, and must not keep the program
	// from starting.
	_ = d.recordAbandoned(ctx, time.Now())
	go d.keepBeat()
	return d, nil
}

// Reseal brings the log into the form the app's files have, while it is open.
func (d *DB) Reseal(ctx context.Context) error { return d.sql.Reseal(ctx, !sealed.On()) }

// adopt files the runs recorded before jobs had ids under the id a job of
// that name is given, jobid.Legacy. The job keeps that id through every
// rename, so its old runs stay with it.
func adopt(ctx context.Context, handle *sql.DB) error {
	for _, table := range []string{"runs", "going"} {
		rows, err := handle.QueryContext(ctx, `SELECT DISTINCT job FROM `+table+` WHERE job_id = ''`)
		if err != nil {
			return fmt.Errorf("file the older runs under their jobs: %w", err)
		}
		var names []string
		for rows.Next() {
			var name string
			if err := rows.Scan(&name); err != nil {
				rows.Close()
				return fmt.Errorf("file the older runs under their jobs: %w", err)
			}
			names = append(names, name)
		}
		rows.Close()
		for _, name := range names {
			if _, err := handle.ExecContext(ctx,
				`UPDATE `+table+` SET job_id = ? WHERE job_id = '' AND job = ?`, jobid.Legacy(name), name); err != nil {
				return fmt.Errorf("file the older runs of %q: %w", name, err)
			}
		}
	}
	return nil
}

// Relabel gives the runs of each job the name it goes by now, from a map of
// job ids to names, so a renamed job's older runs are listed under its new
// name. A job that is gone keeps the last name it had.
func (d *DB) Relabel(ctx context.Context, names map[string]string) error {
	for key, name := range names {
		for _, table := range []string{"runs", "going"} {
			if _, err := d.sql.ExecContext(ctx,
				`UPDATE `+table+` SET job = ? WHERE job_id = ? AND job <> ?`, name, key, name); err != nil {
				return fmt.Errorf("give the runs of %q their new name: %w", name, err)
			}
		}
	}
	d.liveMu.Lock()
	for _, l := range d.runs {
		if name, ok := names[l.run.Key()]; ok {
			l.run.Job = name
		}
	}
	d.liveMu.Unlock()
	return nil
}

// Close writes down the runs still going, which the next start records as
// interrupted, and releases the handle.
func (d *DB) Close() error {
	close(d.stop)
	<-d.done
	_ = d.checkpoint(context.Background(), time.Now())
	return d.sql.Close()
}

// Record stores one finished run and everything it did in one transaction,
// because a run row without its entries would read as a run that touched
// nothing. The atomicity itself has no test, since staging a crash between the
// two writes would need a hook that exists only for the test.
func (d *DB) Record(ctx context.Context, r Run, entries []Entry) error {
	return d.record(ctx, r, entries, "")
}

// record is Record for a run that went live under key, whose notes it removes
// in the same transaction.
func (d *DB) record(ctx context.Context, r Run, entries []Entry, key string) error {
	tx, err := d.sql.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("record run for %q: %w", r.Job, err)
	}
	defer tx.Rollback() //nolint:errcheck // a committed transaction rolls back to nothing

	res, err := tx.ExecContext(ctx,
		`INSERT INTO runs (job, job_id, started, finished, copied, moved, trashed, conflicts, dirs_made, dirs_removed, unchanged, skipped, err, answered, no_trash, stopped, stop_reason, twice, offline, undecided)
		 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		r.Job, r.Key(), r.Started.UnixNano(), r.Finished.UnixNano(),
		r.Copied, r.Moved, r.Trashed, r.Conflicts, r.DirsMade, r.DirsRemoved, r.Unchanged, r.Skipped, r.Err, r.Answered, r.NoTrash, r.Stopped, r.StopReason,
		storedTwice(r.Twice), r.Offline, r.Undecided)
	if err != nil {
		return fmt.Errorf("record run for %q: %w", r.Job, err)
	}
	id, err := res.LastInsertId()
	if err != nil {
		return fmt.Errorf("record run for %q: %w", r.Job, err)
	}

	for i, e := range entries {
		if _, err := tx.ExecContext(ctx,
			`INSERT INTO entries (run, seq, kind, side, path, note, size, code, vars, at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			id, i, e.Kind, e.Side, e.Path, e.Note, e.Size, e.Code, storedVars(e.Vars), storedAt(e.At)); err != nil {
			return fmt.Errorf("record entry %d for %q: %w", i, r.Job, err)
		}
	}
	if err := countBytes(ctx, tx, id); err != nil {
		return fmt.Errorf("record run for %q: %w", r.Job, err)
	}
	if key != "" {
		if err := dropInterrupted(ctx, tx, r.Key(), r.Started.UnixNano()); err != nil {
			return fmt.Errorf("record run for %q: %w", r.Job, err)
		}
		if err := forget(ctx, tx, key); err != nil {
			return fmt.Errorf("record run for %q: %w", r.Job, err)
		}
	}
	return tx.Commit()
}

// Entries returns what one run did, in the order it did it, so a failed run
// shows how far it got. A negative id is a run still going.
func (d *DB) Entries(ctx context.Context, run int64) ([]Entry, error) {
	if run < 0 {
		return d.liveEntries(run), nil
	}
	rows, err := d.sql.QueryContext(ctx,
		`SELECT kind, side, path, note, size, code, vars, at FROM entries WHERE run = ? AND kind <> 'record' ORDER BY seq`, run)
	if err != nil {
		return nil, fmt.Errorf("read entries for run %d: %w", run, err)
	}
	return scanEntries(rows)
}

// Newest returns the last n lines a run wrote about files, with every line
// about the run itself, in the order it wrote them. A screen following a big
// run reads this rather than everything, and Summarise for the counts.
func (d *DB) Newest(ctx context.Context, run int64, n int) ([]Entry, error) {
	if run < 0 {
		return d.liveNewest(run, n), nil
	}
	rows, err := d.sql.QueryContext(ctx,
		`SELECT kind, side, path, note, size, code, vars, at FROM (
			SELECT seq, kind, side, path, note, size, code, vars, at FROM entries WHERE run = ? AND kind IN (`+runKinds+`)
			UNION ALL
			SELECT * FROM (SELECT seq, kind, side, path, note, size, code, vars, at FROM entries
				WHERE run = ? AND kind <> 'record' AND kind NOT IN (`+runKinds+`) ORDER BY seq DESC LIMIT ?)
		) ORDER BY seq`, run, run, n)
	if err != nil {
		return nil, fmt.Errorf("read the newest entries for run %d: %w", run, err)
	}
	return scanEntries(rows)
}

func scanEntries(rows *sql.Rows) ([]Entry, error) {
	defer rows.Close()
	var out []Entry
	for rows.Next() {
		var e Entry
		var at int64
		if err := rows.Scan(&e.Kind, &e.Side, &e.Path, proseColumn{&e.Note}, &e.Size, &e.Code, varsColumn{&e.Vars}, &at); err != nil {
			return nil, fmt.Errorf("scan entry: %w", err)
		}
		e.At = readAt(at)
		out = append(out, e)
	}
	return out, rows.Err()
}

// Touch is one thing that happened to one file, with the run, job and time it
// belongs to, so lines from different runs can be told apart.
type Touch struct {
	Entry
	Run   int64
	Job   string
	JobID string `json:",omitempty"`
	When  time.Time
	// Seq is the line's place in its run, which with Job and When names it
	// the same way while the run goes and once it is stored.
	Seq int
}

// Touches returns what one job did to files, newest first, across all of its
// runs. Here and in every other method that takes a job, the job is its id.
func (d *DB) Touches(ctx context.Context, job string, limit int) ([]Touch, error) {
	return d.TouchesLike(ctx, job, "", limit)
}

// TouchesLike is Touches, narrowed to the paths that contain a piece of text.
func (d *DB) TouchesLike(ctx context.Context, job, contains string, limit int) ([]Touch, error) {
	return d.Log(ctx, Filter{Job: job, Contains: contains, Limit: limit})
}

// Filter narrows the per-file log. An empty field does not narrow, so the
// whole log is Filter{}, and a zero Limit takes the default.
type Filter struct {
	// Job narrows to one job, by its id. Empty means every job.
	Job string
	// Contains is a fragment of a path, matched case-insensitively.
	Contains string
	// Kinds narrows to kinds of entry such as copy, trash or error. Empty
	// means all of them.
	Kinds []string
	Limit int
}

// Log is every file this engine has touched, newest first, the runs still
// going included. It narrows in the database, since the log runs to tens of
// thousands of rows and filtering the newest page would not find which run
// touched an older file.
func (d *DB) Log(ctx context.Context, f Filter) ([]Touch, error) {
	d.settle.RLock()
	defer d.settle.RUnlock()
	limit := f.Limit
	if limit <= 0 {
		limit = 50
	}
	// A stored run can still hold a line for a file both sides already had,
	// which is nothing done to it; Entries leaves those out too. A line about
	// the run itself belongs to its run alone.
	where, args := "e.kind <> 'record' AND e.kind NOT IN ("+runKinds+")", []any{}
	if f.Job != "" {
		where += " AND r.job_id = ?"
		args = append(args, f.Job)
	}
	if len(f.Kinds) > 0 {
		where += " AND e.kind IN (" + strings.TrimSuffix(strings.Repeat("?,", len(f.Kinds)), ",") + ")"
		for _, k := range f.Kinds {
			args = append(args, k)
		}
	}
	if f.Contains != "" {
		// LIKE's wildcards are escaped, so an underscore in a path matches
		// only an underscore.
		esc := strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(f.Contains)
		where += ` AND e.path LIKE ? ESCAPE '\'`
		args = append(args, "%"+esc+"%")
	}
	args = append(args, limit)
	rows, err := d.sql.QueryContext(ctx,
		`SELECT e.run, r.job, r.job_id, r.started, e.seq, e.kind, e.side, e.path, e.note, e.size, e.code, e.vars, e.at
		 FROM entries e JOIN runs r ON r.id = e.run
		 WHERE `+where+`
		 ORDER BY r.started DESC, e.seq DESC
		 LIMIT ?`, args...)
	if err != nil {
		return nil, fmt.Errorf("read the file log: %w", err)
	}
	defer rows.Close()

	var out []Touch
	for rows.Next() {
		var t Touch
		var started, at int64
		if err := rows.Scan(&t.Run, &t.Job, &t.JobID, &started, &t.Seq, &t.Kind, &t.Side, &t.Path, proseColumn{&t.Note}, &t.Size, &t.Code, varsColumn{&t.Vars}, &at); err != nil {
			return nil, fmt.Errorf("scan touch: %w", err)
		}
		t.When, t.At = time.Unix(0, started), readAt(at)
		out = append(out, t)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return d.liveTouches(out, f, limit), nil
}

// Show says which runs a listing is asking for. A watching job writes a run
// every few minutes and pushes a daily job off the page, so the quiet runs are
// left out by the query rather than hidden from what was already fetched.
type Show string

const (
	// ShowAll is every run, which is what the log is for.
	ShowAll Show = ""
	// ShowChanged is the runs that copied, moved, trashed, resolved a
	// conflict, or made or removed a folder, plus every failed run.
	ShowChanged Show = "changed"
	// ShowFailed is the runs that ended badly.
	ShowFailed Show = "failed"
	// ShowSucceeded is the runs that ended well, which neither a stopped run
	// nor one the network left did.
	ShowSucceeded Show = "succeeded"
	// ShowUsual is the runs that ended well and that nobody answered, which
	// are what a job's habits are learned from.
	ShowUsual Show = "usual"
)

// where is the SQL condition for this filter, or "" for all runs. The changed
// condition has to match Run.Changed.
func (s Show) where() string {
	switch s {
	case ShowChanged:
		return `(copied + moved + trashed + conflicts + dirs_made + dirs_removed > 0 OR err <> '')`
	case ShowFailed:
		return `err <> ''`
	case ShowSucceeded:
		return succeeded
	case ShowUsual:
		return succeeded + ` AND answered = 0`
	default:
		return ``
	}
}

// Recent returns the newest runs first. An empty job means every job, and
// ShowAll means every run.
func (d *DB) Recent(ctx context.Context, job string, show Show, limit int) ([]Run, error) {
	return d.Between(ctx, job, show, time.Time{}, time.Time{}, limit)
}

// Between is Recent, narrowed to a stretch of time. A zero end means no bound
// that way.
func (d *DB) Between(ctx context.Context, job string, show Show, since, until time.Time, limit int) ([]Run, error) {
	return d.between(ctx, job, show, since, until, limit)
}

// Following is Between with the runs still going among them, for a screen
// that follows the log while it grows. Only such a screen asks for them: a run
// with no end would read as the last run anywhere else.
func (d *DB) Following(ctx context.Context, job string, show Show, since, until time.Time, limit int) ([]Run, error) {
	d.settle.RLock()
	defer d.settle.RUnlock()
	if limit <= 0 {
		limit = 20
	}
	stored, err := d.between(ctx, job, show, since, until, limit)
	if err != nil {
		return nil, err
	}
	return d.liveRuns(stored, job, show, since, until, limit), nil
}

func (d *DB) between(ctx context.Context, job string, show Show, since, until time.Time, limit int) ([]Run, error) {
	if limit <= 0 {
		limit = 20
	}
	query := `SELECT id, job, job_id, started, finished, copied, moved, trashed, conflicts, dirs_made, dirs_removed, unchanged, skipped, err, answered, no_trash, stopped, stop_reason, twice, offline, COALESCE(bytes, 0), COALESCE(undecided, 0)
	          FROM runs`
	args := []any{}
	var conds []string
	if job != "" {
		conds = append(conds, `job_id = ?`)
		args = append(args, job)
	}
	if w := show.where(); w != "" {
		conds = append(conds, w)
	}
	if !since.IsZero() {
		conds = append(conds, `started >= ?`)
		args = append(args, since.UnixNano())
	}
	if !until.IsZero() {
		conds = append(conds, `started <= ?`)
		args = append(args, until.UnixNano())
	}
	if len(conds) > 0 {
		query += ` WHERE ` + strings.Join(conds, ` AND `)
	}
	query += ` ORDER BY started DESC LIMIT ?`
	args = append(args, limit)

	rows, err := d.sql.QueryContext(ctx, query, args...)
	if err != nil {
		return nil, fmt.Errorf("read history: %w", err)
	}
	defer rows.Close()

	var out []Run
	for rows.Next() {
		var r Run
		var started, finished int64
		if err := rows.Scan(&r.ID, &r.Job, &r.JobID, &started, &finished, &r.Copied, &r.Moved, &r.Trashed,
			&r.Conflicts, &r.DirsMade, &r.DirsRemoved, &r.Unchanged, &r.Skipped, proseColumn{&r.Err}, &r.Answered, &r.NoTrash, &r.Stopped, &r.StopReason, twiceColumn{&r.Twice}, &r.Offline, &r.Bytes, &r.Undecided); err != nil {
			return nil, fmt.Errorf("scan run: %w", err)
		}
		r.Started = time.Unix(0, started)
		r.Finished = time.Unix(0, finished)
		out = append(out, r)
	}
	return out, rows.Err()
}

// After returns up to limit stored runs recorded after the run with id after,
// oldest first. Ids grow in the order runs are recorded, so a reader can
// page through the log with the last id it saw.
func (d *DB) After(ctx context.Context, after int64, limit int) ([]Run, error) {
	rows, err := d.sql.QueryContext(ctx, `
		SELECT id, job, job_id, started, finished, copied, moved, trashed, conflicts, dirs_made, dirs_removed, unchanged, skipped, err, answered, stopped, stop_reason, twice, offline, COALESCE(bytes, 0), COALESCE(undecided, 0)
		FROM runs WHERE id > ? ORDER BY id LIMIT ?`, after, limit)
	if err != nil {
		return nil, fmt.Errorf("read the runs after %d: %w", after, err)
	}
	defer rows.Close()

	var out []Run
	for rows.Next() {
		var r Run
		var started, finished int64
		if err := rows.Scan(&r.ID, &r.Job, &r.JobID, &started, &finished, &r.Copied, &r.Moved, &r.Trashed,
			&r.Conflicts, &r.DirsMade, &r.DirsRemoved, &r.Unchanged, &r.Skipped, proseColumn{&r.Err}, &r.Answered, &r.Stopped, &r.StopReason, twiceColumn{&r.Twice}, &r.Offline, &r.Bytes, &r.Undecided); err != nil {
			return nil, fmt.Errorf("scan run: %w", err)
		}
		r.Started = time.Unix(0, started)
		r.Finished = time.Unix(0, finished)
		out = append(out, r)
	}
	return out, rows.Err()
}

// Latest is one job's newest stored run, with how many runs the job started
// since a given moment.
type Latest struct {
	Run
	Since int
}

// Latest returns every job's newest run, newest first, so a job that runs once
// a day keeps its place beside one that runs every minute. since is usually the
// start of the viewer's day.
func (d *DB) Latest(ctx context.Context, since time.Time) ([]Latest, error) {
	rows, err := d.sql.QueryContext(ctx, `
		SELECT r.id, r.job, r.job_id, r.started, r.finished, r.copied, r.moved, r.trashed, r.conflicts,
		       r.dirs_made, r.dirs_removed, r.unchanged, r.skipped, r.err, r.no_trash, r.stopped, r.twice, r.offline, COALESCE(r.bytes, 0), COALESCE(r.undecided, 0),
		       (SELECT COUNT(*) FROM runs c WHERE c.job_id = r.job_id AND c.started >= ?)
		FROM runs r
		WHERE r.id = (SELECT m.id FROM runs m WHERE m.job_id = r.job_id ORDER BY m.started DESC LIMIT 1)
		ORDER BY r.started DESC`, since.UnixNano())
	if err != nil {
		return nil, fmt.Errorf("read the latest runs: %w", err)
	}
	defer rows.Close()

	var out []Latest
	for rows.Next() {
		var l Latest
		var started, finished int64
		if err := rows.Scan(&l.ID, &l.Job, &l.JobID, &started, &finished, &l.Copied, &l.Moved, &l.Trashed,
			&l.Conflicts, &l.DirsMade, &l.DirsRemoved, &l.Unchanged, &l.Skipped, proseColumn{&l.Err}, &l.NoTrash, &l.Stopped, twiceColumn{&l.Twice}, &l.Offline, &l.Bytes, &l.Undecided, &l.Since); err != nil {
			return nil, fmt.Errorf("scan run: %w", err)
		}
		l.Started = time.Unix(0, started)
		l.Finished = time.Unix(0, finished)
		out = append(out, l)
	}
	return out, rows.Err()
}

// EachRecent returns up to n stored runs of each of jobs, newest first. Each
// job is one query down the (job, started) index, so years of history cost no
// more than a week of it.
func (d *DB) EachRecent(ctx context.Context, jobs []string, n int) (map[string][]Run, error) {
	out := make(map[string][]Run, len(jobs))
	for _, job := range jobs {
		runs, err := d.Recent(ctx, job, ShowAll, n)
		if err != nil {
			return nil, fmt.Errorf("read the recent runs of %q: %w", job, err)
		}
		if len(runs) > 0 {
			out[job] = runs
		}
	}
	return out, nil
}

// FirstRuns returns when each job's oldest run the history still holds
// started, by the job's id, or by its name for a run from before the ids.
func (d *DB) FirstRuns(ctx context.Context) (map[string]time.Time, error) {
	rows, err := d.sql.QueryContext(ctx,
		`SELECT COALESCE(NULLIF(job_id, ''), job), MIN(started) FROM runs GROUP BY 1`)
	if err != nil {
		return nil, fmt.Errorf("first runs: %w", err)
	}
	defer rows.Close()
	out := map[string]time.Time{}
	for rows.Next() {
		var key string
		var started int64
		if err := rows.Scan(&key, &started); err != nil {
			return nil, fmt.Errorf("first runs: %w", err)
		}
		out[key] = time.Unix(0, started).UTC()
	}
	return out, rows.Err()
}

// LastSuccess returns when a job last finished its work without an error, and
// whether it ever has. A stopped run did not finish it, nor did one the
// network left.
func (d *DB) LastSuccess(ctx context.Context, job string) (time.Time, bool, error) {
	return d.lastFinished(ctx, job, succeeded)
}

// LastStopped returns when somebody last stopped a run of the job, and whether
// anybody ever did. A run that ended with the program was stopped by nobody.
func (d *DB) LastStopped(ctx context.Context, job string) (time.Time, bool, error) {
	return d.lastFinished(ctx, job, wasStopped)
}

const (
	succeeded  = `err = '' AND stopped = 0 AND offline = 0`
	wasStopped = `stopped = 1 AND stop_reason <> '` + StoppedEnding + `'`
)

func (d *DB) lastFinished(ctx context.Context, job, where string) (time.Time, bool, error) {
	var finished int64
	err := d.sql.QueryRowContext(ctx,
		`SELECT finished FROM runs WHERE job_id = ? AND `+where+` ORDER BY started DESC LIMIT 1`, job).Scan(&finished)
	if err == sql.ErrNoRows {
		return time.Time{}, false, nil
	}
	if err != nil {
		return time.Time{}, false, fmt.Errorf("last run of %q: %w", job, err)
	}
	return time.Unix(0, finished), true, nil
}

// FailuresSince counts the runs of one job that began at or after a given
// moment and ended badly, and reports when the last of them finished. Passed
// the job's last success, it counts the failures in a row; the zero time
// counts them all.
func (d *DB) FailuresSince(ctx context.Context, job string, since time.Time) (int, time.Time, error) {
	// UnixNano is undefined for the zero time.
	cut := int64(math.MinInt64)
	if !since.IsZero() {
		cut = since.UnixNano()
	}
	var count int
	var last sql.NullInt64
	err := d.sql.QueryRowContext(ctx,
		`SELECT COUNT(*), MAX(finished) FROM runs WHERE job_id = ? AND err != '' AND started >= ?`,
		job, cut).Scan(&count, &last)
	if err != nil {
		return 0, time.Time{}, fmt.Errorf("failures for %q: %w", job, err)
	}
	if !last.Valid {
		return count, time.Time{}, nil
	}
	return count, time.Unix(0, last.Int64), nil
}

// LeftLastTime returns the paths the job's newest recorded run left for later.
func (d *DB) LeftLastTime(ctx context.Context, job string) (map[string]bool, error) {
	return d.LeftSince(ctx, job, time.Unix(0, math.MaxInt64))
}

// LeftSince returns the paths every run of the job has left for later, from
// the one that was the newest at that time up to the newest there is.
func (d *DB) LeftSince(ctx context.Context, job string, at time.Time) (map[string]bool, error) {
	rows, err := d.sql.QueryContext(ctx,
		`WITH since AS (SELECT id FROM runs WHERE job_id = ? AND started >=
		   (SELECT MAX(started) FROM runs WHERE job_id = ? AND started <= ?))
		 SELECT path FROM entries WHERE kind = 'skip' AND run IN since
		 GROUP BY path HAVING COUNT(DISTINCT run) = (SELECT COUNT(*) FROM since)`, job, job, at.UnixNano())
	if err != nil {
		return nil, fmt.Errorf("left for later by %q: %w", job, err)
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, fmt.Errorf("left for later by %q: %w", job, err)
		}
		out[p] = true
	}
	return out, rows.Err()
}

// Named is the id of the job whose newest run went by this name, for a job
// that is gone and is asked for by the name it had last.
func (d *DB) Named(ctx context.Context, name string) (string, bool) {
	var key string
	err := d.sql.QueryRowContext(ctx, `SELECT job_id FROM runs WHERE job = ? ORDER BY started DESC LIMIT 1`, name).Scan(&key)
	return key, err == nil
}

// Prune drops runs, openings and lines of the system log older than the given
// age, so the log does not grow without bound on a machine nobody looks at.
// Each job keeps the runs its schedule is read from, however old; see kept.
func (d *DB) Prune(ctx context.Context, keep time.Duration, now time.Time) (int64, error) {
	if keep <= 0 {
		return 0, nil
	}
	// A run that ends meanwhile waits here for its record rather than on
	// SQLite's lock, whose five seconds a rewrite of a large file can outlast.
	d.flushMu.Lock()
	defer d.flushMu.Unlock()

	cut := now.Add(-keep).UnixNano()
	old := `SELECT id FROM runs WHERE started < ? AND id NOT IN (` + kept + `)`
	// Entries go first, while their runs can still be found. SQLite does not
	// enforce the foreign key, so orphaned entries would stay for ever.
	if _, err := d.sql.ExecContext(ctx, `DELETE FROM entries WHERE run IN (`+old+`)`, cut); err != nil {
		return 0, fmt.Errorf("prune history entries: %w", err)
	}
	if _, err := d.sql.ExecContext(ctx, `DELETE FROM openings WHERE at < ?`, cut); err != nil {
		return 0, fmt.Errorf("prune the openings: %w", err)
	}
	if _, err := d.sql.ExecContext(ctx, `DELETE FROM system_log WHERE at < ?`, cut); err != nil {
		return 0, fmt.Errorf("prune the system log: %w", err)
	}
	res, err := d.sql.ExecContext(ctx, `DELETE FROM runs WHERE id IN (`+old+`)`, cut)
	if err != nil {
		return 0, fmt.Errorf("prune history: %w", err)
	}
	n, _ := res.RowsAffected()
	if _, err := d.sql.ExecContext(ctx,
		`INSERT INTO pruned (id, at) VALUES (1, ?) ON CONFLICT (id) DO UPDATE SET at = excluded.at`, now.UnixNano()); err != nil {
		return n, fmt.Errorf("note when history was pruned: %w", err)
	}
	if err := d.compact(ctx); err != nil {
		return n, fmt.Errorf("give back the space the pruned runs took: %w", err)
	}
	return n, nil
}

// kept is the runs a prune leaves, whatever their age: each job's newest run,
// newest success and newest run somebody stopped, from which the scheduler
// reads when the job is due, whether it is backing off and what it left for
// later.
var kept = strings.Join([]string{newest(`TRUE`), newest(succeeded), newest(wasStopped)}, ` UNION `)

func newest(where string) string {
	return `SELECT id FROM (SELECT id, ROW_NUMBER() OVER (PARTITION BY job_id ORDER BY started DESC) AS n
	        FROM runs WHERE ` + where + `) WHERE n = 1`
}

// compact gives the room deleted rows leave back to the disk once it is a
// quarter of the file. SQLite fills free pages with new rows first, so a daily
// prune seldom gets there and the rewrite stays rare.
func (d *DB) compact(ctx context.Context) error {
	var pages, free int64
	if err := d.sql.QueryRowContext(ctx, `PRAGMA page_count`).Scan(&pages); err != nil {
		return err
	}
	if err := d.sql.QueryRowContext(ctx, `PRAGMA freelist_count`).Scan(&free); err != nil {
		return err
	}
	if free*4 < pages {
		return nil
	}
	if _, err := d.sql.ExecContext(ctx, `VACUUM`); err != nil {
		return err
	}
	// The rewrite went into the write-ahead log, and the file shrinks only
	// once that has been copied back.
	_, err := d.sql.ExecContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`)
	return err
}

// LastPruned returns when Prune last ran, and whether it ever has.
func (d *DB) LastPruned(ctx context.Context) (time.Time, bool, error) {
	var at int64
	err := d.sql.QueryRowContext(ctx, `SELECT at FROM pruned`).Scan(&at)
	if err == sql.ErrNoRows {
		return time.Time{}, false, nil
	}
	if err != nil {
		return time.Time{}, false, fmt.Errorf("read when history was last pruned: %w", err)
	}
	return time.Unix(0, at), true, nil
}
