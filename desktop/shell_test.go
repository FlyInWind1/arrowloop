package main

import (
	"slices"
	"testing"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
)

func TestSyncNowStartsEveryJobThatCanRun(t *testing.T) {
	jobs := []job.Job{
		{Name: "photos", Left: "/a", Right: "/b"},
		{Name: "off", Left: "/a", Right: "/b", Disabled: true},
		{Name: "draft", Left: "/a"},
		{Name: "busy", Left: "/a", Right: "/b"},
		{Name: "music", Left: "/c", Right: "/d"},
	}
	var got []string
	for _, j := range startable(jobs, map[string]bool{"busy": true}) {
		got = append(got, j.Name)
	}
	if want := []string{"photos", "music"}; !slices.Equal(got, want) {
		t.Errorf("Force sync starts %v, expected %v", got, want)
	}
}

func TestTheTooltipSaysWhatIsGoingOn(t *testing.T) {
	l := newTrayLive(&TraySet{})
	german := deskset.Words{Paused: "Sync ist pausiert", Running: "laufende Jobs: {count}", Done: "fertig"}
	l.words = german

	if got := l.tooltip(); got != "ArrowLoop" {
		t.Errorf("a fresh start says %q", got)
	}

	l.follow(daemon.Event{Job: "photos", Phase: "started"})
	l.follow(daemon.Event{Job: "photos", Phase: "progress", Done: 3, Total: 10})
	if got := l.tooltip(); got != "ArrowLoop - photos: 3/10" {
		t.Errorf("one running job says %q", got)
	}

	l.follow(daemon.Event{Job: "music", Phase: "started"})
	if got := l.tooltip(); got != "ArrowLoop - laufende Jobs: 2" {
		t.Errorf("two running jobs say %q", got)
	}

	l.follow(daemon.Event{Job: "music", Phase: "finished", Error: "disk full"})
	l.follow(daemon.Event{Job: "photos", Phase: "finished", Run: &history.Run{}})
	if got := l.tooltip(); got != "ArrowLoop - photos: fertig" {
		t.Errorf("after both finished it says %q", got)
	}

	l.paused = true
	if got := l.tooltip(); got != "ArrowLoop - Sync ist pausiert" {
		t.Errorf("a paused app says %q", got)
	}
}

// Another job still running when one fails must not let a later success
// paint over the red.
func TestAFailureOutlastsASuccessWhileOthersRun(t *testing.T) {
	l := newTrayLive(&TraySet{})
	l.follow(daemon.Event{Job: "a", Phase: "started"})
	l.follow(daemon.Event{Job: "b", Phase: "started"})
	l.follow(daemon.Event{Job: "c", Phase: "started"})
	l.follow(daemon.Event{Job: "a", Phase: "finished", Error: "gone"})
	l.follow(daemon.Event{Job: "b", Phase: "finished", Run: &history.Run{}})
	if l.state != TrayFailed {
		t.Errorf("a success while another job ran hid the failure: state %d", l.state)
	}
	l.follow(daemon.Event{Job: "c", Phase: "finished", Run: &history.Run{}})
	if l.state != TraySettled {
		t.Errorf("the last job to finish, cleanly, left state %d", l.state)
	}
}

func TestTheAutostartFlagKeepsASecondStartInTheTray(t *testing.T) {
	for _, args := range [][]string{
		{`C:\Program Files\ArrowLoop\ArrowLoop.exe`, "--tray"},
		{"/usr/bin/arrowloop", "-tray"},
	} {
		if !askedForTray(args) {
			t.Errorf("%v brought the window forward", args)
		}
	}
	if askedForTray([]string{`C:\Program Files\ArrowLoop\ArrowLoop.exe`}) {
		t.Error("a second start by hand stayed in the tray")
	}
}

func TestClosingTheMainWindow(t *testing.T) {
	tray := deskset.Settings{Tray: true, CloseToTray: true}
	for _, c := range []struct {
		name  string
		shown bool
		set   deskset.Settings
		want  closeOutcome
	}{
		{"goes to the tray when asked to", true, tray, closeToTray},
		{"quits without close to tray", true, deskset.Settings{Tray: true}, quitProgram},
		{"quits without a tray", true, deskset.Settings{CloseToTray: true}, quitProgram},
		{"lets a window the shell put away close", false, deskset.Settings{Tray: true}, letClose},
		{"lets a window the shell put away close with close to tray on", false, tray, letClose},
	} {
		if got := onClose(c.shown, c.set); got != c.want {
			t.Errorf("a close that %s gave %d, expected %d", c.name, got, c.want)
		}
	}
}

func TestAStartInTheTrayReleasesTheWebviewWithNoWindowToClose(t *testing.T) {
	released := make(chan struct{})
	settleTimer(time.Millisecond, true, func() { close(released) })
	select {
	case <-released:
	case <-time.After(5 * time.Second):
		t.Fatal("a start in the tray kept what loading the webview left behind")
	}
}

func TestAStartWithTheWindowReleasesOnceItCloses(t *testing.T) {
	released := make(chan struct{}, 1)
	settle := settleTimer(time.Millisecond, false, func() { released <- struct{}{} })
	select {
	case <-released:
		t.Fatal("released while the window was open")
	case <-time.After(50 * time.Millisecond):
	}
	settle.Reset(time.Millisecond)
	select {
	case <-released:
	case <-time.After(5 * time.Second):
		t.Fatal("closing the window released nothing")
	}
}

func TestTheIconSpinsOnlyWhileAJobRuns(t *testing.T) {
	var spin spinner
	if spin.ticks(false) != nil {
		t.Fatal("an idle program is woken to turn the icon")
	}
	select {
	case <-spin.ticks(true):
	case <-time.After(5 * time.Second):
		t.Fatal("a running job does not turn the icon")
	}
	if spin.ticks(false) != nil {
		t.Error("the icon kept turning after the last job finished")
	}
}

func TestForceSyncDoesNothingWhileTheTargetsAreLocked(t *testing.T) {
	syncAll(t.Context(), nil)
}
