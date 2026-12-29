package verify

import "golang.org/x/sys/windows"

// inCloud reports whether a local file is a cloud placeholder, as OneDrive's
// "online-only" files are. Reading one downloads it.
func inCloud(path string) bool {
	name, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return false
	}
	attributes, err := windows.GetFileAttributes(name)
	return err == nil && attributes&windows.FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS != 0
}
