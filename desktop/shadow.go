package main

import (
	"context"
	"encoding/xml"
	"errors"
	"io"
	"strings"

	"github.com/junkerderprovinz/arrowloop/internal/shadow"
)

// The desktop app runs without administrator rights, and a shadow copy needs
// them. When a run first meets a file another program holds open, the app
// starts itself again as the helper in shadow.RunHelper, which takes the
// copies and nothing else. Windows asks before it starts, unless "always
// allow" set up a scheduled task that starts the helper as the system.

// shadowTask is the scheduled task "always allow" sets up for one user.
// start has its helper listen on the given pipe.
type shadowTask interface {
	exists() (bool, error)
	start(pipe string) error
}

// shadowTaskName names the task of the user with this SID, so every user of
// the computer decides for themselves.
func shadowTaskName(sid string) string { return product + " Shadow Copies " + sid }

// userPipe starts the name of the pipe a helper for this user listens on. A
// random part follows, new for every start, so another account cannot open
// it first.
func userPipe(sid string) string { return shadow.PipePrefix + sid + "-" }

func helperArgs(pipe, sid string) string {
	return "--shadow-helper --pipe " + pipe + " --client " + sid
}

// readHelperArgs reads what helperArgs wrote. It takes nothing else: a user
// starts their task with words of their own in the pipe's place, and it runs
// as the system.
func readHelperArgs(args []string) (pipe, client string, err error) {
	if len(args) != 5 || args[1] != "--pipe" || args[3] != "--client" ||
		!strings.HasPrefix(args[2], userPipe(args[4])) {
		return "", "", errors.New("the shadow copy helper takes --pipe with a pipe of the user and --client with their SID, and nothing else")
	}
	return args[2], args[4], nil
}

// helperStarter starts the helper for the user with this SID, through the
// task where it is set up and at the prompt otherwise.
type helperStarter struct {
	sid  string
	task shadowTask
	// elevate starts this program with args as an administrator and reports
	// whether that process has ended. It returns shadow.ErrDeclined when the
	// person at the computer says no.
	elevate func(args string) (gone func() bool, err error)
	// dial connects to the helper's pipe once it is open, giving up when gone
	// reports the helper has ended. gone may be nil.
	dial  func(ctx context.Context, pipe string, gone func() bool) (io.ReadWriteCloser, error)
	nonce func() string
	log   func(string, ...any)
}

func (h helperStarter) start(ctx context.Context) (io.ReadWriteCloser, error) {
	if on, err := h.task.exists(); err != nil {
		h.log("shadow copies: %v", err)
	} else if on {
		conn, err := h.fromTask(ctx)
		if err == nil {
			return conn, nil
		}
		h.log("shadow copies: the task did not start the helper, so Windows asks instead: %v", err)
	}
	pipe := userPipe(h.sid) + h.nonce()
	gone, err := h.elevate(helperArgs(pipe, h.sid))
	if err != nil {
		return nil, err
	}
	return h.dial(ctx, pipe, gone)
}

func (h helperStarter) fromTask(ctx context.Context) (io.ReadWriteCloser, error) {
	pipe := userPipe(h.sid) + h.nonce()
	if err := h.task.start(pipe); err != nil {
		return nil, err
	}
	return h.dial(ctx, pipe, nil)
}

// alwaysAllow is the setting that lets the helper start without a prompt.
// It is whether the user's task exists, which only an administrator may set
// up or take away, so changing it asks Windows once.
type alwaysAllow struct {
	sid  string
	task shadowTask
	// elevate runs this program with args as an administrator and waits for
	// it to end.
	elevate func(args string) error
	// safe returns an error where somebody without administrator rights could
	// choose what the task runs. An administrator is asked only where it holds.
	safe func() error
}

func (a alwaysAllow) Enabled() (bool, error) { return a.task.exists() }

func (a alwaysAllow) Set(on bool) error {
	was, err := a.task.exists()
	if err != nil {
		return err
	}
	if was == on {
		return nil
	}
	word := "off"
	if on {
		if err := a.safe(); err != nil {
			return err
		}
		word = "on"
	}
	return a.elevate("--shadow-always " + word + " --client " + a.sid)
}

// taskDefinition is the part of the Task Scheduler's schema the helper's task
// uses. It has no trigger: the app starts it when a run needs it.
type taskDefinition struct {
	XMLName     xml.Name `xml:"http://schemas.microsoft.com/windows/2004/02/mit/task Task"`
	Version     string   `xml:"version,attr"`
	Description string   `xml:"RegistrationInfo>Description"`
	Principal   struct {
		ID       string `xml:"id,attr"`
		UserID   string `xml:"UserId"`
		RunLevel string `xml:"RunLevel"`
	} `xml:"Principals>Principal"`
	Settings struct {
		MultipleInstancesPolicy    string `xml:"MultipleInstancesPolicy"`
		DisallowStartIfOnBatteries bool   `xml:"DisallowStartIfOnBatteries"`
		StopIfGoingOnBatteries     bool   `xml:"StopIfGoingOnBatteries"`
		AllowStartOnDemand         bool   `xml:"AllowStartOnDemand"`
		Enabled                    bool   `xml:"Enabled"`
		ExecutionTimeLimit         string `xml:"ExecutionTimeLimit"`
	} `xml:"Settings"`
	Actions struct {
		Context string `xml:"Context,attr"`
		Command string `xml:"Exec>Command"`
		Args    string `xml:"Exec>Arguments"`
	} `xml:"Actions"`
}

// shadowTaskXML defines the task that runs the helper as the system for the
// user with this SID, on the pipe the app names when it starts the task. A
// run can go on for hours, so the task sets no time limit, and the helper
// ends itself.
func shadowTaskXML(exe, sid string) string {
	var t taskDefinition
	t.Version = "1.2"
	t.Description = "Takes shadow copies for ArrowLoop, so it can copy files another program holds open without asking for administrator rights."
	t.Principal.ID = "System"
	t.Principal.UserID = "S-1-5-18"
	t.Principal.RunLevel = "HighestAvailable"
	t.Settings.MultipleInstancesPolicy = "IgnoreNew"
	t.Settings.AllowStartOnDemand = true
	t.Settings.Enabled = true
	t.Settings.ExecutionTimeLimit = "PT0S"
	t.Actions.Context = "System"
	t.Actions.Command = exe
	t.Actions.Args = helperArgs("$(Arg0)", sid)
	b, _ := xml.MarshalIndent(t, "", "  ")
	return string(b)
}
