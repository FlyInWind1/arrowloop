package remotes

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/rclone/rclone/backend/local"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config/configmap"
	"github.com/rclone/rclone/fs/config/configstruct"
	"github.com/rclone/rclone/lib/encoder"

	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
)

func init() {
	wrap("local", func(next newFs) newFs {
		return func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
			f, err := next(ctx, name, root, m)
			if f == nil {
				return nil, err
			}
			var opt struct {
				Enc encoder.MultiEncoder `config:"encoding"`
			}
			if err := configstruct.Set(m, &opt); err != nil {
				return nil, err
			}
			at := localRoot(root, opt.Enc)
			if err == rclonefs.ErrorIsFile {
				at = filepath.Dir(at)
			}
			return newLocalFs(f, at, opt.Enc), err
		}
	})
}

// localFs is rclone's local backend without the right to change ArrowLoop's
// own files. A plain path, an alias and every backend that wraps another one
// open their local folders through it.
type localFs struct {
	rclonefs.Fs
	root     string
	enc      encoder.MultiEncoder
	features rclonefs.Features
}

func newLocalFs(inner rclonefs.Fs, root string, enc encoder.MultiEncoder) *localFs {
	f := &localFs{Fs: inner, root: root, enc: enc, features: *inner.Features()}
	was := f.features
	f.features.PutStream = f.Put
	// Without it rclone moves a folder file by file, and each file is checked.
	f.features.DirMove = nil
	f.features.Move = func(ctx context.Context, src rclonefs.Object, remote string) (rclonefs.Object, error) {
		o, ok := src.(*localObject)
		if !ok {
			return nil, rclonefs.ErrorCantMove
		}
		if err := o.check(); err != nil {
			return nil, err
		}
		if err := f.check(remote); err != nil {
			return nil, err
		}
		return f.object(was.Move(ctx, o.Object, remote))
	}
	if was.Copy != nil {
		f.features.Copy = func(ctx context.Context, src rclonefs.Object, remote string) (rclonefs.Object, error) {
			o, ok := src.(*localObject)
			if !ok {
				return nil, rclonefs.ErrorCantCopy
			}
			if err := f.check(remote); err != nil {
				return nil, err
			}
			return f.object(was.Copy(ctx, o.Object, remote))
		}
	}
	f.features.MkdirMetadata = func(ctx context.Context, dir string, metadata rclonefs.Metadata) (rclonefs.Directory, error) {
		if err := f.check(dir); err != nil {
			return nil, err
		}
		return was.MkdirMetadata(ctx, dir, metadata)
	}
	f.features.OpenWriterAt = func(ctx context.Context, remote string, size int64) (rclonefs.WriterAtCloser, error) {
		if err := f.check(remote); err != nil {
			return nil, err
		}
		return was.OpenWriterAt(ctx, remote, size)
	}
	return f
}

// localRoot is the folder rclone's local backend opens for root.
func localRoot(root string, enc encoder.MultiEncoder) string {
	if enc == encoder.Standard {
		return filepath.Clean(root)
	}
	vol := filepath.VolumeName(root)
	parts := strings.Split(filepath.ToSlash(root[len(vol):]), "/")
	for i, part := range parts {
		if part != "." && part != ".." {
			parts[i] = enc.FromStandardName(part)
		}
	}
	return filepath.Clean(vol + filepath.FromSlash(strings.Join(parts, "/")))
}

func (f *localFs) path(remote string) string {
	// rclone keeps a link as a file named after it with this suffix.
	name := strings.TrimSuffix(remote, rclonefs.LinkSuffix)
	return filepath.Join(f.root, filepath.FromSlash(f.enc.FromStandardPath(name)))
}

func (f *localFs) check(remote string) error { return ownfiles.Check(f.path(remote)) }

func (f *localFs) object(o rclonefs.Object, err error) (rclonefs.Object, error) {
	if inner, ok := o.(*local.Object); ok && inner != nil {
		return &localObject{Object: inner, fs: f}, err
	}
	return o, err
}

func (f *localFs) Features() *rclonefs.Features { return &f.features }

func (f *localFs) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	entries, err := f.Fs.List(ctx, dir)
	for i, e := range entries {
		if o, ok := e.(*local.Object); ok {
			entries[i] = &localObject{Object: o, fs: f}
		}
	}
	return entries, err
}

func (f *localFs) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	return f.object(f.Fs.NewObject(ctx, remote))
}

func (f *localFs) Put(ctx context.Context, in io.Reader, src rclonefs.ObjectInfo, options ...rclonefs.OpenOption) (rclonefs.Object, error) {
	if err := f.check(src.Remote()); err != nil {
		return nil, err
	}
	return f.object(f.Fs.Put(ctx, in, src, options...))
}

func (f *localFs) Mkdir(ctx context.Context, dir string) error {
	if err := f.check(dir); err != nil {
		if info, serr := os.Stat(f.path(dir)); serr != nil || !info.IsDir() {
			return err
		}
	}
	return f.Fs.Mkdir(ctx, dir)
}

func (f *localFs) Rmdir(ctx context.Context, dir string) error {
	if err := f.check(dir); err != nil {
		return err
	}
	return f.Fs.Rmdir(ctx, dir)
}

type localObject struct {
	*local.Object
	fs *localFs
}

func (o *localObject) Fs() rclonefs.Info { return o.fs }

func (o *localObject) check() error { return o.fs.check(o.Remote()) }

func (o *localObject) Update(ctx context.Context, in io.Reader, src rclonefs.ObjectInfo, options ...rclonefs.OpenOption) error {
	if err := o.check(); err != nil {
		return err
	}
	return o.Object.Update(ctx, in, src, options...)
}

func (o *localObject) Remove(ctx context.Context) error {
	if err := o.check(); err != nil {
		return err
	}
	return o.Object.Remove(ctx)
}

func (o *localObject) SetModTime(ctx context.Context, t time.Time) error {
	if err := o.check(); err != nil {
		return err
	}
	return o.Object.SetModTime(ctx, t)
}

func (o *localObject) SetMetadata(ctx context.Context, metadata rclonefs.Metadata) error {
	if err := o.check(); err != nil {
		return err
	}
	return o.Object.SetMetadata(ctx, metadata)
}
