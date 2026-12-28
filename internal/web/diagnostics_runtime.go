package web

import (
	"bytes"
	"cmp"
	"compress/gzip"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"runtime/metrics"
	"runtime/pprof"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/scrub"
)

// diagCPUWindow is how long the bug report profiles the process.
var diagCPUWindow = 5 * time.Second

// procDir and cgroupDir are where Linux tells a process about itself and its
// container.
var (
	procDir   = "/proc"
	cgroupDir = "/sys/fs/cgroup"
)

// processStarted stands in for the start of the process, which package
// initialisation follows within milliseconds.
var processStarted = time.Now()

// cpuProfileMu lets one profile run at a time, which is all the runtime allows.
var cpuProfileMu sync.Mutex

// diagTopCount is how many functions cpu-top.txt lists.
const diagTopCount = 30

// cpuReading is what the process, its container and the host did while the
// profile ran.
type cpuReading struct {
	Window time.Duration
	// Profile is the pprof file, empty when profiling was refused.
	Profile      []byte
	ProfileErr   string
	Top          []topFunc
	SampledNanos int64
	// ProcessPercent is this process's CPU over the window, 100 for one core,
	// ContainerPercent its container's and HostBusyPercent the whole
	// machine's share. Each is nil where the kernel keeps no counter for it.
	ProcessPercent   *float64
	ContainerPercent *float64
	HostBusyPercent  *float64
	// CPULimit is how many CPUs the container may use, 0 without a limit.
	CPULimit float64
}

// measureCPU profiles the process for window and reads the kernel's CPU
// counters before and after.
func measureCPU(window time.Duration) cpuReading {
	r := cpuReading{Window: window}
	cpuProfileMu.Lock()
	defer cpuProfileMu.Unlock()

	var buf bytes.Buffer
	profiling := pprof.StartCPUProfile(&buf)
	if profiling != nil {
		r.ProfileErr = profiling.Error()
	}
	before, beforeSelf, began := readHostLoad(), readProcSelf(), time.Now()
	time.Sleep(window)
	after, afterSelf := readHostLoad(), readProcSelf()
	elapsed := time.Since(began)
	if profiling == nil {
		pprof.StopCPUProfile()
		r.Profile = buf.Bytes()
		r.Top, r.SampledNanos, r.ProfileErr = topOfProfile(r.Profile)
	}

	r.CPULimit = after.cpuLimit
	if afterSelf.cpuTicks > 0 && elapsed > 0 {
		r.ProcessPercent = percent(float64(afterSelf.cpuTicks-beforeSelf.cpuTicks)/clockTicks, elapsed.Seconds())
	}
	if after.cgroupUsec > 0 && elapsed > 0 {
		r.ContainerPercent = percent(float64(after.cgroupUsec-before.cgroupUsec)/1e6, elapsed.Seconds())
	}
	if after.cpuTotal > before.cpuTotal {
		busy := round1(float64(after.cpuBusy-before.cpuBusy) / float64(after.cpuTotal-before.cpuTotal) * 100)
		r.HostBusyPercent = &busy
	}
	return r
}

func percent(seconds, over float64) *float64 {
	p := round1(seconds / over * 100)
	return &p
}

func round1(f float64) float64 {
	return float64(int64(f*10+0.5)) / 10
}

// hostLoad is what the kernel counts for the whole machine and for the
// container. Off Linux it stays empty.
type hostLoad struct {
	cpuBusy, cpuTotal int64
	cgroupUsec        int64
	cpuLimit          float64
}

