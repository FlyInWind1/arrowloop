package uxtheme

import "golang.org/x/sys/windows"

func init() {
	// Never freed, so Wails' FreeLibrary cannot drop the last reference.
	windows.LoadLibraryEx("uxtheme.dll", 0, windows.LOAD_LIBRARY_SEARCH_SYSTEM32)
}
