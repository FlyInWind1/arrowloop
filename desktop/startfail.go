package main

import (
	"errors"
	"log"
	"os"
	"path/filepath"
	"regexp"
	"runtime/debug"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

const (
	failureLog   = "errors.log"
	webView2Page = "https://developer.microsoft.com/microsoft-edge/webview2/"
)

// failures says why the window went away. A windowed program on Windows has no
// console, and Wails drops its own errors in a production build.
type failures struct {
	log  *log.Logger
	path string
	file *os.File
	show func(text string)
}

// openFailures keeps the errors in a log in dir, where a crash of the program
// leaves its trace as well.
func openFailures(dir string) *failures {
	f := &failures{path: filepath.Join(dir, failureLog), show: showError}
	file, err := openLogFile(f.path)
	if err == nil {
		f.file = file
		if err := debug.SetCrashOutput(file, debug.CrashOptions{}); err != nil {
			log.Printf("a crash will not reach %s: %v", f.path, err)
		}
	}
	f.log = log.New(alsoStderr(file, err), "", log.LstdFlags)
	return f
}

// wails takes the errors Wails reports. It ends the process itself after a
// fatal one, as soon as this returns.
func (f *failures) wails(err error) {
	if fatal, ok := errors.AsType[*application.FatalError](err); ok {
		f.end(fatal.Unwrap())
		return
	}
	f.log.Print(err)
}

// end logs and shows the error that ends the program.
func (f *failures) end(err error) {
	f.log.Print(err)
	text := "ArrowLoop ran into an error and had to close.\n\n" + err.Error()
	if strings.Contains(err.Error(), "WebView2") {
		text += "\n\nArrowLoop needs the Microsoft Edge WebView2 Runtime to draw its window. You can get it from Microsoft:\n" + webView2Page
	}
	if f.file != nil {
		text += "\n\nThe log is at " + f.path
	}
	f.show(text)
}

// webView2Failed is how Wails starts such a line, after the log's date and
// time. Further on the same words may be part of a file's name.
var webView2Failed = regexp.MustCompile(`^[0-9/]+ [0-9:]+ \[WebView2 Error\] `)

// Write takes the lines of the standard log. A window that gets no WebView2
// forgets the ErrorHandler before it ends the process, and gives the reason
// only there.
func (f *failures) Write(p []byte) (int, error) {
	if at := webView2Failed.FindIndex(p); at != nil {
		reason := string(p[at[1]:])
		f.end(errors.New("WebView2: " + strings.TrimSpace(reason)))
	}
	return len(p), nil
}