func readHostLoad() hostLoad {
	var h hostLoad
	stat := readTrimmed(filepath.Join(procDir, "stat"))
	if line, _, _ := strings.Cut(stat, "\n"); strings.HasPrefix(line, "cpu ") {
		for i, field := range strings.Fields(line)[1:] {
			n, _ := strconv.ParseInt(field, 10, 64)
			h.cpuTotal += n
			// The fourth and fifth columns are idle and iowait.
			if i != 3 && i != 4 {
				h.cpuBusy += n
			}
		}
	}
	read := func(name string) string { return readTrimmed(filepath.Join(cgroupDir, name)) }
	for _, line := range strings.Split(read("cpu.stat"), "\n") {
		if v, ok := strings.CutPrefix(line, "usage_usec "); ok {
			h.cgroupUsec, _ = strconv.ParseInt(v, 10, 64)
		}
	}
	if h.cgroupUsec == 0 {
		if ns, err := strconv.ParseInt(read("cpuacct/cpuacct.usage"), 10, 64); err == nil {
			h.cgroupUsec = ns / 1000
		}
	}
	quota, period, _ := strings.Cut(read("cpu.max"), " ")
	if quota == "" {
		quota, period = read("cpu/cpu.cfs_quota_us"), read("cpu/cpu.cfs_period_us")
	}
	q, qErr := strconv.ParseFloat(quota, 64)
	p, pErr := strconv.ParseFloat(period, 64)
	if qErr == nil && pErr == nil && q > 0 && p > 0 {
		h.cpuLimit = q / p
	}
	return h
}

// profileSample is one sample of a CPU profile: the functions on its stack,
// innermost first, and the CPU time it stands for.
type profileSample struct {
	stack []string
	nanos int64
}

// topFunc is one line of the top list: CPU time spent in the function itself
// and in it or anything it called.
type topFunc struct {
	name      string
	flat, cum int64
}

// topOfProfile reads a CPU profile into its top list.
func topOfProfile(raw []byte) ([]topFunc, int64, string) {
	samples, err := readProfile(raw)
	if err != nil {
		return nil, 0, err.Error()
	}
	var total int64
	for _, s := range samples {
		total += s.nanos
	}
	return topFunctions(samples, diagTopCount), total, ""
}

// topFunctions ranks the functions of samples by the time spent in them
// alone, the cumulative time breaking ties, and keeps the first n. A function
// that appears twice on one stack counts once towards its cumulative time.
func topFunctions(samples []profileSample, n int) []topFunc {
	byName := map[string]*topFunc{}
	get := func(name string) *topFunc {
		f := byName[name]
		if f == nil {
			f = &topFunc{name: name}
			byName[name] = f
		}
		return f
	}
	for _, s := range samples {
		if len(s.stack) == 0 || s.nanos == 0 {
			continue
		}
		get(s.stack[0]).flat += s.nanos
		seen := map[string]bool{}
		for _, name := range s.stack {
			if !seen[name] {
				seen[name] = true
				get(name).cum += s.nanos
			}
		}
	}
	out := make([]topFunc, 0, len(byName))
	for _, f := range byName {
		out = append(out, *f)
	}
	slices.SortFunc(out, func(a, b topFunc) int {
		return cmp.Or(cmp.Compare(b.flat, a.flat), cmp.Compare(b.cum, a.cum), strings.Compare(a.name, b.name))
	})
	return out[:min(n, len(out))]
}

var errBadProfile = errors.New("the CPU profile does not read as one")

