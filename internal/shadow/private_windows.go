package shadow

import (
	"errors"
	"fmt"
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/windows"
)

// privateSDDL gives a directory and everything in it to the system and the
// administrators. An administrator's files belong to their own account unless
// Windows is set up otherwise, and the owner rights entry keeps that account,
// without its administrator rights, from changing who may write to them.
const privateSDDL = "O:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)(A;OICI;FR;;;OW)"

// PrivateDir creates dir so only the system and the administrators may change
// it, or closes it to everyone else if it exists. The helper keeps its ledger
// and log there: a file the user may write would steer which copies the
// helper removes, and a junction the user plants would steer where it writes.
func PrivateDir(dir string) error {
	sd, err := windows.SecurityDescriptorFromString(privateSDDL)
	if err != nil {
		return err
	}
	path, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return err
	}
	sa := &windows.SecurityAttributes{SecurityDescriptor: sd}
	sa.Length = uint32(unsafe.Sizeof(*sa))
	err = windows.CreateDirectory(path, sa)
	if err == nil {
		return nil
	}
	if !errors.Is(err, windows.ERROR_ALREADY_EXISTS) {
		return fmt.Errorf("create %s: %w", dir, err)
	}
	return closeOff(dir, sd)
}

// PrivateDirIn makes name a PrivateDir in the first of parents that allows it
// and returns it. A user who may add folders to one could have planted it there.
func PrivateDirIn(name string, parents ...string) (string, error) {
	var errs []error
	for _, parent := range parents {
		dir := filepath.Join(parent, name)
		err := PrivateDir(dir)
		if err == nil {
			return dir, nil
		}
		errs = append(errs, err)
	}
	return "", errors.Join(errs...)
}

// closeOff takes over a directory that exists, unless a user could have put it
// there: a junction, or one an account without administrator rights owns.
func closeOff(dir string, sd *windows.SECURITY_DESCRIPTOR) error {
	h, err := openAdminsOwn(dir, windows.WRITE_DAC)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	dacl, _, err := sd.DACL()
	if err != nil {
		return err
	}
	if err := windows.SetSecurityInfo(h, windows.SE_FILE_OBJECT,
		windows.DACL_SECURITY_INFORMATION|windows.PROTECTED_DACL_SECURITY_INFORMATION, nil, nil, dacl, nil); err != nil {
		return fmt.Errorf("close %s to everyone but the administrators: %w", dir, err)
	}
	return nil
}

// AdminsOwn returns an error unless dir is a plain directory that belongs to
// the system or the administrators. Whoever owns another could put a junction
// in its place while a process with more rights writes there.
func AdminsOwn(dir string) error {
	h, err := openAdminsOwn(dir, 0)
	if err != nil {
		return err
	}
	return windows.CloseHandle(h)
}

func openAdminsOwn(dir string, access uint32) (_ windows.Handle, err error) {
	h, info, err := openPlain(dir, access)
	if err != nil {
		return 0, err
	}
	defer func() {
		if err != nil {
			windows.CloseHandle(h)
		}
	}()
	if info.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY == 0 {
		return 0, fmt.Errorf("%s is not a directory", dir)
	}
	got, err := windows.GetSecurityInfo(h, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION)
	if err != nil {
		return 0, fmt.Errorf("read the owner of %s: %w", dir, err)
	}
	owner, _, err := got.Owner()
	if err != nil {
		return 0, fmt.Errorf("read the owner of %s: %w", dir, err)
	}
	if !owner.IsWellKnown(windows.WinLocalSystemSid) && !owner.IsWellKnown(windows.WinBuiltinAdministratorsSid) {
		return 0, fmt.Errorf("%s belongs to %s, an owner without administrator rights", dir, owner)
	}
	return h, nil
}

// openPlain opens the file or directory at path to look at its rights, and
// refuses a link, which whoever owns it can point elsewhere.
func openPlain(path string, access uint32) (windows.Handle, windows.ByHandleFileInformation, error) {
	var info windows.ByHandleFileInformation
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return 0, info, err
	}
	h, err := windows.CreateFile(name, access|windows.READ_CONTROL|windows.FILE_READ_ATTRIBUTES,
		windows.FILE_SHARE_READ|windows.FILE_SHARE_WRITE|windows.FILE_SHARE_DELETE, nil, windows.OPEN_EXISTING,
		windows.FILE_FLAG_BACKUP_SEMANTICS|windows.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return 0, info, fmt.Errorf("open %s: %w", path, err)
	}
	if err = windows.GetFileInformationByHandle(h, &info); err != nil {
		err = fmt.Errorf("look at %s: %w", path, err)
	} else if info.FileAttributes&windows.FILE_ATTRIBUTE_REPARSE_POINT != 0 {
		err = fmt.Errorf("%s is a link to another place", path)
	}
	if err != nil {
		windows.CloseHandle(h)
		return 0, info, err
	}
	return h, info, nil
}
