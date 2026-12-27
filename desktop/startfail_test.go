package main

import (
	"context"
	"errors"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime/debug"
	"strings"
	"testing"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// failingAt names the folder in which TestWailsGivesUpInAProcessOfItsOwn
// ends its process the way a failed start does.
const failingAt = "ARROWLOOP_TEST_FAILING_AT"

type brokenTransport struct{}

func (brokenTransport) Start(context.Context, *application.MessageProcessor) error {
	return errors.New("no way in")
}
func (brokenTransport) JSClient() []byte { return nil }
func (brokenTransport) Stop() error      { return nil }

// failuresIn keeps failures in dir and writes what somebody would see to
// shown.txt there.
func failuresIn(t *testing.T, dir string) *failures {
	t.Helper()
	f := openFailures(dir)
	t.Cleanup(func() {
		_ = debug.SetCrashOutput(nil, debug.CrashOptions{})
		_ = f.file.Close()
	})
	f.show = func(text string) {
		if err := os.WriteFile(filepath.Join(dir, "shown.txt"), []byte(text), 0o644); err != nil {
			t.Error(err)
		}
	}
	return f
}

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestWailsGivesUpInAProcessOfItsOwn(t *testing.T) {
	dir := os.Getenv(failingAt)
	if dir == "" {
		t.Skip("runs only as the process the other tests start")
	}
	f := failuresIn(t, dir)
	application.New(application.Options{ErrorHandler: f.wails, Transport: brokenTransport{}})
	t.Fatal("a transport that did not start left Wails running")
}

func TestAStartWailsGivesUpOnIsShownAndLogged(t *testing.T) {
	dir := t.TempDir()
	cmd := exec.Command(os.Args[0], "-test.run=^TestWailsGivesUpInAProcessOfItsOwn$")
	cmd.Env = append(os.Environ(), failingAt+"="+dir)
	if out, err := cmd.CombinedOutput(); err == nil {
		t.Fatalf("the start did not fail:\n%s", out)
	}
	for _, name := range []string{"shown.txt", failureLog} {
		if got := read(t, filepath.Join(dir, name)); !strings.Contains(got, "no way in") {
			t.Errorf("%s = %q, want the reason", name, got)
		}
	}
	if got := read(t, filepath.Join(dir, "shown.txt")); strings.Contains(got, "****") {
		t.Errorf("the message carries Wails' banner: %q", got)
	}
}

func TestAnErrorWailsGoesOnAfterIsOnlyLogged(t *testing.T) {
	dir := t.TempDir()
	failuresIn(t, dir).wails(errors.New("the menu has no icon"))
	if got := read(t, filepath.Join(dir, failureLog)); !strings.Contains(got, "the menu has no icon") {
		t.Errorf("%s = %q, want the error", failureLog, got)
	}
	if _, err := os.Stat(filepath.Join(dir, "shown.txt")); !os.IsNotExist(err) {
		t.Errorf("an error the program survives was shown: %v", err)
	}
}

func TestAMissingWebView2NamesWhereToGetIt(t *testing.T) {
	dir := t.TempDir()
	failuresIn(t, dir).end(errors.New(`unable to initialise WebView2 for window "ArrowLoop"`))
	if got := read(t, filepath.Join(dir, "shown.txt")); !strings.Contains(got, webView2Page) {
		t.Errorf("shown = %q, want %s in it", got, webView2Page)
	}
}

func TestAFailureNamesItsLog(t *testing.T) {
	dir := t.TempDir()
	failuresIn(t, dir).end(errors.New("the configuration cannot be read"))
	got := read(t, filepath.Join(dir, "shown.txt"))
	if !strings.Contains(got, "the configuration cannot be read") || !strings.Contains(got, filepath.Join(dir, failureLog)) {
		t.Errorf("shown = %q, want the reason and the log's path", got)
	}
}

func TestAWebView2ErrorInTheLogIsShown(t *testing.T) {
	dir := t.TempDir()
	log.New(failuresIn(t, dir), "", log.LstdFlags).Print("[WebView2 Error] error calling Webview2Loader: no webview2 found\n")
	got := read(t, filepath.Join(dir, "shown.txt"))
	if !strings.Contains(got, "no webview2 found") || !strings.Contains(got, webView2Page) {
		t.Errorf("shown = %q, want the reason and %s", got, webView2Page)
	}
}

func TestAnOrdinaryLogLineIsNotShown(t *testing.T) {
	dir := t.TempDir()
	log.New(failuresIn(t, dir), "", log.LstdFlags).Print("no job has a schedule, so nothing will run on its own")
	if _, err := os.Stat(filepath.Join(dir, "shown.txt")); !os.IsNotExist(err) {
		t.Errorf("an ordinary line was shown: %v", err)
	}
}

func TestAFileNameInTheLogIsNotTakenForAWebView2Error(t *testing.T) {
	dir := t.TempDir()
	log.New(failuresIn(t, dir), "", log.LstdFlags).Print("Photos: comparing [WebView2 Error] call me.txt\n[WebView2 Error] and me.txt")
	if _, err := os.Stat(filepath.Join(dir, "shown.txt")); !os.IsNotExist(err) {
		t.Errorf("a file name was shown as an error: %v", err)
	}
}
