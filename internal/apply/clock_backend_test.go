package apply

import (
	"context"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/hash"
)

// ClockStamped makes f a backend that claims to keep modification times and
// answers every question for one with the current moment. sums says whether it
// keeps checksums.
func ClockStamped(f rclonefs.Fs, sums bool) rclonefs.Fs { return clockStamped{f, sums} }

type clockStamped struct {
	rclonefs.Fs
	sums bool
}

func (clockStamped) Precision() time.Duration { return 1 }

func (f clockStamped) Hashes() hash.Set {
	if f.sums {
		return hash.Set(hash.MD5)
	}
	return hash.Set(hash.None)
}

func (f clockStamped) Features() *rclonefs.Features {
	ft := *f.Fs.Features()
	ft.Copy = nil
	ft.SlowHash = false
	ft.IsLocal = false
	return &ft
}

func (f clockStamped) NewObject(ctx context.Context, remote string) (rclonefs.Object, error) {
	o, err := f.Fs.NewObject(ctx, remote)
	if err != nil {
		return nil, err
	}
	return clockStampedObject{o, f}, nil
}

func (f clockStamped) List(ctx context.Context, dir string) (rclonefs.DirEntries, error) {
	entries, err := f.Fs.List(ctx, dir)
	if err != nil {
		return nil, err
	}
	for i, e := range entries {
		if o, ok := e.(rclonefs.Object); ok {
			entries[i] = clockStampedObject{o, f}
		}
	}
	return entries, nil
}

type clockStampedObject struct {
	rclonefs.Object
	fs clockStamped
}

func (o clockStampedObject) Fs() rclonefs.Info { return o.fs }

func (clockStampedObject) ModTime(context.Context) time.Time { return time.Now() }

func (clockStampedObject) SetModTime(context.Context, time.Time) error { return nil }

func (o clockStampedObject) Hash(ctx context.Context, t hash.Type) (string, error) {
	if !o.fs.sums {
		return "", hash.ErrUnsupported
	}
	return o.Object.Hash(ctx, t)
}
