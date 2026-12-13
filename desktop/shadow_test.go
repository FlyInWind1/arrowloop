package main

import (
	"context"
	"encoding/xml"
	"errors"
	"io"
	"net"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/shadow"
)

const someone = "S-1-5-21-1004336348-1177238915-682003330-1001"

// fakeShadowTask plays the scheduled task that "always allow" sets up.
type fakeShadowTask struct {
	there   bool
	refuse  error
	started int
}

// taskPipeName is the pipe the fake task was set up with.
var taskPipeName = shadow.PipePrefix + someone + "-fedcba9876543210"

func (f *fakeShadowTask) exists() (bool, error) { return f.there, nil }

func (f *fakeShadowTask) start() (string, error) {
	if f.refuse != nil {
		return "", f.refuse
	}
	f.started++
	return taskPipeName, nil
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
	return helperStarter{
		sid:     someone,
		task:    task,
		elevate: u.start,
		dial:    d.dial,
		nonce:   func() string { return "0123456789abcdef" },
		log:     func(string, ...any) {},
	}
}

func TestWithoutAlwaysAllowTheHelperStartsAtThePrompt(t *testing.T) {
	task, u, d := &fakeShadowTask{}, &uac{}, &dialled{}
	if _, err := starter(task, u, d).start(context.Background()); err != nil {
		t.Fatal(err)
	}
	pipe := shadow.PipePrefix + someone + "-0123456789abcdef"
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
	if task.started != 1 || len(d.pipes) != 1 || d.pipes[0] != taskPipeName {
		t.Errorf("started the task %d times and connected to %v", task.started, d.pipes)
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

func TestSwitchingAlwaysAllowOnAsksWindowsOnce(t *testing.T) {
	u := &uac{}
	a := alwaysAllow{sid: someone, task: &fakeShadowTask{}, elevate: u.wait}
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
	a := alwaysAllow{sid: someone, task: &fakeShadowTask{}, elevate: (&uac{decline: true}).wait}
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
	if err := xml.Unmarshal([]byte(shadowTaskXML(exe, someone, taskPipeName)), &task); err != nil {
		t.Fatal(err)
	}
	if task.UserID != "S-1-5-18" {
		t.Errorf("the task runs as %q, want the system account", task.UserID)
	}
	if task.Command != exe {
		t.Errorf("the task runs %q, want %q", task.Command, exe)
	}
	if want := "--shadow-helper --pipe " + taskPipeName + " --client " + someone; task.Args != want {
		t.Errorf("the task passes %q, want %q", task.Args, want)
	}
	if task.Policy != "IgnoreNew" {
		t.Errorf("a second start while the helper runs does %q, want IgnoreNew", task.Policy)
	}
	if task.Triggers != nil && strings.TrimSpace(task.Triggers.Inner) != "" {
		t.Errorf("the task starts on its own: %s", task.Triggers.Inner)
	}
}

// The task's pipe has a random part, so another account cannot open it
// first, and the app learns it from the task, which only its user may read.
func TestThePipeIsReadFromTheTasksArguments(t *testing.T) {
	if pipe, ok := pipeIn(helperArgs(taskPipeName, someone)); !ok || pipe != taskPipeName {
		t.Errorf("read %q, %v from the task, want %s", pipe, ok, taskPipeName)
	}
	for _, args := range []string{"", "--shadow-helper --client " + someone, "--shadow-helper --pipe lsass --client " + someone, "--pipe"} {
		if pipe, ok := pipeIn(args); ok {
			t.Errorf("read %q from %q", pipe, args)
		}
	}
}
