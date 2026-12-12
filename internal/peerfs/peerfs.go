// Package peerfs is the rclone backend for a folder another instance of the
// group shares: every listing, read and write goes to that instance through
// the group, which seals and signs it on the way, and the shares package
// answers it there.
package peerfs

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"path"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/relay"
	"github.com/rclone/rclone/backend/overview"
	"github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
	"github.com/rclone/rclone/fs/config/configstruct"
	"github.com/rclone/rclone/fs/fserrors"
	"github.com/rclone/rclone/fs/hash"
	"github.com/rclone/rclone/lib/pacer"

	"github.com/junkerderprovinz/arrowloop/internal/shares"
)

// Name is the backend's type in a remote's settings.
const Name = "arrowloop-peer"

func init() {
	fs.Register(&fs.RegInfo{
		Name:        Name,
		Description: "A folder another ArrowLoop of the group shares",
		NewFs:       NewFs,
		// rclone keeps an overview of its own backends only.
		Overview: &overview.BackendConfig{Backend: Name, Name: "ArrowLoop paired device", Precision: int64(time.Millisecond)},
		Options: []fs.Option{{
			Name:     "member",
			Help:     "The id of the instance that shares the folder.",
			Required: true,
		}, {
			Name:     "share",
			Help:     "The id of the shared folder on that instance.",
			Required: true,
		}},
	})
}

// Options are a remote's settings.
type Options struct {
	Member string `config:"member"`
	Share  string `config:"share"`
}

// Peer is the way to the other instances, as *group.Group offers it.
type Peer interface {
	Call(ctx context.Context, id, method, path string, body []byte) (int, []byte, error)
	Stream(ctx context.Context, id, path string) (int, io.ReadCloser, error)
	Upload(ctx context.Context, id, path string, body io.Reader, n int64) (int, []byte, error)
}

// ErrNoGroup is what every remote of this type fails with while this
// instance is in no group.
var ErrNoGroup = errors.New("this instance is in no group, so it reaches no paired device")

// ErrNoPeerHere is what every remote of this type fails with in a process
// that does not hold the group, such as the run, run-due and daemon commands.
var ErrNoPeerHere = errors.New("a paired device's folder is reached only while ArrowLoop's app or web interface runs, not from a command on its own")

// ErrOlderPeer is what every remote of this type fails with while the member
// runs a version from before shared folders, ArrowLoop 3.1 or older.
var ErrOlderPeer = errors.New("the paired device runs an older ArrowLoop that shares no folders, so update ArrowLoop there")

// ErrRelayLimit is what a file to or from a paired device fails with once the
// relay has carried all it allows for the group today, or for everyone this
// month: the relay names both limits in one reason.
var ErrRelayLimit = errors.New("the relay has carried all it allows for this group today or for everyone this month, so files to and from the paired device wait until it carries again or until the two devices reach each other directly")

// ErrNoBridges is what a file to or from a paired device fails with when the
// relay of the group opens no bridges, which came with ParleyPort 1.4.0 and
// ArrowLoop 3.2.0.
var ErrNoBridges = errors.New("the relay of this group is too old to carry files, so files to and from the paired device wait until ParleyPort or ArrowLoop is updated where the relay runs, or until the two devices reach each other directly")

// ErrBrokeOff is what a file to or from a paired device fails with when the
// connection it was crossing closed under it while the run went on.
var ErrBrokeOff = errors.New("the connection was lost while a file was on its way to or from the paired device")

var using struct {
	sync.Mutex
	current func() Peer
}

// Use makes current the way to the other instances. It is asked on every
// call, so a group opened again after a change of settings is used at once;
// nil from it means there is no group. Only the process that holds the group
// calls Use.
func Use(current func() Peer) {
	using.Lock()
	defer using.Unlock()
	using.current = current
}

func peer() (Peer, error) {
	using.Lock()
	current := using.current
	using.Unlock()
	if current == nil {
		return nil, ErrNoPeerHere
	}
	p := current()
	if p == nil {
		return nil, ErrNoGroup
	}
	return p, nil
}

// slots keeps this instance to as many streams and uploads at once per member
// as a member takes, so a transfer waits for its turn rather than being
// turned away.
var slots struct {
	sync.Mutex
	streams map[string]chan struct{}
	uploads map[string]chan struct{}
}

// perMember is how many streams, and separately uploads, a member serves at
// once.
const perMember = 2

