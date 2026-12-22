//go:build linux && arm

package sealed

import "golang.org/x/sys/unix"

// androidForbids are calls Android 10 refuses a 32-bit app. Bionic's seccomp
// allowlist gained statx and the 64-bit time calls only in Android 11. The Go
// runtime's own futex_time64 and timer_settime64 stay allowed: it makes them
// only on kernels from 5.1, which no Android 10 phone runs.
var androidForbids = []uint32{
	unix.SYS_STATX, unix.SYS_CLOCK_GETTIME64, unix.SYS_CLOCK_SETTIME64,
	unix.SYS_CLOCK_ADJTIME64, unix.SYS_CLOCK_GETRES_TIME64,
	unix.SYS_CLOCK_NANOSLEEP_TIME64, unix.SYS_TIMER_GETTIME64,
	unix.SYS_TIMERFD_GETTIME64, unix.SYS_TIMERFD_SETTIME64,
	unix.SYS_UTIMENSAT_TIME64, unix.SYS_PSELECT6_TIME64, unix.SYS_PPOLL_TIME64,
	unix.SYS_RECVMMSG_TIME64, unix.SYS_SEMTIMEDOP_TIME64,
	unix.SYS_RT_SIGTIMEDWAIT_TIME64, unix.SYS_SCHED_RR_GET_INTERVAL_TIME64,
}
