package daemon

import (
	"archive/tar"
	"bytes"
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"hash"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
	"github.com/junkerderprovinz/arrowloop/internal/state"
)

// Export packs this engine's backup for another app to keep: the
// configuration as it stands in the file and a snapshot of every job's state
// database, as a tar staged on disk so its length is known before it is sent.
// It is locked with the password as the automatic backups are. Closing it
// removes the stage, and by names the asker in the log.
func (r *Runner) Export(ctx context.Context, by string) (io.ReadCloser, int64, error) {
	cfg := r.config()
	stage, err := liveStages.make(cfg.Dir())
	if err != nil {
		return nil, 0, fmt.Errorf("stage the export: %w", err)
	}
	path := filepath.Join(stage, "backup.tar")
	n, err := r.packInto(ctx, cfg, stage, path)
	var f io.ReadCloser
	if err == nil {
		f, err = sealed.Open(path)
	}
	if err != nil {
		liveStages.remove(stage)
		return nil, 0, fmt.Errorf("pack the export: %w", err)
	}
	r.log("the backup went to %s, %d bytes", by, n)
	return staged{ReadCloser: f, dir: stage}, n, nil
}

// packInto packs the backup of cfg into a file at path, locked where the
// backups are, and returns how many bytes it reads back as.
func (r *Runner) packInto(ctx context.Context, cfg *job.Config, stage, path string) (int64, error) {
	f, err := sealed.Create(path, 0o600)
	if err != nil {
		return 0, err
	}
	n := &counting{Writer: f}
	w, err := r.lockExport(n)
	if err == nil {
		err = errors.Join(r.pack(ctx, cfg, stage, w), w.Close())
	}
	return n.n, errors.Join(err, f.Close())
}

type counting struct {
	io.Writer
	n int64
}

func (c *counting) Write(p []byte) (int, error) {
	n, err := c.Writer.Write(p)
	c.n += int64(n)
	return n, err
}

// proofName is the last file of an export: the code over the ones before it
// that shows which install made them.
const proofName = "arrowloop.proof"

// proof starts that code, or is nil on an engine without the install's key.
func (r *Runner) proof() hash.Hash {
	r.backups.mu.Lock()
	defer r.backups.mu.Unlock()
	if r.backups.lock == nil {
		return nil
	}
	return r.backups.lock.Proof()
}

// prove adds a file of an export to its proof, with its name and length so
// that nothing can move from one file to the next.
func prove(proof io.Writer, name string, size int64) {
	fmt.Fprintf(proof, "%d:%s%d:", len(name), name, size)
}

func (r *Runner) pack(ctx context.Context, cfg *job.Config, stage string, w io.Writer) error {
	tw, proof := tar.NewWriter(w), r.proof()
	raw := cfg.Raw()
	if err := addFile(tw, proof, configName(cfg), int64(len(raw)), time.Now(), bytes.NewReader(raw)); err != nil {
		return err
	}
	for i, j := range cfg.Jobs {
		snap := filepath.Join(stage, fmt.Sprint(i)+".db")
		err := state.Snapshot(ctx, j.State, snap)
		if errors.Is(err, fs.ErrNotExist) {
			// A job that never ran has nothing to keep.
			continue
		}
		if err != nil {
			return err
		}
		err = addDatabase(tw, proof, entryName(cfg.Dir(), j.State), snap)
		// The snapshot is in the clear, so it goes as soon as it is packed.
		if err = errors.Join(err, os.Remove(snap)); err != nil {
			return err
		}
	}
	if proof != nil {
		sum := hex.EncodeToString(proof.Sum(nil))
		if err := addFile(tw, nil, proofName, int64(len(sum)), time.Now(), strings.NewReader(sum)); err != nil {
			return err
		}
	}
	return tw.Close()
}

// entryName is where a state database goes in the export: where it sits
// beside the configuration, or under state/ when it lives elsewhere.
func entryName(dir, path string) string {
	if rel, err := filepath.Rel(dir, path); err == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		return filepath.ToSlash(rel)
	}
	return "state/" + filepath.Base(path)
}

func addDatabase(tw *tar.Writer, proof hash.Hash, name, path string) error {
	src, err := os.Open(path)
	if err != nil {
		return err
	}
	defer src.Close()
	info, err := src.Stat()
	if err != nil {
		return err
	}
	return addFile(tw, proof, name, info.Size(), info.ModTime(), src)
}

func addFile(tw *tar.Writer, proof hash.Hash, name string, size int64, changed time.Time, body io.Reader) error {
	if err := tw.WriteHeader(&tar.Header{Name: name, Mode: 0o600, Size: size, ModTime: changed}); err != nil {
		return err
	}
	if proof != nil {
		prove(proof, name, size)
		body = io.TeeReader(body, proof)
	}
	_, err := io.Copy(tw, body)
	return err
}

// staged is an export being read. Closing it removes its folder.
type staged struct {
	io.ReadCloser
	dir string
}

func (s staged) Close() error {
	return errors.Join(s.ReadCloser.Close(), liveStages.remove(s.dir))
}

// stagePrefix starts the name of every folder an export is staged in.
const stagePrefix = ".export-"

// stages are the folders of the exports being read in this process. An
// engine started again in the same process, as the phone's is, must not
// sweep away an export another one still sends.
type stages struct {
	mu   sync.Mutex
	live map[string]bool
}

var liveStages = &stages{live: map[string]bool{}}

func (s *stages) make(dir string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	stage, err := os.MkdirTemp(dir, stagePrefix)
	if err == nil {
		s.live[stage] = true
	}
	return stage, err
}

func (s *stages) remove(stage string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.live, stage)
	return os.RemoveAll(stage)
}

// sweepExports removes the stages in dir that an export left behind when the
// program stopped halfway through it.
func sweepExports(dir string) error {
	if dir == "" {
		return nil
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return fmt.Errorf("look for unfinished exports: %w", err)
	}
	liveStages.mu.Lock()
	defer liveStages.mu.Unlock()
	var errs []error
	for _, e := range entries {
		stage := filepath.Join(dir, e.Name())
		if !e.IsDir() || !strings.HasPrefix(e.Name(), stagePrefix) || liveStages.live[stage] {
			continue
		}
		if err := os.RemoveAll(stage); err != nil {
			errs = append(errs, fmt.Errorf("remove an unfinished export: %w", err))
		}
	}
	return errors.Join(errs...)
}
