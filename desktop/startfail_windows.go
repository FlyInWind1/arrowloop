package main

import "golang.org/x/sys/windows"

func showError(text string) {
	body, err := windows.UTF16PtrFromString(text)
	if err != nil {
		return
	}
	_, _ = windows.MessageBox(0, body, windows.StringToUTF16Ptr("ArrowLoop"), windows.MB_ICONERROR|windows.MB_SETFOREGROUND)
}
