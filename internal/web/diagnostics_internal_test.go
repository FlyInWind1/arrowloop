package web

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
	"unicode/utf8"
)

func init() {
	diagCPUWindow = 100 * time.Millisecond
	diagReachTimeout = 500 * time.Millisecond
}

func TestAPublicAddressIsHidden(t *testing.T) {
	for in, want := range map[string]string{
		"192.168.10.10/24": "192.168.10.10/24",
		"172.17.0.3/16":    "172.17.0.3/16",
		"fe80::1/64":       "fe80::1/64",
		"fd00::5/64":       "fd00::5/64",
		"203.0.113.7/24":   "public IPv4/24",
		"2001:db8::7/64":   "public IPv6/64",
		"garbage":          "unreadable",
	} {
		if got := shownAddress(in); got != want {
			t.Errorf("shownAddress(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestTheTopListCountsFlatAndCumulativeTime(t *testing.T) {
	top := topFunctions([]profileSample{
		{stack: []string{"main.spin", "main.run"}, nanos: 300},
		{stack: []string{"main.spin", "main.run"}, nanos: 100},
		{stack: []string{"runtime.gcBgMarkWorker"}, nanos: 100},
		{stack: []string{"main.run"}, nanos: 0},
	}, 30)
	if len(top) != 3 || top[0].name != "main.spin" || top[0].flat != 400 || top[0].cum != 400 {
		t.Fatalf("top = %+v, want main.spin first with 400 flat", top)
	}
	for _, f := range top {
		if f.name == "main.run" && (f.flat != 0 || f.cum != 400) {
			t.Errorf("main.run = %+v, want 0 flat and 400 cumulative", f)
		}
	}
}

func spinFor(d time.Duration) int {
	n := 0
	for end := time.Now().Add(d); time.Now().Before(end); {
		n++
	}
	return n
}

func TestTheProfileIsReadWithoutAnyLibrary(t *testing.T) {
	go spinFor(300 * time.Millisecond)
	r := measureCPU(200 * time.Millisecond)
	if r.ProfileErr != "" {
		t.Fatalf("no profile: %s", r.ProfileErr)
	}
	if r.SampledNanos == 0 || len(r.Top) == 0 {
		t.Fatalf("the profile read as empty: %+v", r)
	}
	found := false
	for _, f := range r.Top {
		found = found || f.name == "github.com/junkerderprovinz/arrowloop/internal/web.spinFor"
	}
	if !found {
		t.Errorf("the busy function is not among %+v", r.Top)
	}
}

func TestAFolderThatIsThereAnswers(t *testing.T) {
	if err := folderThere(t.TempDir()); err != nil {
		t.Errorf("folderThere = %v, want nil", err)
	}
}

func TestAMissingFolderOrAFileDoesNotAnswer(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "file")
	if err := os.WriteFile(file, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	for path, want := range map[string]error{filepath.Join(dir, "gone"): errNoFolder, file: errNotAFolder} {
		if err := folderThere(path); err != want {
			t.Errorf("folderThere(%s) = %v, want %v", path, err, want)
		}
	}
}

func TestATargetThatTakesTooLongCountsAsSilent(t *testing.T) {
	block := make(chan struct{})
	defer close(block)
	began := time.Now()
	err := answerWithin(context.Background(), 50*time.Millisecond, func(context.Context) error {
		<-block
		return nil
	})
	if err != errSilent || time.Since(began) > time.Second {
		t.Errorf("answerWithin = %v after %s, want errSilent at once", err, time.Since(began))
	}
}

func TestTheProcessFileReadsTheKernelsCounters(t *testing.T) {
	if _, err := os.Stat("/proc/self/stat"); err != nil {
		t.Skip("no /proc on this system")
	}
	p := readProcSelf()
	if p.threads == 0 || p.rssBytes == 0 {
		t.Errorf("readProcSelf = %+v, want threads and resident memory", p)
	}
}

func TestEveryPartStaysWhenAllOfThemAreLong(t *testing.T) {
	var parts []diagFile
	for _, name := range []string{"system.json", "process.json", "cpu-top.txt", "goroutines.txt", "heap.txt", "tools.json", "state.json", "settings.json", "jobs.json", "runs.json", "findings.json", "systemlog.json", "log.txt"} {
		parts = append(parts, diagFile{Name: name, Data: []byte(strings.Repeat("ünïcödé "+name+" ```\n", 20000))})
	}
	text := reportText("## ArrowLoop diagnostics\n", parts)
	if len(text) > reportBudget {
		t.Errorf("the report is %d characters, over its budget of %d", len(text), reportBudget)
	}
	if !utf8.ValidString(text) {
		t.Errorf("a cut split a character")
	}
	for _, p := range parts {
		if !strings.Contains(text, "<details><summary>"+p.Name) {
			t.Errorf("%s was crowded out", p.Name)
		}
	}
	if !strings.Contains(text, "````text\n") {
		t.Errorf("a part holding a fence is not fenced around it")
	}
}
