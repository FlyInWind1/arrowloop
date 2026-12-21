package web

import (
	"errors"
	"net"
	"net/netip"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/rclone/rclone/lib/diskusage"

	"github.com/junkerderprovinz/arrowloop/internal/scrub"
)

// diagMountWait bounds the free-space probe of one mount: a network share
// whose server is gone can hold statfs for minutes, and a stuck host is often
// why the report is being written.
const diagMountWait = 2 * time.Second

// diagMountCap bounds the mount list on a host that mounts a share per user.
const diagMountCap = 200

// pseudoFS are the filesystems that hold no files anybody syncs.
var pseudoFS = []string{
	"autofs", "binfmt_misc", "bpf", "cgroup", "cgroup2", "configfs", "debugfs", "devpts",
	"devtmpfs", "fusectl", "hugetlbfs", "mqueue", "nsfs", "proc", "pstore", "securityfs",
	"sysfs", "tracefs",
}

type diagSystem struct {
	OS                string          `json:"os"`
	Arch              string          `json:"arch"`
	Distro            string          `json:"distro,omitempty"`
	Kernel            string          `json:"kernel,omitempty"`
	Deployment        string          `json:"deployment,omitempty"`
	System            string          `json:"system,omitempty"`
	Desktop           bool            `json:"desktop"`
	CPUModel          string          `json:"cpuModel,omitempty"`
	CPUs              int             `json:"cpus"`
	MemTotalBytes     int64           `json:"memTotalBytes,omitempty"`
	MemAvailableBytes int64           `json:"memAvailableBytes,omitempty"`
	SwapTotalBytes    int64           `json:"swapTotalBytes,omitempty"`
	SwapFreeBytes     int64           `json:"swapFreeBytes,omitempty"`
	HostCPUBusyNow    *float64        `json:"hostCpuBusyPercentNow,omitempty"`
	ContainerCPUNow   *float64        `json:"containerCpuPercentNow,omitempty"`
	Container         string          `json:"container"`
	Cgroup            diagCgroup      `json:"cgroup"`
	Interfaces        []diagInterface `json:"interfaces"`
	Mounts            []diagMount     `json:"mounts"`
}

// diagCgroup holds the container's limits as the kernel words them, "max"
// for none.
type diagCgroup struct {
	Version       int               `json:"version,omitempty"`
	CPULimit      float64           `json:"cpuLimit"`
	CPUMax        string            `json:"cpuMax,omitempty"`
	MemoryMax     string            `json:"memoryMax,omitempty"`
	MemoryHigh    string            `json:"memoryHigh,omitempty"`
	MemoryCurrent string            `json:"memoryCurrent,omitempty"`
	PidsMax       string            `json:"pidsMax,omitempty"`
	PidsCurrent   string            `json:"pidsCurrent,omitempty"`
	CPUStat       map[string]string `json:"cpuStat,omitempty"`
}

type diagInterface struct {
	Name      string   `json:"name"`
	Up        bool     `json:"up"`
	MTU       int      `json:"mtu"`
	Addresses []string `json:"addresses"`
}

type diagMount struct {
	Path       string `json:"path"`
	FSType     string `json:"fsType"`
	TotalBytes uint64 `json:"totalBytes,omitempty"`
	FreeBytes  uint64 `json:"freeBytes,omitempty"`
	// Error says why the room is missing, such as a share that did not
	// answer in time.
	Error string `json:"error,omitempty"`
}

func (s *Server) systemDiagnostics(cpu cpuReading) diagSystem {
	out := diagSystem{
		OS:              runtime.GOOS,
		Arch:            runtime.GOARCH,
		Distro:          osRelease(),
		Kernel:          readTrimmed(filepath.Join(procDir, "sys", "kernel", "osrelease")),
		Deployment:      s.Deployment,
		System:          s.hostSystem(),
		Desktop:         s.Window != nil,
		CPUs:            runtime.NumCPU(),
		HostCPUBusyNow:  cpu.HostBusyPercent,
		ContainerCPUNow: cpu.ContainerPercent,
		Container:       s.containerRuntime(),
		Cgroup:          cgroupDiagnostics(cpu.CPULimit),
		Interfaces:      interfaceDiagnostics(),
		Mounts:          s.mountDiagnostics(),
	}
	out.CPUModel, out.CPUs = cpuModel(out.CPUs)
	mem := meminfo()
	out.MemTotalBytes, out.MemAvailableBytes = mem["MemTotal"], mem["MemAvailable"]
	out.SwapTotalBytes, out.SwapFreeBytes = mem["SwapTotal"], mem["SwapFree"]
	return out
}

// osRelease is the pretty name of the system the binary runs on: the image's
// own inside a container.
func osRelease() string {
	for _, line := range strings.Split(readTrimmed("/etc/os-release"), "\n") {
		if v, ok := strings.CutPrefix(line, "PRETTY_NAME="); ok {
			return strings.Trim(v, `"`)
		}
	}
	return ""
}

// containerRuntime is docker, podman or kubernetes, or none outside a
// container.
func (s *Server) containerRuntime() string {
	exists := func(path string) bool { _, err := os.Stat(path); return err == nil }
	switch {
	case exists("/.dockerenv") || s.containerID() != "":
		return "docker"
	case exists("/run/.containerenv"):
		return "podman"
	case strings.Contains(readTrimmed(filepath.Join(procDir, "self", "cgroup")), "kubepods"):
		return "kubernetes"
	}
	return "none"
}

