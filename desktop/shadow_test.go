package main

import (
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/shadow"
)

const someone = "S-1-5-21-1004336348-1177238915-682003330-1001"

// fakeShadowTask plays the scheduled task that "always allow" sets up, and
// records the pipes it was started on.
type fakeShadowTask struct {
	there   bool
	refuse  error
	started []string
}

func (f *fakeShadowTask) exists() (bool, error) { return f.there, nil }

func (f *fakeShadowTask) start(pipe string) error {
	if f.refuse != nil {
		return f.refuse
	}
	f.started = append(f.started, pipe)
	return nil
}

// uac plays the Windows prompt for administrator rights.
type uac struct {
	asked   []string
	decline bool
}

func (u *uac) wait(args string) error {
	u.asked = append(u.asked, args)
	if u.decline {
		return shadow.ErrDeclined
	}
	return nil
}

func (u *uac) start(args string) (func() bool, error) {
	if err := u.wait(args); err != nil {
		return nil, err
	}
	return func() bool { return false }, nil
}

// dialled records which pipe the app connected to.
type dialled struct{ pipes []string }

func (d *dialled) dial(_ context.Context, pipe string, _ func() bool) (io.ReadWriteCloser, error) {
	d.pipes = append(d.pipes, pipe)
	app, _ := net.Pipe()
	return app, nil
}

func starter(task *fakeShadowTask, u *uac, d *dialled) helperStarter {
	n := 0
	return helperStarter{
		sid:     someone,
		task:    task,
		elevate: u.start,
		dial:    d.dial,
		nonce: func() string {
			n++
			return fmt.Sprintf("%016x", n)
		},
		log: func(string, ...any) {},
	}
}

func TestWithoutAlwaysAllowTheHelperStartsAtThePrompt(t *testing.T) {
	task, u, d := &fakeShadowTask{}, &uac{}, &dialled{}
	if _, err := starter(task, u, d).start(context.Background()); err != nil {
		t.Fatal(err)
	}
	pipe := shadow.PipePrefix + someone + "-0000000000000001"
	if want := "--shadow-helper --pipe " + pipe + " --client " + someone; len(u.asked) != 1 || u.asked[0] != want {
		t.Errorf("asked Windows for %q, want %q once", u.asked, want)
	}
	if len(d.pipes) != 1 || d.pipes[0] != pipe {
		t.Errorf("connected to %v, want %s", d.pipes, pipe)
	}
}

