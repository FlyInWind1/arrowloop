package web

import (
	"context"
	"fmt"
	"net/http"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/boot"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/scrub"
)

// Above these an idle engine is not idle any more.
const (
	idleCPUPercent = 50
	manyGoroutines = 2000
	manyOpenFiles  = 1000
)

// The summary counts failures among the newest summaryRunsWindow runs and
// lists the summaryTopCount busiest functions.
const (
	summaryRunsWindow = 50
	summaryTopCount   = 10
)

// diagFacts is what the summary is written from, gathered once for the
// report and its members alike.
type diagFacts struct {
	cpu     cpuReading
	system  diagSystem
	process diagProcess
	tools   diagTools
	state   diagState
	cfg     *job.Config
	// clean scrubs a text that may quote a job's side.
	clean func(string) string
	// runs are the newest runs with their errors scrubbed.
	runs    []history.Run
	runsErr error
}

func (s *Server) gatherFacts(ctx context.Context, window time.Duration) diagFacts {
	cfg := s.Runner.Config()
	f := diagFacts{cpu: measureCPU(window), cfg: cfg, clean: scrub.Knowing(cfg.Jobs)}
	f.system = s.systemDiagnostics(f.cpu)
	f.process = processDiagnostics(f.cpu)
	f.tools = s.toolsDiagnostics()
	runs, err := s.History.Recent(ctx, "", history.ShowAll, reportRuns)
	f.runs, f.runsErr = make([]history.Run, 0, len(runs)), err
	// The failure is read again from the scrubbed text, without the paths
	// the run kept beside it.
	for _, run := range runs {
		run.Err, run.Twice = f.clean(run.Err), nil
		f.runs = append(f.runs, run)
	}
	f.state = s.stateDiagnostics(ctx, cfg, f.clean)
	return f
}

// summaryText is summary.md: what a person pastes into the issue, short
// enough to read there and plain enough to need no file.
func (f diagFacts) summaryText() string {
	var b strings.Builder
	line := func(format string, a ...any) { fmt.Fprintf(&b, "- "+format+"\n", a...) }
	sys, proc := f.system, f.process

	b.WriteString("## ArrowLoop diagnostics\n\n")
	line("Version: %s (%s, %s/%s)", boot.Version, proc.GoVersion, runtime.GOOS, runtime.GOARCH)
	line("Platform: %s", joinSet(sys.Deployment, sys.System, prefixed("kernel ", sys.Kernel)))
	line("Hardware: %d CPUs%s, %s memory, %s available", sys.CPUs, prefixed(", ", sys.CPUModel), bytesText(sys.MemTotalBytes), bytesText(sys.MemAvailableBytes))
	line("Container: %s", f.containerText())
	line("Uptime: %s", time.Duration(proc.UptimeSeconds*int64(time.Second)))
	line("CPU now, over %s: ArrowLoop %s, its container %s, the whole host %s", f.cpu.Window, percentText(f.cpu.ProcessPercent), percentText(f.cpu.ContainerPercent), percentText(f.cpu.HostBusyPercent))
	line("Memory now: %s resident, Go heap %s, %s GC cycles", bytesText(proc.RSSBytes), bytesText(int64(proc.Runtime["/memory/classes/heap/objects:bytes"])), strconv.FormatFloat(proc.Runtime["/gc/cycles/total:gc-cycles"], 'f', 0, 64))
	line("Goroutines: %d, threads %d, open files %d, GOMAXPROCS %d", proc.Goroutines, proc.Threads, proc.OpenFiles, proc.GOMAXPROCS)
	line("Jobs: %d, automatic runs %s", len(f.cfg.Jobs), either(f.state.AutomaticPaused, "paused", "on"))
	line("Jobs running: %d, waiting for their turn %d, waiting for a drive or folder %d", len(f.state.Jobs.Running), len(f.state.Jobs.Queued), len(f.state.Jobs.Waiting))
	line("Failed runs: %s", f.failedRunsText())
	line("Targets: %s", f.targetsText())
	line("Pairing: %s", f.pairingText())
	line("Fortress: %s", f.fortressText())

	b.WriteString("\n### Where the CPU time goes\n\n")
	if len(f.cpu.Top) == 0 {
		_, rest, _ := strings.Cut(cpuTopText(f.cpu), "\n")
		b.WriteString(rest)
	} else {
		top := f.cpu
		top.Top = top.Top[:min(summaryTopCount, len(top.Top))]
		b.WriteString("```\n" + cpuTopText(top) + "```\n")
	}

	b.WriteString("\n### What looks wrong\n\n")
	wrong := f.wrongs()
	if len(wrong) == 0 {
		b.WriteString("Nothing stands out.\n")
	}
	for _, w := range wrong {
		b.WriteString("- " + w + "\n")
	}
	return b.String()
}

func (f diagFacts) containerText() string {
	cg := f.system.Cgroup
	if f.system.Container == "none" {
		return "none"
	}
	cpu := "no CPU limit"
	if cg.CPULimit > 0 {
		cpu = "CPU limit " + strconv.FormatFloat(cg.CPULimit, 'f', -1, 64)
	}
	mem := "no memory limit"
	if n, err := strconv.ParseInt(cg.MemoryMax, 10, 64); err == nil {
		mem = "memory limit " + bytesText(n)
	}
	return joinSet(f.system.Container, cpu, mem)
}

