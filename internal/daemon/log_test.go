package daemon

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

// loggedBy returns what a runner logs for a job with this left side while use
// works with it.
func loggedBy(t *testing.T, left string, use func(*Runner)) []string {
	t.Helper()
	dir := t.TempDir()
	hist, err := history.Open(context.Background(), filepath.Join(dir, "history.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { hist.Close() })
	cfg := &job.Config{Jobs: []job.Job{{Name: "photos", Left: left, Right: dir, State: filepath.Join(dir, "state.db")}}, ParallelJobs: 1}
	var lines []string
	use(New(cfg, hist, func(format string, args ...any) { lines = append(lines, fmt.Sprintf(format, args...)) }))
	return lines
}

func TestTheLogHoldsNoPasswordOfASide(t *testing.T) {
	lines := loggedBy(t, ":sftp,host=nas.lan,user=me,pass=geheim:photos", func(r *Runner) {
		if _, err := r.runAndReport(context.Background(), "photos"); err == nil {
			t.Error("a side with a password that is none was opened")
		}
	})
	all := strings.Join(lines, "\n")
	if !strings.Contains(all, "photos failed") || strings.Contains(all, "geheim") {
		t.Errorf("logged:\n%s", all)
	}
}

func TestAFileNameMakesNoLogLineOfItsOwn(t *testing.T) {
	lines := loggedBy(t, "", func(r *Runner) {
		r.log("%s: %s is left for later", "photos", "a\nphotos: nothing to do\r\x1b[2K\u0085\u2028.txt")
	})
	if len(lines) != 1 || strings.ContainsFunc(lines[0], func(c rune) bool { return c < ' ' || c == '\u0085' || c == '\u2028' }) {
		t.Errorf("logged %q", lines)
	}
}

// The owner's own log keeps what helps with a failed command or a wrong path.
func TestTheLogKeepsFoldersAndTheOutputOfCommands(t *testing.T) {
	const line = "photos: the command after the run failed: exit status 1: /home/anna/after.sh: not found"
	if lines := loggedBy(t, "", func(r *Runner) { r.log("%s", line) }); len(lines) != 1 || lines[0] != line {
		t.Errorf("logged %q", lines)
	}
}
