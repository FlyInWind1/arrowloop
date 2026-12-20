package scan

import (
	"context"

	"github.com/rclone/rclone/fs/hash"
)

// Stage names a part of reading a job, before any file moves.
type Stage string

// The stages in the order a run passes them: each side is listed, then the
// sides are compared.
const (
	StageList    Stage = "list"
	StageCompare Stage = "compare"
)

// Reading is how far one stage has got. Total is zero when nothing hints at
// it; Guess says it comes from the last run rather than from this one. Path is
// the file a comparison is on, and Summing says it is being read to its end
// for a checksum, which on a large file can take minutes. A comparison ends
// with a reading that has every file done and names none, and a listing that
// got through ends with one that is Listed, whose Done is every file found.
type Reading struct {
	Stage   Stage
	Side    string
	Done    int
	Total   int
	Guess   bool
	Path    string
	Summing bool
	Listed  bool
}

// Watch hears how reading a job is going. Walking a large share can take many
// minutes, and without this a job looks hung until the first file moves.
type Watch func(Reading)

type watchKey struct{}

// WithWatch returns a context whose reading stages report to w.
func WithWatch(ctx context.Context, w Watch) context.Context {
	return context.WithValue(ctx, watchKey{}, w)
}

// ForSide labels what the walks of one side report, and gives them a total to
// measure against when they have none of their own.
func ForSide(ctx context.Context, side string, total int, guess bool) context.Context {
	w, ok := ctx.Value(watchKey{}).(Watch)
	if !ok {
		return ctx
	}
	return WithWatch(ctx, func(r Reading) {
		r.Side = side
		if r.Total == 0 {
			r.Total, r.Guess = total, guess
		}
		w(r)
	})
}

// Report passes r to the context's watcher, if it has one.
func Report(ctx context.Context, r Reading) {
	if w, ok := ctx.Value(watchKey{}).(Watch); ok {
		w(r)
	}
}

type summingKey struct{}

// WithSumming returns a context under which Hash calls announce before it
// reads a file to its end for a checksum.
func WithSumming(ctx context.Context, announce func(path string)) context.Context {
	return context.WithValue(ctx, summingKey{}, announce)
}

type hashKey struct{}

// WithHash returns a context under which Hash reads the named checksum type.
// Both sides agree on one type for a run, so a stored hash can be compared
// with a freshly read one; MD5 stays the default where none was agreed.
func WithHash(ctx context.Context, t hash.Type) context.Context {
	return context.WithValue(ctx, hashKey{}, t)
}

// HashFrom returns the checksum type agreed for this run, or MD5 when none
// was set.
func HashFrom(ctx context.Context) hash.Type {
	if t, ok := ctx.Value(hashKey{}).(hash.Type); ok {
		return t
	}
	return hash.MD5
}