// readProfile reads the samples of a CPU profile as runtime/pprof writes it:
// a gzipped protocol buffer in the layout of pprof's profile.proto. Only the
// fields a top list needs are read.
func readProfile(raw []byte) ([]profileSample, error) {
	b, err := unpackProfile(raw)
	if err != nil {
		return nil, err
	}
	type sample struct{ locations, values []uint64 }
	var (
		strs      []string
		types     []uint64
		samples   []sample
		locations = map[uint64][]uint64{}
		functions = map[uint64]uint64{}
	)
	err = pbFields(b, func(f pbField) error {
		switch f.num {
		case 1: // sample_type
			return pbFields(f.bytes, func(g pbField) error {
				if g.num == 1 {
					types = append(types, g.value)
				}
				return nil
			})
		case 2: // sample
			var s sample
			err := pbFields(f.bytes, func(g pbField) error {
				var err error
				switch g.num {
				case 1:
					s.locations, err = g.values(s.locations)
				case 2:
					s.values, err = g.values(s.values)
				}
				return err
			})
			samples = append(samples, s)
			return err
		case 4: // location
			var id uint64
			var funcs []uint64
			err := pbFields(f.bytes, func(g pbField) error {
				switch g.num {
				case 1:
					id = g.value
				case 4:
					return pbFields(g.bytes, func(line pbField) error {
						if line.num == 1 {
							funcs = append(funcs, line.value)
						}
						return nil
					})
				}
				return nil
			})
			locations[id] = funcs
			return err
		case 5: // function
			var id, name uint64
			err := pbFields(f.bytes, func(g pbField) error {
				switch g.num {
				case 1:
					id = g.value
				case 2:
					name = g.value
				}
				return nil
			})
			functions[id] = name
			return err
		case 6: // string_table
			strs = append(strs, string(f.bytes))
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	str := func(i uint64) string {
		if i < uint64(len(strs)) {
			return strs[i]
		}
		return ""
	}
	cpu := len(types) - 1
	for i, t := range types {
		if str(t) == "cpu" {
			cpu = i
		}
	}
	out := make([]profileSample, 0, len(samples))
	for _, s := range samples {
		if cpu < 0 || cpu >= len(s.values) {
			continue
		}
		var stack []string
		// A location lists its inlined functions innermost first, as the
		// sample lists its locations.
		for _, loc := range s.locations {
			for _, fn := range locations[loc] {
				stack = append(stack, str(functions[fn]))
			}
		}
		out = append(out, profileSample{stack: stack, nanos: int64(s.values[cpu])})
	}
	return out, nil
}

// pbField is one field of a protocol buffer message: a number for the
// varint and fixed wire types, the bytes for a length-delimited one.
type pbField struct {
	num, wire int
	value     uint64
	bytes     []byte
}

// pbFields calls each for every field of the message in b.
func pbFields(b []byte, each func(pbField) error) error {
	for len(b) > 0 {
		key, n := binary.Uvarint(b)
		if n <= 0 {
			return errBadProfile
		}
		b = b[n:]
		f := pbField{num: int(key >> 3), wire: int(key & 7)}
		switch f.wire {
		case 0:
			if f.value, n = binary.Uvarint(b); n <= 0 {
				return errBadProfile
			}
			b = b[n:]
		case 1:
			if len(b) < 8 {
				return errBadProfile
			}
			f.value, b = binary.LittleEndian.Uint64(b), b[8:]
		case 2:
			size, n := binary.Uvarint(b)
			if n <= 0 || size > uint64(len(b)-n) {
				return errBadProfile
			}
			f.bytes, b = b[n:n+int(size)], b[n+int(size):]
		case 5:
			if len(b) < 4 {
				return errBadProfile
			}
			f.value, b = uint64(binary.LittleEndian.Uint32(b)), b[4:]
		default:
			return errBadProfile
		}
		if err := each(f); err != nil {
			return err
		}
	}
	return nil
}

// values appends a repeated integer field to into, which the runtime writes
// packed once it has more than two of them.
func (f pbField) values(into []uint64) ([]uint64, error) {
	if f.wire != 2 {
		return append(into, f.value), nil
	}
	for b := f.bytes; len(b) > 0; {
		v, n := binary.Uvarint(b)
		if n <= 0 {
			return nil, errBadProfile
		}
		into, b = append(into, v), b[n:]
	}
	return into, nil
}

// cpuTopText renders the top list the way go tool pprof -top does.
func cpuTopText(r cpuReading) string {
	var b strings.Builder
	fmt.Fprintf(&b, "CPU profile over %s, %s of CPU time sampled\n", r.Window, time.Duration(r.SampledNanos))
	if r.ProfileErr != "" {
		fmt.Fprintf(&b, "No profile: %s\n", r.ProfileErr)
		return b.String()
	}
	if len(r.Top) == 0 {
		b.WriteString("No samples: the process was idle.\n")
		return b.String()
	}
	fmt.Fprintf(&b, "%10s %6s %6s %10s %6s  %s\n", "flat", "flat%", "sum%", "cum", "cum%", "function")
	var sum int64
	share := func(v int64) float64 { return float64(v) / float64(max(r.SampledNanos, 1)) * 100 }
	for _, f := range r.Top {
		sum += f.flat
		fmt.Fprintf(&b, "%10s %5.1f%% %5.1f%% %10s %5.1f%%  %s\n",
			time.Duration(f.flat).Round(time.Millisecond), share(f.flat), share(sum),
			time.Duration(f.cum).Round(time.Millisecond), share(f.cum), f.name)
	}
	return b.String()
}

// pprofText renders one of the runtime's own profiles in its text form,
// which carries no function arguments.
func pprofText(name string) string {
	p := pprof.Lookup(name)
	if p == nil {
		return "no " + name + " profile\n"
	}
	var b bytes.Buffer
	if err := p.WriteTo(&b, 1); err != nil {
		return "the " + name + " profile could not be written: " + err.Error() + "\n"
	}
	return b.String()
}

// clockTicks is USER_HZ, the unit of the CPU times in /proc, which Linux
// fixes at 100 on every architecture Go runs on.
const clockTicks = 100

// procSelf is what the kernel counts for this process. Off Linux it stays
// empty.
type procSelf struct {
	cpuTicks, userTicks, systemTicks int64
	threads, rssBytes, openFiles     int64
}

func readProcSelf() procSelf {
	var p procSelf
	if b, err := os.ReadFile(filepath.Join(procDir, "self", "stat")); err == nil {
		// The command name in parentheses may hold spaces, so the fields are
		// counted from the closing one.
		if i := bytes.LastIndexByte(b, ')'); i >= 0 {
			f := strings.Fields(string(b[i+1:]))
			if len(f) > 12 {
				p.userTicks, _ = strconv.ParseInt(f[11], 10, 64)
				p.systemTicks, _ = strconv.ParseInt(f[12], 10, 64)
				p.cpuTicks = p.userTicks + p.systemTicks
			}
		}
	}
	for _, line := range strings.Split(readTrimmed(filepath.Join(procDir, "self", "status")), "\n") {
		key, value, ok := strings.Cut(line, ":")
		f := strings.Fields(value)
		if !ok || len(f) == 0 {
			continue
		}
		n, _ := strconv.ParseInt(f[0], 10, 64)
		switch key {
		case "Threads":
			p.threads = n
		case "VmRSS":
			p.rssBytes = n << 10
		}
	}
	if fds, err := os.ReadDir(filepath.Join(procDir, "self", "fd")); err == nil {
		p.openFiles = int64(len(fds))
	}
	return p
}

// diagProcess is process.json.
type diagProcess struct {
	PID              int                `json:"pid"`
	StartedAt        string             `json:"startedAt"`
	UptimeSeconds    int64              `json:"uptimeSeconds"`
	UserCPUSeconds   *float64           `json:"userCpuSeconds,omitempty"`
	SystemCPUSeconds *float64           `json:"systemCpuSeconds,omitempty"`
	CPUPercentNow    *float64           `json:"cpuPercentNow,omitempty"`
	Threads          int64              `json:"threads,omitempty"`
	OpenFiles        int64              `json:"openFiles,omitempty"`
	RSSBytes         int64              `json:"rssBytes,omitempty"`
	GoVersion        string             `json:"goVersion"`
	GOMAXPROCS       int                `json:"gomaxprocs"`
	NumCPU           int                `json:"numCpu"`
	Goroutines       int                `json:"goroutines"`
	Runtime          map[string]float64 `json:"runtime"`
	Build            *diagBuild         `json:"build,omitempty"`
	Env              []string           `json:"env"`
}

// diagBuild is what the binary says about how it was built. The linker flags
// stay out, since a build can pass anything through them.
type diagBuild struct {
	Main     string            `json:"main"`
	Settings map[string]string `json:"settings"`
	Deps     []string          `json:"deps"`
}

func processDiagnostics(cpu cpuReading) diagProcess {
	self := readProcSelf()
	out := diagProcess{
		PID:           os.Getpid(),
		StartedAt:     processStarted.Format(time.RFC3339),
		UptimeSeconds: int64(time.Since(processStarted).Seconds()),
		CPUPercentNow: cpu.ProcessPercent,
		Threads:       self.threads,
		OpenFiles:     self.openFiles,
		RSSBytes:      self.rssBytes,
		GoVersion:     runtime.Version(),
		GOMAXPROCS:    runtime.GOMAXPROCS(0),
		NumCPU:        runtime.NumCPU(),
		Goroutines:    runtime.NumGoroutine(),
		Runtime:       runtimeMetrics(),
		Env:           envNames(os.Environ()),
	}
	if self.cpuTicks > 0 {
		user, system := float64(self.userTicks)/clockTicks, float64(self.systemTicks)/clockTicks
		out.UserCPUSeconds, out.SystemCPUSeconds = &user, &system
	}
	if info, ok := debug.ReadBuildInfo(); ok {
		b := &diagBuild{Main: info.Main.Path + "@" + info.Main.Version, Settings: map[string]string{}, Deps: []string{}}
		for _, s := range info.Settings {
			if s.Key != "-ldflags" {
				b.Settings[s.Key] = s.Value
			}
		}
		for _, d := range info.Deps {
			b.Deps = append(b.Deps, d.Path+"@"+d.Version)
		}
		out.Build = b
	}
	return out
}

// runtimeMetrics reads every single-valued metric the Go runtime offers:
// memory classes, GC cycles and goals, scheduler and CPU estimates.
func runtimeMetrics() map[string]float64 {
	var samples []metrics.Sample
	for _, d := range metrics.All() {
		if d.Kind != metrics.KindFloat64Histogram {
			samples = append(samples, metrics.Sample{Name: d.Name})
		}
	}
	metrics.Read(samples)
	out := make(map[string]float64, len(samples))
	for _, s := range samples {
		switch s.Value.Kind() {
		case metrics.KindUint64:
			out[s.Name] = float64(s.Value.Uint64())
		case metrics.KindFloat64:
			out[s.Name] = s.Value.Float64()
		}
	}
	return out
}

// envNames lists the names of the variables in env, sorted. Their values stay
// out: the install's key and the credentials a template passes live there.
func envNames(env []string) []string {
	out := []string{}
	for _, kv := range env {
		// Windows keeps the folder of each drive under a name that starts
		// with "=", which is no variable anybody set.
		if name, _, _ := strings.Cut(kv, "="); name != "" {
			out = append(out, name)
		}
	}
	slices.Sort(out)
	return slices.Compact(out)
}

func readTrimmed(path string) string {
	b, err := os.ReadFile(path)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}

func unpackProfile(raw []byte) ([]byte, error) {
	zr, err := gzip.NewReader(bytes.NewReader(raw))
	if err != nil {
		return nil, err
	}
	return io.ReadAll(zr)
}

// profileWithoutHome is a CPU profile with every home folder in it written as
// "~". The runtime names the program by its full path there.
func profileWithoutHome(raw []byte) []byte {
	b, err := unpackProfile(raw)
	if err != nil {
		return nil
	}
	var out bytes.Buffer
	zw := gzip.NewWriter(&out)
	err = pbFields(b, func(f pbField) error {
		if f.num == 6 { // string_table
			f.bytes = []byte(scrub.Home(string(f.bytes)))
		}
		_, err := zw.Write(f.encoded())
		return err
	})
	if err != nil || zw.Close() != nil {
		return nil
	}
	return out.Bytes()
}

func (f pbField) encoded() []byte {
	b := binary.AppendUvarint(nil, uint64(f.num)<<3|uint64(f.wire))
	switch f.wire {
	case 0:
		return binary.AppendUvarint(b, f.value)
	case 1:
		return binary.LittleEndian.AppendUint64(b, f.value)
	case 2:
		return append(binary.AppendUvarint(b, uint64(len(f.bytes))), f.bytes...)
	}
	return binary.LittleEndian.AppendUint32(b, uint32(f.value))
}
