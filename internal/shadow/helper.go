package shadow

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"regexp"
	"strings"
	"sync"
	"time"
)

// The helper is an elevated process that takes shadow copies for the desktop
// app. The app reads through a copy's device path itself, so the helper only
// takes and removes copies. Its requests come from a process with fewer
// rights, so any line outside that short list ends the conversation.

// request is one line from the app.
type request struct {
	Op     string `json:"op"`
	Volume string `json:"volume,omitempty"`
	ID     string `json:"id,omitempty"`
}

// answer is the helper's line back. Error is empty on success.
type answer struct {
	ID     string `json:"id,omitempty"`
	Device string `json:"device,omitempty"`
	Error  string `json:"error,omitempty"`
}

// PipePrefix starts the name of every pipe a helper listens on.
const PipePrefix = "ArrowLoop-shadow-"

// maxRequest is far more than the longest request the app sends.
const maxRequest = 512

// maxAnswer is as much of one answer as a client reads, so a process posing
// as the helper cannot keep it reading. maxReason keeps the helper's answers
// within it, even with every character of the reason escaped.
const (
	maxAnswer = 4096
	maxReason = 500
)

// localDrive reports whether a volume such as "C:" is a fixed drive of this
// computer. A variable so tests can stand in for the system.
var localDrive = fixedDrive

// errUnknownRequest ends a conversation with a client that sent a line the
// app never sends.
var errUnknownRequest = errors.New("a request the helper does not take")

// Serve answers the app on conn until it asks the helper to quit, hangs up,
// sends a line it never sends, or holds no copy and asks nothing for idle.
// Every copy taken is listed in the ledger until it is removed, and the ones
// still held when Serve returns are removed then.
func Serve(ctx context.Context, conn net.Conn, ledger string, idle time.Duration) error {
	defer conn.Close()
	held := map[string]*taken{}
	defer func() {
		ctx := context.WithoutCancel(ctx)
		for _, c := range held {
			if remove(ctx, c.id) == nil {
				forget(ledger, c.id)
			}
		}
	}()

	lines := bufio.NewScanner(conn)
	lines.Buffer(make([]byte, 0, maxRequest), maxRequest)
	out := json.NewEncoder(conn)
	for {
		deadline := time.Time{}
		if len(held) == 0 {
			deadline = time.Now().Add(idle)
		}
		if err := conn.SetReadDeadline(deadline); err != nil {
			return err
		}
		if !lines.Scan() {
			if err := lines.Err(); err != nil {
				return err
			}
			return ErrHelperGone
		}
		var req request
		dec := json.NewDecoder(bytes.NewReader(lines.Bytes()))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&req); err != nil {
			return fmt.Errorf("%w: %v", errUnknownRequest, err)
		}

		var ans answer
		switch req.Op {
		case "take":
			if req.ID != "" {
				return errUnknownRequest
			}
			c, err := takeFor(ctx, held, ledger, req.Volume)
			if err != nil {
				ans.Error = reason(err)
			} else {
				ans.ID, ans.Device = c.id, c.device
			}
		case "remove":
			if req.Volume != "" {
				return errUnknownRequest
			}
			if err := removeFor(ctx, held, ledger, req.ID); err != nil {
				ans.Error = reason(err)
			}
		case "quit":
			return nil
		default:
			return errUnknownRequest
		}
		if err := out.Encode(ans); err != nil {
			return err
		}
	}
}

func reason(err error) string {
	s := err.Error()
	if len(s) > maxReason {
		s = strings.ToValidUTF8(s[:maxReason], "") + "..."
	}
	return s
}

