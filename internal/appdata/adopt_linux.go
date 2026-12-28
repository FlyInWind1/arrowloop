package appdata

import (
	"errors"
	"io/fs"
	"os"
	"syscall"

	"golang.org/x/sys/unix"
)

const noFollow = syscall.O_NOFOLLOW

const selinuxLabel = "security.selinux"

// handOver gives f the owner, group and SELinux label of its app folder, the
// way Android sets up what the app creates itself. Without it a file written
// as root stays root's, and the app gets "permission denied" on its own data.
func (h *handler) handOver(f *os.File, app *os.Root, dir bool) error {
	if !h.adopt {
		return nil
	}
	folder, err := app.Open(".")
	if err != nil {
		return err
	}
	defer folder.Close()
	info, err := folder.Stat()
	if err != nil {
		return err
	}
	st := info.Sys().(*syscall.Stat_t)
	if err := f.Chown(int(st.Uid), int(st.Gid)); err != nil {
		return err
	}
	// The group (ext_data_rw) is inherited through the setgid bit on the app
	// folder, so new folders need it as well.
	mode := os.FileMode(0o660)
	if dir {
		mode = 0o770 | os.ModeSetgid
	}
	if err := f.Chmod(mode); err != nil {
		return err
	}
	label := make([]byte, 256)
	n, err := unix.Fgetxattr(int(folder.Fd()), selinuxLabel, label)
	if err != nil {
		// No label to copy, which is the case off Android.
		return nil
	}
	err = unix.Fsetxattr(int(f.Fd()), selinuxLabel, label[:n], 0)
	if errors.Is(err, unix.EOPNOTSUPP) {
		// Under /storage/emulated, Android's FUSE layer labels new files
		// itself and refuses the attribute.
		return nil
	}
	return err
}

// Android gives every app a user of its own from firstApp up, and each person
// on the phone a range of users as wide as perPerson.
const (
	firstApp  = 10000
	perPerson = 100000
)

func appOf(info fs.FileInfo) (int, bool) {
	uid := int(info.Sys().(*syscall.Stat_t).Uid)
	return uid, uid%perPerson >= firstApp
}
