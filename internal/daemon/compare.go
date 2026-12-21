package daemon

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
)

// The kinds of content a version is compared as.
const (
	KindText    = "text"
	KindPicture = "picture"
	KindOther   = "other"
)

// compareLimits bound how much of one version is read to compare it. A text
// is diffed line by line on the screen, which slows past a few megabytes, and
// a picture travels to the screen whole.
var compareLimits = map[string]int64{KindText: 2 << 20, KindPicture: 16 << 20}

// sniffSize is how much of a version is read to tell its kind, as much as
// http.DetectContentType looks at.
const sniffSize = 512

// Content is one version of a conflict as far as a person can compare it.
type Content struct {
	apply.Version
	Kind string
	// Body is the whole version for a text or a picture within its limit,
	// and Type a picture's media type.
	Body []byte
	Type string
	// TooLarge marks a text or a picture larger than Limit, which is not read.
	TooLarge bool
	Limit    int64
}

// Comparison is an open conflict's two versions.
type Comparison struct {
	Left, Right Content
}

// CompareConflict reads the two versions of one job's open conflict, named by
// its set-aside copy, through the job's own sides. A copy that no open
// conflict of the job set aside gives apply.ErrNotOpen.
func (r *Runner) CompareConflict(ctx context.Context, name, copyName string) (Comparison, error) {
	j, ok := r.config().Find(name)
	if !ok {
		return Comparison{}, fmt.Errorf("%w: %s", ErrNoSuchJob, name)
	}
	if plan.ParseDirection(j.Direction) != plan.Both {
		return Comparison{}, fmt.Errorf("%w: %s", ErrOneWay, j.Name)
	}
	opt, err := j.Options()
	if err != nil {
		return Comparison{}, err
	}
	ctx, done, err := r.ThroughVPN(engine.Configure(ctx, opt), j)
	if err != nil {
		return Comparison{}, err
	}
	defer done()
	ends, db, err := r.open(ctx, j)
	if err != nil {
		return Comparison{}, err
	}
	defer ends.Close(context.WithoutCancel(ctx))
	defer db.Close()

	_, versions, err := engine.Conflict(ctx, ends, db, copyName, opt)
	if err != nil {
		return Comparison{}, err
	}
	var out Comparison
	if out.Left, err = readVersion(ctx, versions[plan.Left]); err != nil {
		return Comparison{}, err
	}
	if out.Right, err = readVersion(ctx, versions[plan.Right]); err != nil {
		return Comparison{}, err
	}
	return out, nil
}

// readVersion tells a version's kind from its first bytes and reads the rest
// of a text or a picture within its limit.
func readVersion(ctx context.Context, o fs.Object) (Content, error) {
	c := Content{Version: apply.Version{Path: o.Remote(), Size: o.Size(), Mod: o.ModTime(ctx)}, Kind: KindOther}
	in, err := o.Open(ctx)
	if err != nil {
		return c, fmt.Errorf("open %q: %w", o.Remote(), err)
	}
	defer in.Close()
	head := make([]byte, sniffSize)
	n, err := io.ReadFull(in, head)
	if err != nil && !errors.Is(err, io.EOF) && !errors.Is(err, io.ErrUnexpectedEOF) {
		return c, fmt.Errorf("read %q: %w", o.Remote(), err)
	}
	head = head[:n]
	c.Kind, c.Type = kindOf(head, n == sniffSize)
	limit, read := compareLimits[c.Kind]
	if !read {
		return c, nil
	}
	if c.Size > limit {
		c.TooLarge, c.Limit = true, limit
		return c, nil
	}
	// The size a remote reports can be off, so the read stops at the limit too.
	rest, err := io.ReadAll(io.LimitReader(in, limit+1-int64(n)))
	if err != nil {
		return c, fmt.Errorf("read %q: %w", o.Remote(), err)
	}
	body := append(head, rest...)
	switch {
	case int64(len(body)) > limit:
		c.TooLarge, c.Limit = true, limit
	case c.Kind == KindText && !utf8.Valid(body):
		c.Kind = KindOther
	default:
		c.Body = body
	}
	return c, nil
}

// kindOf tells a text from a picture and from anything else by a version's
// first bytes, and cut says more follows them. Text is asked first because
// http.DetectContentType takes any text that starts with BM for a bitmap.
func kindOf(head []byte, cut bool) (kind, mediaType string) {
	if looksLikeText(head, cut) {
		return KindText, ""
	}
	if t := http.DetectContentType(head); strings.HasPrefix(t, "image/") {
		return KindPicture, t
	}
	return KindOther, ""
}

func looksLikeText(head []byte, cut bool) bool {
	if bytes.IndexByte(head, 0) >= 0 {
		return false
	}
	if cut {
		// A character can straddle the end of what was read.
		for i := 1; i < utf8.UTFMax && i <= len(head); i++ {
			if utf8.RuneStart(head[len(head)-i]) {
				if !utf8.FullRune(head[len(head)-i:]) {
					head = head[:len(head)-i]
				}
				break
			}
		}
	}
	return utf8.Valid(head)
}
