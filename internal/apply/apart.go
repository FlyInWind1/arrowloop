package apply

import (
	"context"
	"crypto/rand"
	"errors"
	"fmt"
	"path"
	"strings"
	"sync"
	"time"

	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/object"

	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

// oneFolderError ends a run that would take a file off its source while the
// destination is that same folder under another name.
type oneFolderError struct{ dir string }

func (e *oneFolderError) Error() string {
	return fmt.Sprintf("both sides turned out to be the same folder, seen in %q, and moving a file there would delete its only copy; give the job two different folders", e.dir)
}

// Fatal stops the whole run, as no other file would fare better.
func (e *oneFolderError) Fatal() bool { return true }

// apart remembers the folders whose two sides were seen to be two.
type apart struct {
	sync.Mutex
	seen map[string]bool
}

// twoFolders fails unless the folder of act's file is known to be two folders.
// Where the names of the sides do not tell, a file put down on either side must
// not appear on the other. Both are tried, because a target that joins several
// folders shows a file of each and writes to one of them.
func (t *tally) twoFolders(ctx context.Context, ends Ends, act plan.Action) error {
	if !ends.Unsure {
		return nil
	}
	t.apart.Lock()
	defer t.apart.Unlock()
	dir := path.Dir(act.DstPath)
	if t.apart.seen[dir] {
		return nil
	}
	src, dst := path.Dir(act.SrcPath), dir
	shows, err := appears(ctx, ends.side(act.Dst), dst, ends.side(act.Src), src)
	if err == nil && !shows {
		shows, err = appears(ctx, ends.side(act.Src), src, ends.side(act.Dst), dst)
	}
	if err != nil {
		return fmt.Errorf("check that the two sides are two folders: %w", err)
	}
	if shows {
		return &oneFolderError{dir: dir}
	}
	if t.apart.seen == nil {
		t.apart.seen = map[string]bool{}
	}
	t.apart.seen[dir] = true
	return nil
}

// appears reports whether a file put into folder dir of f shows up in folder at
// of other. It takes the file away again.
func appears(ctx context.Context, f fs.Fs, dir string, other fs.Fs, at string) (bool, error) {
	name := path.Join(scan.MetaDir, "apart-"+rand.Text()+".tmp")
	info := object.NewStaticObjectInfo(path.Join(dir, name), time.Now(), int64(len(name)), true, nil, f)
	obj, err := f.Put(ctx, strings.NewReader(name), info)
	if err != nil {
		return false, err
	}
	_, err = other.NewObject(ctx, path.Join(at, name))
	// What stays behind lies in a folder no run reads, which itself stays where
	// it holds a trash or versions.
	ctx = context.WithoutCancel(ctx)
	_ = obj.Remove(ctx)
	_ = f.Rmdir(ctx, path.Join(dir, scan.MetaDir))
	if errors.Is(err, fs.ErrorObjectNotFound) {
		return false, nil
	}
	return err == nil, err
}