func TestWithAlwaysAllowTheHelperStartsWithoutAPrompt(t *testing.T) {
	task, u, d := &fakeShadowTask{there: true}, &uac{}, &dialled{}
	if _, err := starter(task, u, d).start(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(u.asked) != 0 {
		t.Errorf("asked Windows for %q although the task is set up", u.asked)
	}
	pipe := shadow.PipePrefix + someone + "-0000000000000001"
	if len(task.started) != 1 || task.started[0] != pipe || len(d.pipes) != 1 || d.pipes[0] != pipe {
		t.Errorf("started the task on %v and connected to %v, want %s for both", task.started, d.pipes, pipe)
	}
}

// Another account could open a pipe whose name it has seen before the helper
// does, so every start of the task names a new one.
func TestEveryStartOfTheTaskNamesANewPipe(t *testing.T) {
	task := &fakeShadowTask{there: true}
	h := starter(task, &uac{}, &dialled{})
	for range 2 {
		if _, err := h.start(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if len(task.started) != 2 || task.started[0] == task.started[1] {
		t.Errorf("started the task on %v, want two different pipes", task.started)
	}
}

func TestATaskThatWillNotStartFallsBackToThePrompt(t *testing.T) {
	task, u, d := &fakeShadowTask{there: true, refuse: errTaskRefused}, &uac{}, &dialled{}
	if _, err := starter(task, u, d).start(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(u.asked) != 1 {
		t.Errorf("asked Windows %d times, want once after the task refused", len(u.asked))
	}
}

func TestADeclinedPromptStartsNoHelper(t *testing.T) {
	task, u, d := &fakeShadowTask{}, &uac{decline: true}, &dialled{}
	_, err := starter(task, u, d).start(context.Background())
	if !errors.Is(err, shadow.ErrDeclined) {
		t.Errorf("got %v, want ErrDeclined", err)
	}
	if len(d.pipes) != 0 {
		t.Errorf("connected to %v after the prompt was declined", d.pipes)
	}
}

func anywhere() error { return nil }

func TestAlwaysAllowIsRefusedWhereTheProgramCanBeSwapped(t *testing.T) {
	u, swappable := &uac{}, errors.New("everyone can change the folder")
	a := alwaysAllow{sid: someone, task: &fakeShadowTask{}, elevate: u.wait, safe: func() error { return swappable }}
	if err := a.Set(true); !errors.Is(err, swappable) {
		t.Errorf("got %v, want the refusal", err)
	}
	if len(u.asked) != 0 {
		t.Errorf("asked Windows for %q all the same", u.asked)
	}
	a.task = &fakeShadowTask{there: true}
	if err := a.Set(false); err != nil || len(u.asked) != 1 {
		t.Errorf("switching it off there gave %v and asked Windows %d times, want once", err, len(u.asked))
	}
}

func TestSwitchingAlwaysAllowOnAsksWindowsOnce(t *testing.T) {
	u := &uac{}
	a := alwaysAllow{sid: someone, task: &fakeShadowTask{}, elevate: u.wait, safe: anywhere}
	if err := a.Set(true); err != nil {
		t.Fatal(err)
	}
	if want := "--shadow-always on --client " + someone; len(u.asked) != 1 || u.asked[0] != want {
		t.Errorf("asked Windows for %q, want %q once", u.asked, want)
	}
}

func TestSwitchingAlwaysAllowOffTakesTheTaskAway(t *testing.T) {
	u := &uac{}
	a := alwaysAllow{sid: someone, task: &fakeShadowTask{there: true}, elevate: u.wait}
	if err := a.Set(false); err != nil {
		t.Fatal(err)
	}
	if want := "--shadow-always off --client " + someone; len(u.asked) != 1 || u.asked[0] != want {
		t.Errorf("asked Windows for %q, want %q once", u.asked, want)
	}
}

func TestSavingAlwaysAllowUnchangedAsksNothing(t *testing.T) {
	for _, on := range []bool{true, false} {
		u := &uac{}
		a := alwaysAllow{sid: someone, task: &fakeShadowTask{there: on}, elevate: u.wait}
		if err := a.Set(on); err != nil {
			t.Fatal(err)
		}
		if len(u.asked) != 0 {
			t.Errorf("saving %v unchanged asked Windows for %q", on, u.asked)
		}
	}
}

func TestADeclinedAlwaysAllowSaysSo(t *testing.T) {
	a := alwaysAllow{sid: someone, task: &fakeShadowTask{}, elevate: (&uac{decline: true}).wait, safe: anywhere}
	if err := a.Set(true); !errors.Is(err, shadow.ErrDeclined) {
		t.Errorf("got %v, want ErrDeclined", err)
	}
}

func TestTheTaskRunsTheHelperAsTheSystemForOneUserOnRequest(t *testing.T) {
	exe := `C:\Program Files\ArrowLoop & Co\ArrowLoop.exe`
	var task struct {
		UserID   string `xml:"Principals>Principal>UserId"`
		Command  string `xml:"Actions>Exec>Command"`
		Args     string `xml:"Actions>Exec>Arguments"`
		Policy   string `xml:"Settings>MultipleInstancesPolicy"`
		Triggers *struct {
			Inner string `xml:",innerxml"`
		} `xml:"Triggers"`
	}
	if err := xml.Unmarshal([]byte(shadowTaskXML(exe, someone)), &task); err != nil {
		t.Fatal(err)
	}
	if task.UserID != "S-1-5-18" {
		t.Errorf("the task runs as %q, want the system account", task.UserID)
	}
	if task.Command != exe {
		t.Errorf("the task runs %q, want %q", task.Command, exe)
	}
	if want := "--shadow-helper --pipe $(Arg0) --client " + someone; task.Args != want {
		t.Errorf("the task passes %q, want %q", task.Args, want)
	}
	if task.Policy != "IgnoreNew" {
		t.Errorf("a second start while the helper runs does %q, want IgnoreNew", task.Policy)
	}
	if task.Triggers != nil && strings.TrimSpace(task.Triggers.Inner) != "" {
		t.Errorf("the task starts on its own: %s", task.Triggers.Inner)
	}
}

func TestTheHelpersCommandLineNamesAPipeAndAUser(t *testing.T) {
	pipe := shadow.PipePrefix + someone + "-0000000000000001"
	args := strings.Fields(helperArgs(pipe, someone))
	if got, client, err := readHelperArgs(args); err != nil || got != pipe || client != someone {
		t.Errorf("read %q, %q, %v from %q", got, client, err, args)
	}
}

// The user the task is set up for starts it with words of their own in the
// pipe's place, and it runs as the system.
func TestTheHelpersCommandLineTakesNoFurtherFlags(t *testing.T) {
	for _, pipe := range []string{
		"x --shadow-helper=false --config evil.json",
		"--shadow-helper=false",
		"x --client " + someone,
		"",
	} {
		args := strings.Fields(helperArgs(pipe, someone))
		if got, _, err := readHelperArgs(args); err == nil {
			t.Errorf("%q was read as a helper on the pipe %q", args, got)
		}
	}
}