func (f diagFacts) failedRunsText() string {
	if f.runsErr != nil {
		return "unknown, " + f.clean(f.runsErr.Error())
	}
	failed, newest := 0, ""
	for _, r := range f.runs[:min(summaryRunsWindow, len(f.runs))] {
		if !r.Failed() {
			continue
		}
		failed++
		if newest == "" {
			newest = fmt.Sprintf(", the newest on %s: %s: %s", r.Started.UTC().Format("2006-01-02 15:04"), r.Job, firstLine(r.Err))
		}
	}
	return fmt.Sprintf("%d of the last %d%s", failed, min(summaryRunsWindow, len(f.runs)), newest)
}

func (f diagFacts) targetsText() string {
	checked, reached := 0, 0
	for _, r := range f.state.Targets {
		if r.Checked {
			checked++
		}
		if r.Reachable {
			reached++
		}
	}
	return fmt.Sprintf("%d of %d checked answer", reached, checked)
}

func (f diagFacts) pairingText() string {
	p := f.state.Pairing
	if !p.Active {
		return "off"
	}
	return fmt.Sprintf("on, relay %s, %d members online, %d of them direct, %d away",
		either(p.RelayConnected, "connected", "not connected"), p.Members, p.InReach, p.Away)
}

func (f diagFacts) fortressText() string {
	fo := f.state.Fortress
	if !fo.Joined {
		return "off"
	}
	return fmt.Sprintf("joined, %d members, %d online", fo.Members, fo.Online)
}

// wrongs are the readings that stand out, each as a sentence.
func (f diagFacts) wrongs() []string {
	var out []string
	if p := f.cpu.ProcessPercent; p != nil && *p >= idleCPUPercent && len(f.state.Jobs.Running) == 0 {
		out = append(out, fmt.Sprintf("ArrowLoop used %s CPU while no job ran.", percentText(p)))
	}
	if p := f.cpu.HostBusyPercent; p != nil && *p >= 90 {
		out = append(out, fmt.Sprintf("The host's CPUs were %s busy.", percentText(p)))
	}
	if n := f.process.Goroutines; n >= manyGoroutines {
		out = append(out, fmt.Sprintf("%d goroutines run, far more than an idle engine needs.", n))
	}
	if n := f.process.OpenFiles; n >= manyOpenFiles {
		out = append(out, fmt.Sprintf("%d files are open.", n))
	}
	cg := f.system.Cgroup
	if limit, err := strconv.ParseInt(cg.MemoryMax, 10, 64); err == nil && limit > 0 {
		if used, err := strconv.ParseInt(cg.MemoryCurrent, 10, 64); err == nil && used*10 >= limit*9 {
			out = append(out, fmt.Sprintf("The container uses %s of its %s memory limit.", bytesText(used), bytesText(limit)))
		}
	}
	if n, _ := strconv.ParseInt(cg.CPUStat["nr_throttled"], 10, 64); n > 0 {
		out = append(out, fmt.Sprintf("The CPU limit held the container back %d times.", n))
	}
	if p := f.state.Pairing; p.Active && !p.RelayConnected {
		out = append(out, "The pairing is on, but the relay is not connected.")
	}
	for _, name := range f.state.Jobs.Waiting {
		out = append(out, fmt.Sprintf("The job %s waits for a drive or a folder that is not there.", name))
	}
	for _, r := range f.state.Targets {
		if r.Checked && !r.Reachable {
			out = append(out, fmt.Sprintf("The target %s cannot be reached: %s.", r.Target, strings.TrimSuffix(r.Error, ".")))
		}
	}
	for _, t := range f.state.VPN {
		if t.Error != "" {
			out = append(out, fmt.Sprintf("A VPN tunnel of %s failed: %s.", t.Provider, strings.TrimSuffix(t.Error, ".")))
		}
	}
	if f.cpu.ProfileErr != "" {
		out = append(out, "No CPU profile: "+f.cpu.ProfileErr)
	}
	return out
}

func percentText(p *float64) string {
	if p == nil {
		return "unknown"
	}
	return strconv.FormatFloat(*p, 'f', 1, 64) + " %"
}

func bytesText(n int64) string {
	if n <= 0 {
		return "unknown"
	}
	const unit = 1024
	if n < unit {
		return strconv.FormatInt(n, 10) + " B"
	}
	div, exp := int64(unit), 0
	for m := n / unit; m >= unit; m /= unit {
		div *= unit
		exp++
	}
	return strconv.FormatFloat(float64(n)/float64(div), 'f', 1, 64) + " " + "KMGTPE"[exp:exp+1] + "iB"
}

func either(on bool, yes, no string) string {
	if on {
		return yes
	}
	return no
}

func prefixed(prefix, s string) string {
	if s == "" {
		return ""
	}
	return prefix + s
}

// joinSet joins the parts that are not empty with commas.
func joinSet(parts ...string) string {
	var out []string
	for _, p := range parts {
		if p != "" {
			out = append(out, p)
		}
	}
	return strings.Join(out, ", ")
}

func firstLine(s string) string {
	line, _, _ := strings.Cut(strings.TrimSpace(s), "\n")
	return line
}

// diagnosticsSummary answers with summary.md alone, over a shorter CPU
// window, for the copy button beside the download. It sits behind the same
// sign-in as the report, and the group reaches neither.
func (s *Server) diagnosticsSummary(w http.ResponseWriter, r *http.Request) {
	f := s.gatherFacts(r.Context(), diagSummaryWindow)
	writeJSON(w, http.StatusOK, map[string]string{"summary": f.summaryText()})
}