func slot(ctx context.Context, upload bool, member string) (func(), error) {
	slots.Lock()
	m := &slots.streams
	if upload {
		m = &slots.uploads
	}
	if *m == nil {
		*m = map[string]chan struct{}{}
	}
	ch := (*m)[member]
	if ch == nil {
		ch = make(chan struct{}, perMember)
		(*m)[member] = ch
	}
	slots.Unlock()
	select {
	case ch <- struct{}{}:
		return func() { <-ch }, nil
	default:
	}
	if waiting, ok := ctx.Value(turnKey{}).(func(bool)); ok {
		waiting(true)
		defer waiting(false)
	}
	select {
	case ch <- struct{}{}:
		return func() { <-ch }, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

type turnKey struct{}

// WithTurns has every stream and upload under ctx tell waiting when it starts
// to wait for its turn at the member and when the turn came, so a watch on the
// transfer does not take the wait for a connection that died.
func WithTurns(ctx context.Context, waiting func(bool)) context.Context {
	return context.WithValue(ctx, turnKey{}, waiting)
}

// Fs is a folder in a share of another instance.
type Fs struct {
	name     string
	root     string
	opt      Options
	features *fs.Features
}

// NewFs returns the folder root of the share opt names.
func NewFs(ctx context.Context, name, root string, m configmap.Mapper) (fs.Fs, error) {
	var opt Options
	if err := configstruct.Set(m, &opt); err != nil {
		return nil, err
	}
	switch {
	case opt.Member == "":
		return nil, errors.New("a paired device needs the id of the instance that shares the folder")
	case opt.Share == "":
		return nil, errors.New("a paired device needs the id of the shared folder")
	}
	f := &Fs{name: name, root: clean(root), opt: opt}
	f.features = (&fs.Features{CanHaveEmptyDirectories: true}).Fill(ctx, f)
	if f.root != "" {
		// Whether the root is a file only matters when it can be told; an
		// instance out of reach fails the first real call instead.
		if e, err := f.stat(ctx, ""); err == nil && !e.Dir {
			f.root = clean(path.Dir(f.root))
			return f, fs.ErrorIsFile
		}
	}
	return f, nil
}

func clean(p string) string {
	p = strings.Trim(path.Clean("/"+p), "/")
	if p == "." {
		return ""
	}
	return p
}

// Name is the remote's name.
func (f *Fs) Name() string { return f.name }

// Root is the folder in the share.
func (f *Fs) Root() string { return f.root }

func (f *Fs) String() string {
	return fmt.Sprintf("paired device %s, share %s, folder %q", f.opt.Member, f.opt.Share, f.root)
}

// Precision is the finest modification time worth comparing.
func (f *Fs) Precision() time.Duration { return time.Millisecond }

// Hashes is none: the other instance would have to read a whole file to
// give one.
func (f *Fs) Hashes() hash.Set { return hash.Set(hash.None) }

// Features are what this backend can do beyond the basics.
func (f *Fs) Features() *fs.Features { return f.features }

// inShare is remote as a path in the share, the way it travels.
func (f *Fs) inShare(remote string) string {
	parts := strings.Split(clean(path.Join(f.root, remote)), "/")
	for i, part := range parts {
		parts[i] = shares.Wire.FromStandardName(part)
	}
	return strings.Join(parts, "/")
}

// refused is an answer the other instance gave instead of doing what it was
// asked.
type refused struct {
	status int
	code   string
	text   string
}

func (e *refused) Error() string {
	if e.code == crowded {
		// The member's own words ask for another try, which the run has made.
		return "the paired device stayed busy with as many uploads as it takes at once"
	}
	if e.text == "" {
		return fmt.Sprintf("the paired device answered HTTP %d", e.status)
	}
	return "the paired device says: " + e.text
}

func refusal(status int, body []byte) error {
	var r struct {
		Code  string `json:"code"`
		Error string `json:"error"`
	}
	_ = json.Unmarshal(body, &r)
	err := &refused{status: status, code: r.Code, text: r.Error}
	switch {
	case status == http.StatusNotFound && r.Code == "" && strings.HasPrefix(r.Error, unknownAddress):
		return fserrors.FatalError(ErrOlderPeer)
	case r.Code == crowded:
		// rclone sends a retry-after error again only after the pause, which
		// gives the uploads that fill the member's slots time to end.
		return pacer.RetryAfterError(err, crowdedPause)
	case busy(status):
		return fserrors.RetryError(err)
	case strings.HasPrefix(r.Error, group.ErrStreamBroken.Error()):
		// The upload broke off on its way to the member, which kept nothing,
		// so sending it again is safe.
		return fserrors.RetryError(err)
	case status == http.StatusForbidden:
		return fserrors.NoRetryError(err)
	}
	return err
}

// crowded is the code of a member that is taking as many uploads as it may.
const crowded = "uploadBusy"

// crowdedPause is the wait before an upload a crowded member turned away is
// sent again.
var crowdedPause = 6 * time.Second

// unknownAddress is how an instance answers an address its group does not
// serve, which every address of the shared folders is before 3.2.0.
const unknownAddress = "no such address for the group"

// busy reports whether status turns a call away for the moment only.
func busy(status int) bool {
	return status == http.StatusTooManyRequests || status == http.StatusServiceUnavailable
}

func notFound(err error) bool {
	var r *refused
	return errors.As(err, &r) && r.status == http.StatusNotFound && r.code == "notFound"
}

func hasCode(err error, code string) bool {
	var r *refused
	return errors.As(err, &r) && r.code == code
}

// ErrRelayOnly is what CarriesFiles says of a paired device that takes calls
// through the relay while no route carries a file to or from it: no direct
// path, and no bridge across the relay.
var ErrRelayOnly = errors.New("the paired device is reachable only through the relay, which carries calls but opened no route for files")

// CarriesFiles reports whether files would move between this instance and the
// paired device remote names, without moving one. It asks for a stream the
// device turns away, which still takes the route a file would. A remote of
// another type carries files as far as this package can tell.
func CarriesFiles(ctx context.Context, remote string) error {
	data := config.LoadedData()
	if backend, _ := data.GetValue(remote, "type"); backend != Name {
		return nil
	}
	member, _ := data.GetValue(remote, "member")
	p, err := peer()
	if err != nil {
		return err
	}
	// A stream slot keeps the look from taking the last bridge the device
	// serves from a run that is moving files.
	release, err := slot(ctx, false, member)
	if err != nil {
		return err
	}
	defer release()
	_, body, err := p.Stream(ctx, member, shares.FilesPath)
	switch {
	case relayLimited(err):
		return ErrRelayLimit
	case errors.Is(err, group.ErrNotDirect), errors.Is(err, group.ErrUnreachable):
		return fmt.Errorf("%w: %w", ErrRelayOnly, err)
	case err != nil:
		return err
	}
	return body.Close()
}

// carried says why a call or a file found no way to the member. A file needs
// a direct route or a bridge across the relay, where a call also goes across
// the relay itself, so the member can answer every call and still take no
// file. The relay's limit and a relay without bridges are named plainly and
// stop the run, since no file gets through until the relay carries again or
// is updated, and the rest reads as a connection that did not get through.
//
// A bridge the relay closes under an upload loses its reason: the HTTP client
// across it reports its own write, which the closing cancelled. That is no
// stop of the run's, so it reads as a lost connection, the run asks again, and
// the relay names its limit when it refuses the next bridge.
func carried(ctx context.Context, err error) error {
	if relayLimited(err) {
		return fserrors.FatalError(ErrRelayLimit)
	}
	if errors.Is(err, group.ErrNotDirect) && noBridges.MatchString(err.Error()) {
		return fserrors.FatalError(ErrNoBridges)
	}
	if ctx.Err() == nil && errors.Is(err, group.ErrUnreachable) && errors.Is(err, context.Canceled) {
		return ErrBrokeOff
	}
	for _, lost := range []error{group.ErrNotDirect, group.ErrUnreachable, relay.ErrAway, relay.ErrCutOff} {
		if errors.Is(err, lost) {
			return fmt.Errorf("could not connect to the paired device: %w", err)
		}
	}
	return err
}

// bridgeLimitReason is how the relay words its limit when it closes a
// bridge, which is all of it that reaches this side.
const bridgeLimitReason = "carries no more for this group today"

func relayLimited(err error) bool {
	var closed websocket.CloseError
	return errors.As(err, &closed) && closed.Code == websocket.StatusPolicyViolation && strings.Contains(closed.Reason, bridgeLimitReason)
}

// noBridges is how the handshake for a bridge fails at a relay that has none:
// the address is not found or not taken, or a page comes back.
var noBridges = regexp.MustCompile(`expected handshake response status code 101 but got (?:2\d\d|404|405)\b`)

// waits are the pauses before a call that found the member busy is made
// again.
var waits = []time.Duration{200 * time.Millisecond, 500 * time.Millisecond, time.Second, 2 * time.Second, 4 * time.Second}

// again runs try until the member does not turn it away as busy, or the
// waits run out.
func again(ctx context.Context, try func() error) error {
	for i := 0; ; i++ {
		err := try()
		var r *refused
		if !errors.As(err, &r) || !busy(r.status) || i == len(waits) {
			return err
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(waits[i]):
		}
	}
}

// call makes a small call and decodes the answer into out, if any. A GET
// takes query, a POST sends body.
func (f *Fs) call(ctx context.Context, method, name string, query url.Values, body, out any) error {
	p, err := peer()
	if err != nil {
		return err
	}
	target := shares.CallPath + name
	if query != nil {
		target += "?" + query.Encode()
	}
	var raw []byte
	if body != nil {
		if raw, err = json.Marshal(body); err != nil {
			return err
		}
	}
	var answer []byte
	err = again(ctx, func() error {
		status, b, err := p.Call(ctx, f.opt.Member, method, target, raw)
		if err != nil {
			return carried(ctx, err)
		}
		answer = b
		if status < 200 || status > 299 {
			return refusal(status, b)
		}
		return nil
	})
	if err != nil || out == nil {
		return err
	}
	return json.Unmarshal(answer, out)
}

func (f *Fs) get(ctx context.Context, name, remote string, out any) error {
	return f.call(ctx, http.MethodGet, name, url.Values{"share": {f.opt.Share}, "path": {f.inShare(remote)}}, nil, out)
}

func (f *Fs) post(ctx context.Context, name string, body map[string]any, out any) error {
	body["share"] = f.opt.Share
	return f.call(ctx, http.MethodPost, name, nil, body, out)
}

func (f *Fs) stat(ctx context.Context, remote string) (shares.Entry, error) {
	var e shares.Entry
	err := f.get(ctx, "stat", remote, &e)
	return e, err
}

// filePath is where remote is streamed from and uploaded to.
func (f *Fs) filePath(remote string) string {
	parts := strings.Split(f.inShare(remote), "/")
	for i, part := range parts {
		parts[i] = url.PathEscape(part)
	}
	return shares.FilesPath + url.PathEscape(f.opt.Share) + "/" + strings.Join(parts, "/")
}

// List lists the folder dir.
func (f *Fs) List(ctx context.Context, dir string) (fs.DirEntries, error) {
	var found []shares.Entry
	if err := f.get(ctx, "list", dir, &found); err != nil {
		if notFound(err) || hasCode(err, "notDir") {
			return nil, fs.ErrorDirNotFound
		}
		return nil, err
	}
	entries := make(fs.DirEntries, 0, len(found))
	for _, e := range found {
		remote := path.Join(dir, shares.Wire.ToStandardName(e.Name))
		if e.Dir {
			entries = append(entries, fs.NewDir(remote, time.Unix(0, e.ModTime)))
			continue
		}
		entries = append(entries, f.object(remote, e))
	}
	return entries, nil
}

// NewObject finds the file remote.
func (f *Fs) NewObject(ctx context.Context, remote string) (fs.Object, error) {
	e, err := f.stat(ctx, remote)
	switch {
	case notFound(err):
		return nil, fs.ErrorObjectNotFound
	case err != nil:
		return nil, err
	case e.Dir:
		return nil, fs.ErrorIsDir
	}
	return f.object(remote, e), nil
}

// Put sends in as the file src describes.
func (f *Fs) Put(ctx context.Context, in io.Reader, src fs.ObjectInfo, options ...fs.OpenOption) (fs.Object, error) {
	o := &Object{fs: f, remote: src.Remote()}
	return o, o.Update(ctx, in, src, options...)
}

// Mkdir makes the folder dir and any folder on the way to it.
func (f *Fs) Mkdir(ctx context.Context, dir string) error {
	return f.post(ctx, "mkdir", map[string]any{"path": f.inShare(dir)}, nil)
}

// Rmdir removes the folder dir if it is empty.
func (f *Fs) Rmdir(ctx context.Context, dir string) error {
	err := f.post(ctx, "rmdir", map[string]any{"path": f.inShare(dir)}, nil)
	switch {
	case notFound(err):
		return fs.ErrorDirNotFound
	case hasCode(err, shares.NotEmpty):
		return fs.ErrorDirectoryNotEmpty
	}
	return err
}

// Move moves src, a file in the same share, to remote without copying it.
func (f *Fs) Move(ctx context.Context, src fs.Object, remote string) (fs.Object, error) {
	o, ok := src.(*Object)
	if !ok || o.fs.opt != f.opt {
		return nil, fs.ErrorCantMove
	}
	var e shares.Entry
	if err := f.post(ctx, "move", map[string]any{"from": o.fs.inShare(o.remote), "to": f.inShare(remote)}, &e); err != nil {
		return nil, err
	}
	return f.object(remote, e), nil
}

var (
	_ fs.Fs    = (*Fs)(nil)
	_ fs.Mover = (*Fs)(nil)
)
