package daemon

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"path/filepath"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/sealed"
)

// waitingName is where Import keeps a backup that waits for its password,
// beside the configuration: a line with its WaitingImport, then the backup as
// it came.
const waitingName = "waiting-import"

// ErrNoneWaiting is returned while no backup waits for its password.
var ErrNoneWaiting = errors.New("no backup waits for its password")

// WaitingImport is a backup another app handed back that opens only with a
// password somebody has to type.
type WaitingImport struct {
	Sender
	At time.Time `json:"at"`
}

func (r *Runner) waitingPath() string { return filepath.Join(r.config().Dir(), waitingName) }

// keepWaiting keeps the backup at path until ImportWaiting opens it, in place
// of one that waited before.
func (r *Runner) keepWaiting(path string, from Sender) error {
	f, err := sealed.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	head, err := json.Marshal(WaitingImport{Sender: from, At: time.Now().UTC()})
	if err != nil {
		return err
	}
	if err := sealed.ReplaceFrom(r.waitingPath(), io.MultiReader(bytes.NewReader(append(head, '\n')), f), 0o600); err != nil {
		return fmt.Errorf("keep the backup until its password is typed: %w", err)
	}
	r.log("the backup from %s is locked and waits for its password", from)
	return nil
}

// openWaiting returns what waits and its backup, which the caller closes.
func (r *Runner) openWaiting() (WaitingImport, io.Reader, io.Closer, error) {
	var w WaitingImport
	f, err := sealed.Open(r.waitingPath())
	if errors.Is(err, fs.ErrNotExist) {
		return w, nil, nil, ErrNoneWaiting
	}
	if err != nil {
		return w, nil, nil, err
	}
	in := bufio.NewReader(f)
	line, err := in.ReadBytes('\n')
	if err == nil {
		err = json.Unmarshal(line, &w)
	}
	if err != nil {
		f.Close()
		return w, nil, nil, fmt.Errorf("read the backup that waits for its password: %w", err)
	}
	return w, in, f, nil
}

// Waiting is the backup that waits for its password, or ErrNoneWaiting.
func (r *Runner) Waiting() (WaitingImport, error) {
	w, _, f, err := r.openWaiting()
	if err != nil {
		return w, err
	}
	return w, f.Close()
}

// ImportWaiting puts back the backup that waits, as Import does. It goes on
// waiting unless all of it went back.
func (r *Runner) ImportWaiting(ctx context.Context, password string) error {
	w, backup, f, err := r.openWaiting()
	if err != nil {
		return err
	}
	stage, err := liveStages.make(r.config().Dir())
	if err != nil {
		f.Close()
		return fmt.Errorf("stage the import: %w", err)
	}
	defer liveStages.remove(stage)
	err = r.putBack(ctx, backup, password, w.Sender, stage)
	f.Close()
	if err == nil {
		r.forgetWaiting()
	}
	return err
}

// DropWaiting throws away the backup that waits. A missing one is fine.
func (r *Runner) DropWaiting() error { return sealed.Remove(r.waitingPath()) }

func (r *Runner) forgetWaiting() {
	if err := r.DropWaiting(); err != nil {
		r.log("the backup that waited for its password could not be removed: %v", err)
	}
}
