package history

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// Check is one check of the content of a job's files, done or on its way.
type Check struct {
	Began time.Time
	// Finished is zero while the check goes, stopped or not.
	Finished time.Time

	// After is the last file done and Tries how often the check stopped at
	// the next one, which is all it needs to go on.
	After string
	Tries int

	Done, Total int
	// Compared counts the files whose content was compared, Unread those that
	// went by size and time.
	Compared, Unread int

	Found int
	// Findings is what was found, as the check wrote it in JSON.
	Findings []byte
}

// Checked is what is known about the checks of one job. Seen is when a check
// was first planned for it.
type Checked struct {
	Seen        time.Time
	Last, Going *Check
}

// AwaitCheck notes a job that is to be checked from now on, with its sides,
// whose change makes earlier checks worthless. A job already noted stays as
// it is.
func (d *DB) AwaitCheck(ctx context.Context, job, sides string, seen time.Time) error {
	if _, err := d.sql.ExecContext(ctx,
		`INSERT OR IGNORE INTO check_jobs (job_id, sides, seen) VALUES (?, ?, ?)`, job, sides, seen.UnixNano()); err != nil {
		return fmt.Errorf("note the job to check: %w", err)
	}
	return nil
}

// SaveCheck keeps a check, a finished one in place of the one before it. A
// check whose job was forgotten while it went leaves nothing behind.
func (d *DB) SaveCheck(ctx context.Context, job string, c Check) error {
	tx, err := d.sql.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("keep the check: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // a committed transaction rolls back to nothing

	going := c.Finished.IsZero()
	if _, err := tx.ExecContext(ctx,
		`INSERT OR REPLACE INTO checks (job_id, going, began, finished, after, tries, done, total, compared, unread, found, findings)
		 SELECT job_id, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM check_jobs WHERE job_id = ?`,
		going, c.Began.UnixNano(), storedAt(c.Finished), c.After, c.Tries, c.Done, c.Total, c.Compared, c.Unread, c.Found, string(c.Findings), job); err != nil {
		return fmt.Errorf("keep the check: %w", err)
	}
	if !going {
		if _, err := tx.ExecContext(ctx, `DELETE FROM checks WHERE job_id = ? AND going`, job); err != nil {
			return fmt.Errorf("keep the check: %w", err)
		}
	}
	return tx.Commit()
}

// Checked returns what is known about the checks of one job, and whether it
// was noted for them.
func (d *DB) Checked(ctx context.Context, job string) (Checked, bool, error) {
	var seen int64
	err := d.sql.QueryRowContext(ctx, `SELECT seen FROM check_jobs WHERE job_id = ?`, job).Scan(&seen)
	if errors.Is(err, sql.ErrNoRows) {
		return Checked{}, false, nil
	}
	if err != nil {
		return Checked{}, false, fmt.Errorf("read the checks of a job: %w", err)
	}
	c := Checked{Seen: readAt(seen)}
	rows, err := d.sql.QueryContext(ctx,
		`SELECT job_id, began, finished, after, tries, done, total, compared, unread, found, findings FROM checks WHERE job_id = ?`, job)
	if err != nil {
		return Checked{}, false, fmt.Errorf("read the checks of a job: %w", err)
	}
	err = eachCheck(rows, func(_ string, one *Check) { c.add(one) })
	return c, err == nil, err
}

// AllChecked is Checked for every job noted, without the findings.
func (d *DB) AllChecked(ctx context.Context) (map[string]Checked, error) {
	rows, err := d.sql.QueryContext(ctx, `SELECT job_id, seen FROM check_jobs`)
	if err != nil {
		return nil, fmt.Errorf("read the checks: %w", err)
	}
	defer rows.Close()
	out := map[string]Checked{}
	for rows.Next() {
		var job string
		var seen int64
		if err := rows.Scan(&job, &seen); err != nil {
			return nil, fmt.Errorf("read the checks: %w", err)
		}
		out[job] = Checked{Seen: readAt(seen)}
	}
	if err := rows.Err(); err != nil {
		return nil, fmt.Errorf("read the checks: %w", err)
	}
	rows, err = d.sql.QueryContext(ctx,
		`SELECT job_id, began, finished, after, tries, done, total, compared, unread, found, '' FROM checks`)
	if err != nil {
		return nil, fmt.Errorf("read the checks: %w", err)
	}
	err = eachCheck(rows, func(job string, one *Check) {
		if c, ok := out[job]; ok {
			c.add(one)
			out[job] = c
		}
	})
	return out, err
}

func (c *Checked) add(one *Check) {
	if one.Finished.IsZero() {
		c.Going = one
	} else {
		c.Last = one
	}
}

func eachCheck(rows *sql.Rows, take func(job string, c *Check)) error {
	defer rows.Close()
	for rows.Next() {
		var job, findings string
		var began, finished int64
		c := &Check{}
		if err := rows.Scan(&job, &began, &finished, &c.After, &c.Tries, &c.Done, &c.Total, &c.Compared, &c.Unread, &c.Found, &findings); err != nil {
			return fmt.Errorf("read a check: %w", err)
		}
		c.Began, c.Finished = readAt(began), readAt(finished)
		if findings != "" {
			c.Findings = []byte(findings)
		}
		take(job, c)
	}
	return rows.Err()
}

// ReplaceFindings writes what is left of the findings of a check, unless it
// has gone on or been replaced since c was read.
func (d *DB) ReplaceFindings(ctx context.Context, job string, c Check) error {
	if _, err := d.sql.ExecContext(ctx,
		`UPDATE checks SET found = ?, findings = ? WHERE job_id = ? AND began = ? AND finished = ? AND after = ?`,
		c.Found, string(c.Findings), job, c.Began.UnixNano(), storedAt(c.Finished), c.After); err != nil {
		return fmt.Errorf("keep what is left of the findings: %w", err)
	}
	return nil
}

// ForgetChecks drops all that is known about the checks of some jobs.
func (d *DB) ForgetChecks(ctx context.Context, jobs ...string) error {
	tx, err := d.sql.BeginTx(ctx, nil)
	if err != nil {
		return fmt.Errorf("forget the checks: %w", err)
	}
	defer tx.Rollback() //nolint:errcheck // a committed transaction rolls back to nothing
	for _, job := range jobs {
		for _, table := range []string{"check_jobs", "checks"} {
			if _, err := tx.ExecContext(ctx, `DELETE FROM `+table+` WHERE job_id = ?`, job); err != nil {
				return fmt.Errorf("forget the checks: %w", err)
			}
		}
	}
	return tx.Commit()
}

// KeepChecks forgets the checks of every job that is not in sides, or is
// there with other sides than it was noted with, and returns those jobs.
func (d *DB) KeepChecks(ctx context.Context, sides map[string]string) ([]string, error) {
	rows, err := d.sql.QueryContext(ctx, `SELECT job_id, sides FROM check_jobs`)
	if err != nil {
		return nil, fmt.Errorf("read the checks: %w", err)
	}
	defer rows.Close()
	var gone []string
	for rows.Next() {
		var job, was string
		if err := rows.Scan(&job, &was); err != nil {
			return nil, fmt.Errorf("read the checks: %w", err)
		}
		if now, ok := sides[job]; !ok || now != was {
			gone = append(gone, job)
		}
	}
	if err := rows.Err(); err != nil || len(gone) == 0 {
		return nil, err
	}
	return gone, d.ForgetChecks(ctx, gone...)
}