// takeFor takes a copy of a volume the request names, which has to be a
// drive letter of a fixed drive and nothing more. The letter goes into a WMI
// call, and a copy of anything else is nothing the app needs.
func takeFor(ctx context.Context, held map[string]*taken, ledger, volume string) (*taken, error) {
	if len(volume) != 2 || volume[1] != ':' || !isLetter(volume[0]) {
		return nil, fmt.Errorf("%q is not a drive letter", volume)
	}
	volume = strings.ToUpper(volume)
	if c, ok := held[volume]; ok {
		return c, nil
	}
	if !localDrive(volume) {
		return nil, fmt.Errorf("%s is not a local drive, and only a local drive has shadow copies", volume)
	}
	id, device, err := create(ctx, volume)
	if err != nil {
		return nil, err
	}
	if err := note(ledger, id); err != nil {
		remove(ctx, id)
		return nil, fmt.Errorf("note the shadow copy of %s: %w", volume, err)
	}
	c := &taken{id: id, device: device}
	held[volume] = c
	return c, nil
}

// removeFor removes a copy this helper took, and refuses every other id,
// such as a restore point Windows took.
func removeFor(ctx context.Context, held map[string]*taken, ledger, id string) error {
	for volume, c := range held {
		if c.id != id {
			continue
		}
		if err := remove(ctx, id); err != nil {
			return err
		}
		delete(held, volume)
		return forget(ledger, id)
	}
	return fmt.Errorf("%q is not a shadow copy this helper took", id)
}

// ErrHelperGone is what a Client meets once the helper has ended, and with it
// every copy it held.
var ErrHelperGone = errors.New("the helper that takes shadow copies has ended")

// Client asks a helper on the other end of a connection for shadow copies.
type Client struct {
	mu   sync.Mutex
	conn io.ReadWriteCloser
	in   *bufio.Reader
	out  *json.Encoder
}

// NewClient talks to the helper on conn.
func NewClient(conn io.ReadWriteCloser) *Client {
	return &Client{conn: conn, in: bufio.NewReaderSize(conn, maxAnswer), out: json.NewEncoder(conn)}
}

// shadowDevice is the only answer a helper may give for where a copy is
// read. Another account could open a pipe of the helper's name first, and
// this keeps it from pointing the app at files of its choosing.
var shadowDevice = regexp.MustCompile(`^\\\\\?\\GLOBALROOT\\Device\\HarddiskVolumeShadowCopy[0-9]+$`)

// Take asks for a copy of a volume such as "C:". The helper answers with the
// same copy for a volume asked for again.
func (c *Client) Take(_ context.Context, volume string) (id, device string, err error) {
	ans, err := c.ask(request{Op: "take", Volume: volume})
	if err != nil {
		return "", "", err
	}
	if !shadowDevice.MatchString(ans.Device) {
		return "", "", fmt.Errorf("the helper answered with %q, which is not a shadow copy", ans.Device)
	}
	return ans.ID, ans.Device, nil
}

// Drop asks the helper to remove a copy it took.
func (c *Client) Drop(_ context.Context, id string) error {
	_, err := c.ask(request{Op: "remove", ID: id})
	return err
}

// Close tells the helper to quit, which removes what it still holds, and
// hangs up.
func (c *Client) Close() error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.out.Encode(request{Op: "quit"})
	return c.conn.Close()
}

// ask waits for the answer without a deadline: taking a copy can take WMI a
// while, and a helper that dies hangs up.
func (c *Client) ask(req request) (answer, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if err := c.out.Encode(req); err != nil {
		return answer{}, fmt.Errorf("%w: %v", ErrHelperGone, err)
	}
	line, err := c.in.ReadSlice('\n')
	if errors.Is(err, bufio.ErrBufferFull) {
		c.conn.Close()
		return answer{}, fmt.Errorf("%w: it answered with more than %d bytes", ErrHelperGone, maxAnswer)
	}
	if err != nil {
		return answer{}, fmt.Errorf("%w: %v", ErrHelperGone, err)
	}
	var ans answer
	if err := json.Unmarshal(line, &ans); err != nil {
		return answer{}, fmt.Errorf("read the helper's answer: %w", err)
	}
	if ans.Error != "" {
		return answer{}, errors.New(ans.Error)
	}
	return ans, nil
}
