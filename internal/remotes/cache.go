package remotes

import (
	"context"
	"fmt"
	"path/filepath"
	"strings"

	_ "github.com/rclone/rclone/backend/cache"
	_ "github.com/rclone/rclone/backend/filelu"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
	"github.com/rclone/rclone/fs/config/configstruct"

	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
)

func init() {
	wrap("cache", func(next newFs) newFs {
		return func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
			if err := checkCache(name, m); err != nil {
				return nil, err
			}
			return next(ctx, name, root, m)
		}
	})
	wrap("filelu", func(next newFs) newFs {
		return func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
			f, err := next(ctx, name, root, m)
			if f != nil {
				keepMovesRemote(f.Features())
			}
			return f, err
		}
	})
}

// checkCache refuses a cache target that would keep its files among
// ArrowLoop's own. The backend writes and empties its folders past the local
// backend, and a target may be called "..".
func checkCache(name string, m configmap.Mapper) error {
	var opt struct {
		DB     string `config:"db_path"`
		Chunks string `config:"chunk_path"`
	}
	if err := configstruct.Set(m, &opt); err != nil {
		return err
	}
	if opt.Chunks == filepath.Join(config.GetCacheDir(), "cache-backend") {
		opt.Chunks = opt.DB
	}
	for _, path := range []string{
		filepath.Join(cacheFolder(opt.DB), name+".db"),
		filepath.Join(cacheFolder(opt.Chunks), name),
	} {
		if err := ownfiles.Check(path); err != nil {
			return err
		}
		if ownfiles.In(path) {
			return fmt.Errorf("%s: %w", path, ownfiles.ErrOwn)
		}
	}
	return nil
}

// cacheFolder is the folder the cache backend takes path for, which may name
// a file in it.
func cacheFolder(path string) string {
	if filepath.Ext(path) != "" {
		return filepath.Dir(path)
	}
	return path
}

// keepMovesRemote stops FileLu from taking a name that looks like a local
// path for a file on this machine. rclone copies and deletes instead.
func keepMovesRemote(features *rclonefs.Features) {
	move := features.Move
	features.Move = func(ctx context.Context, src rclonefs.Object, remote string) (rclonefs.Object, error) {
		if strings.HasPrefix(remote, "/") || strings.Contains(remote, `:\`) {
			return nil, rclonefs.ErrorCantMove
		}
		return move(ctx, src, remote)
	}
}