// cpuModel names the processor and counts the CPUs /proc/cpuinfo lists,
// falling back to fallback where it lists none.
func cpuModel(fallback int) (string, int) {
	model, n := "", 0
	for _, line := range strings.Split(readTrimmed(filepath.Join(procDir, "cpuinfo")), "\n") {
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		switch strings.TrimSpace(key) {
		case "processor":
			n++
		case "model name", "Hardware", "Model":
			if model == "" {
				model = strings.TrimSpace(value)
			}
		}
	}
	if n == 0 {
		n = fallback
	}
	return model, n
}

// meminfo reads /proc/meminfo in bytes.
func meminfo() map[string]int64 {
	out := map[string]int64{}
	for _, line := range strings.Split(readTrimmed(filepath.Join(procDir, "meminfo")), "\n") {
		key, value, ok := strings.Cut(line, ":")
		f := strings.Fields(value)
		if !ok || len(f) == 0 {
			continue
		}
		if n, err := strconv.ParseInt(f[0], 10, 64); err == nil {
			out[key] = n << 10
		}
	}
	return out
}

func cgroupDiagnostics(limit float64) diagCgroup {
	out := diagCgroup{CPULimit: limit}
	read := func(name string) string { return readTrimmed(filepath.Join(cgroupDir, name)) }
	if _, err := os.Stat(filepath.Join(cgroupDir, "cgroup.controllers")); err == nil {
		out.Version = 2
		out.CPUMax, out.MemoryMax, out.MemoryHigh = read("cpu.max"), read("memory.max"), read("memory.high")
		out.MemoryCurrent, out.PidsMax, out.PidsCurrent = read("memory.current"), read("pids.max"), read("pids.current")
		if stat := read("cpu.stat"); stat != "" {
			out.CPUStat = map[string]string{}
			for _, line := range strings.Split(stat, "\n") {
				if k, v, ok := strings.Cut(line, " "); ok {
					out.CPUStat[k] = v
				}
			}
		}
		return out
	}
	if quota := read("cpu/cpu.cfs_quota_us"); quota != "" {
		out.Version = 1
		out.CPUMax = quota + " " + read("cpu/cpu.cfs_period_us")
		out.MemoryMax, out.MemoryCurrent = read("memory/memory.limit_in_bytes"), read("memory/memory.usage_in_bytes")
		out.PidsMax, out.PidsCurrent = read("pids/pids.max"), read("pids/pids.current")
	}
	return out
}

func interfaceDiagnostics() []diagInterface {
	out := []diagInterface{}
	list, err := net.Interfaces()
	if err != nil {
		return out
	}
	for _, ifi := range list {
		row := diagInterface{Name: ifi.Name, Up: ifi.Flags&net.FlagUp != 0, MTU: ifi.MTU, Addresses: []string{}}
		if addrs, err := ifi.Addrs(); err == nil {
			for _, a := range addrs {
				row.Addresses = append(row.Addresses, shownAddress(a.String()))
			}
		}
		out = append(out, row)
	}
	return out
}

// shownAddress keeps an address of the local network as it is and hides a
// public one behind its family and prefix length: on a host with a public
// address it would say whose machine the report comes from.
func shownAddress(cidr string) string {
	p, err := netip.ParsePrefix(cidr)
	if err != nil {
		return "unreadable"
	}
	a := p.Addr()
	if a.IsPrivate() || a.IsLoopback() || a.IsLinkLocalUnicast() || a.IsUnspecified() {
		return cidr
	}
	family := "public IPv6"
	if a.Is4() || a.Is4In6() {
		family = "public IPv4"
	}
	return family + "/" + strconv.Itoa(p.Bits())
}

// mountDiagnostics lists the mounts that can hold files, with their room. A
// system without a mount table, such as Windows, lists none.
func (s *Server) mountDiagnostics() []diagMount {
	out := []diagMount{}
	tab, err := s.mountTable()
	if err != nil {
		return out
	}
	for _, m := range tab.Mounts {
		// Docker binds its own files below /etc, and /dev holds devices.
		if slices.Contains(pseudoFS, m.FSType) || strings.HasPrefix(m.Point, "/etc/") || m.Point == "/dev" || strings.HasPrefix(m.Point, "/dev/") {
			continue
		}
		out = append(out, diagMount{Path: m.Point, FSType: m.FSType})
	}
	slices.SortFunc(out, func(a, b diagMount) int { return strings.Compare(a.Path, b.Path) })
	out = slices.CompactFunc(out, func(a, b diagMount) bool { return a.Path == b.Path })
	out = out[:min(len(out), diagMountCap)]
	for i := range out {
		room, err := roomWithin(out[i].Path, diagMountWait)
		if err != nil {
			out[i].Error = scrub.Text(err.Error())
		} else {
			out[i].TotalBytes, out[i].FreeBytes = room.Total, room.Available
		}
		out[i].Path = scrub.Home(out[i].Path)
	}
	return out
}

// roomWithin measures the filesystem at path, giving up after wait. A probe
// still stuck then is left behind.
func roomWithin(path string, wait time.Duration) (diskusage.Info, error) {
	type answer struct {
		room diskusage.Info
		err  error
	}
	done := make(chan answer, 1)
	go func() {
		room, err := diskusage.New(path)
		done <- answer{room, err}
	}()
	select {
	case a := <-done:
		return a.room, a.err
	case <-time.After(wait):
		return diskusage.Info{}, errSilent
	}
}

// errSilent is a mount or a target that did not answer in time.
var errSilent = errors.New("it did not answer in time")
