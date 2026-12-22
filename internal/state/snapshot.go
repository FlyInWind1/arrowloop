package state

import (
	"context"
	"fmt"
	"os"

	"github.com/junkerderprovinz/arrowloop/internal/sealed"
)

// Snapshot writes a consistent copy of the database at path to dest, in the
// clear, while a run may be writing to it. Copying the file would miss what
// still sits in its write-ahead log. A database that was never written is
// fs.ErrNotExist.
func Snapshot(ctx context.Context, path, dest string) error {
	if _, err := os.Stat(path); err != nil {
		return err
	}
	handle, err := sealed.Database(ctx, path)
	if err != nil {
		return fmt.Errorf("open %s: %w", path, err)
	}
	defer handle.Close()
	return handle.Copy(ctx, dest, nil)
}
