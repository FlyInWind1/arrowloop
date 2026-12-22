//go:build linux && amd64

package sealed

import "golang.org/x/sys/unix"

// androidForbids are the old path syscalls Android's seccomp filter refuses an
// app on x86_64. Of those, bionic's SECCOMP_ALLOWLIST_APP.TXT lets x86_64 keep
// only open and getdents.
var androidForbids = []uint32{
	unix.SYS_STAT, unix.SYS_LSTAT, unix.SYS_ACCESS, unix.SYS_RENAME,
	unix.SYS_MKDIR, unix.SYS_RMDIR, unix.SYS_CREAT, unix.SYS_LINK,
	unix.SYS_UNLINK, unix.SYS_SYMLINK, unix.SYS_READLINK, unix.SYS_CHMOD,
	unix.SYS_CHOWN, unix.SYS_LCHOWN, unix.SYS_UTIME, unix.SYS_MKNOD,
	unix.SYS_UTIMES,
}
