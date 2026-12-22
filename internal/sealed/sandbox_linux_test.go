//go:build linux && (amd64 || arm)

package sealed

import (
	"bytes"
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"unsafe"

	"golang.org/x/sys/unix"
)

// The filter cannot be lifted again, so the database work runs in a copy of
// the test binary, which dies with SIGSYS on a forbidden call as the engine
// does on Android.
func TestSQLiteWorksUnderAndroidsSyscallFilter(t *testing.T) {
	dir := os.Getenv("SEALED_TEST_FILTERED")
	if dir == "" {
		cmd := exec.Command(os.Args[0], "-test.run=^"+t.Name()+"$", "-test.count=1")
		cmd.Env = append(os.Environ(), "SEALED_TEST_FILTERED="+t.TempDir())
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("SQLite under Android's filter: %v\n%s", err, out)
		}
		return
	}

	forbid(t, androidForbids)
	ctx := context.Background()
	path := filepath.Join(dir, "check.db")
	key := bytes.Repeat([]byte{1}, 32)
	Use(key, false)
	db, err := Database(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.ExecContext(ctx, `CREATE TABLE files (path TEXT PRIMARY KEY); INSERT INTO files VALUES ('a.txt')`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	Use(key, true)
	if db, err = Database(ctx, path); err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	var got string
	if err := db.QueryRowContext(ctx, `SELECT path FROM files`).Scan(&got); err != nil || got != "a.txt" {
		t.Fatalf("read back %q (%v)", got, err)
	}
	var now int64
	if err := db.QueryRowContext(ctx, `SELECT CAST(strftime('%s', 'now') AS INTEGER)`).Scan(&now); err != nil || now < 1e9 {
		t.Fatalf("SQLite's clock reads %d (%v)", now, err)
	}
}

// forbid makes every thread of the process die with SIGSYS on the given
// syscalls.
func forbid(t *testing.T, calls []uint32) {
	t.Helper()
	n := len(calls)
	prog := []unix.SockFilter{{Code: unix.BPF_LD | unix.BPF_W | unix.BPF_ABS, K: 0}}
	for i, nr := range calls {
		prog = append(prog, unix.SockFilter{Code: unix.BPF_JMP | unix.BPF_JEQ | unix.BPF_K, K: nr, Jt: uint8(n - i)})
	}
	prog = append(prog,
		unix.SockFilter{Code: unix.BPF_RET | unix.BPF_K, K: unix.SECCOMP_RET_ALLOW},
		unix.SockFilter{Code: unix.BPF_RET | unix.BPF_K, K: unix.SECCOMP_RET_TRAP},
	)

	// no_new_privs is per thread, and the kernel checks it on the one that
	// installs the filter.
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := unix.Prctl(unix.PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0); err != nil {
		t.Fatal(err)
	}
	fprog := unix.SockFprog{Len: uint16(len(prog)), Filter: &prog[0]}
	r, _, errno := unix.Syscall(unix.SYS_SECCOMP, unix.SECCOMP_SET_MODE_FILTER, unix.SECCOMP_FILTER_FLAG_TSYNC, uintptr(unsafe.Pointer(&fprog)))
	if errno != 0 || r != 0 {
		t.Fatalf("install the filter: errno %v, thread %d", errno, r)
	}
}
