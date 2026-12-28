package shadow

import (
	"errors"
	"fmt"
	"path/filepath"
	"unsafe"

	"golang.org/x/sys/windows"
)

const trustedInstaller = "S-1-5-80-956008885-3418522649-1831038044-1853292631-2271478464"

const (
	fileDeleteChild = 0x40

	// replaceRights let someone put another file or folder in the place of
	// one, and changeRights also let them change what it holds.
	replaceRights = windows.DELETE | fileDeleteChild | windows.WRITE_DAC | windows.WRITE_OWNER | windows.GENERIC_ALL
	changeRights  = replaceRights | windows.FILE_WRITE_DATA | windows.FILE_APPEND_DATA |
		windows.FILE_WRITE_ATTRIBUTES | windows.FILE_WRITE_EA | windows.GENERIC_WRITE
)

// accessAllowedCallback is ACCESS_ALLOWED_CALLBACK_ACE_TYPE, whose entries
// start like those of ACCESS_ALLOWED_ACE_TYPE.
const accessAllowedCallback = 9

// AdminsOnly returns an error unless the system and the administrators alone
// can change program or put something else in its place, by way of the folders
// above it too. Whoever else could would choose what a task of the system runs.
func AdminsOnly(program string) error {
	path := filepath.Clean(program)
	for depth := 0; ; depth++ {
		// New entries beside the program's folder do no harm, and every user
		// may add folders at the top of the system drive.
		rights := uint32(changeRights)
		if depth > 1 {
			rights = replaceRights
		}
		if err := adminsOnly(path, rights); err != nil {
			return err
		}
		up := filepath.Dir(path)
		if up == path {
			return nil
		}
		path = up
	}
}

func adminsOnly(path string, rights uint32) error {
	h, _, err := openPlain(path, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(h)
	sd, err := windows.GetSecurityInfo(h, windows.SE_FILE_OBJECT, windows.OWNER_SECURITY_INFORMATION|windows.DACL_SECURITY_INFORMATION)
	if err != nil {
		return fmt.Errorf("read who may change %s: %w", path, err)
	}
	if err := openToOthers(sd, rights); err != nil {
		return fmt.Errorf("%s %w", path, err)
	}
	return nil
}

// openToOthers says who besides the system and the administrators has one of
// rights on what sd protects. An owner can always give them to themselves.
func openToOthers(sd *windows.SECURITY_DESCRIPTOR, rights uint32) error {
	owner, _, err := sd.Owner()
	if err != nil {
		return fmt.Errorf("has no readable owner: %w", err)
	}
	if !administers(owner) {
		return fmt.Errorf("belongs to %s", account(owner))
	}
	dacl, _, err := sd.DACL()
	if err != nil || dacl == nil {
		return errors.New("can be changed by everyone")
	}
	for i := range uint32(dacl.AceCount) {
		var ace *windows.ACCESS_ALLOWED_ACE
		if err := windows.GetAce(dacl, i, &ace); err != nil {
			return fmt.Errorf("has an unreadable access list: %w", err)
		}
		allows := ace.Header.AceType == windows.ACCESS_ALLOWED_ACE_TYPE || ace.Header.AceType == accessAllowedCallback
		if !allows || ace.Header.AceFlags&windows.INHERIT_ONLY_ACE != 0 || uint32(ace.Mask)&rights == 0 {
			continue
		}
		if sid := (*windows.SID)(unsafe.Pointer(&ace.SidStart)); !administers(sid) {
			return fmt.Errorf("can be changed by %s", account(sid))
		}
	}
	return nil
}

func administers(sid *windows.SID) bool {
	return sid.IsWellKnown(windows.WinLocalSystemSid) || sid.IsWellKnown(windows.WinBuiltinAdministratorsSid) ||
		sid.String() == trustedInstaller
}

func account(sid *windows.SID) string {
	name, _, _, err := sid.LookupAccount("")
	if err != nil {
		return sid.String()
	}
	return name
}
