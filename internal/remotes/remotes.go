// Package remotes manages the storage targets a job can point at.
//
// A target is an rclone remote in rclone's own configuration file, so an
// existing rclone.conf keeps working and anything set up here works from the
// rclone command line too.
package remotes

import (
	"context"
	"errors"
	"fmt"
	"sort"
	"strings"
	"sync"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/obscure"
	"github.com/unknwon/goconfig"

	"github.com/junkerderprovinz/arrowloop/internal/fsretry"
)

// secretWords catch by name the credentials rclone does not declare a password,
// such as S3's secret_access_key, and those of a backend this build lacks. A
// setting is secret when its name is or ends in one of these words, which
// leaves out access_key_id, the public half of an S3 key pair.
var secretWords = []string{"pass", "password", "secret", "key", "token", "credentials", "passphrase"}

// alwaysSecret are the ones the rule misses. key_pem is an SSH private key
// pasted inline, and its name ends in neither "key" nor anything else the rule
// looks for.
var alwaysSecret = map[string]bool{
	"key_pem":    true,
	"auth_token": true,
}

// sensitiveButShown are options rclone marks Sensitive, which it redacts from a
// config somebody shares, that only say which server, which account or which
// folder a target is. Every other Sensitive option is withheld, so a credential
// rclone adds later stays off the screen without anybody adding it here.
var sensitiveButShown = map[string]bool{
	"host": true, "url": true, "api_url": true, "namenode": true,
	"user": true, "username": true, "email": true, "apple_id": true,
	"account": true, "access_key_id": true, "client_id": true, "app_id": true,
	"drive_id": true, "root_folder_id": true,
	"tenant": true, "tenant_id": true, "tenant_domain": true, "domain": true, "user_id": true,
	"namespace": true, "compartment": true, "project_number": true, "user_project": true,
	"cloud_name": true,
}

// IsSecret reports whether a setting of a backend must never leave this
// process.
func IsSecret(backend, key string) bool {
	if option, ok := optionOf(backend, key); ok {
		return secretOption(option)
	}
	return secretName(key)
}

// secretOption is IsSecret for an option rclone describes. What rclone declares
// a password or Sensitive counts whatever its name: crypt's password2 and
// azureblob's sas_url match no word.
func secretOption(option rclonefs.Option) bool {
	if option.IsPassword || secretName(option.Name) {
		return true
	}
	return option.Sensitive && !sensitiveButShown[option.Name]
}

func secretName(key string) bool {
	if alwaysSecret[key] {
		return true
	}
	for _, word := range secretWords {
		if key == word || strings.HasSuffix(key, "_"+word) {
			return true
		}
	}
	return false
}

// Setting is one key of a remote. Value is empty and Secret is true for
// anything that must not be shown.
type Setting struct {
	Key    string `json:"key"`
	Value  string `json:"value"`
	Secret bool   `json:"secret"`
}

// Remote is one configured storage target. Name is its id, which a job's
// side writes before the colon, and Label what it is called on screen.
type Remote struct {
	Name  string `json:"name"`
	Label string `json:"label"`
	Type  string `json:"type"`

	// Provider is the product behind the target, where the saved settings name
	// one, and Mark is its logo. Both are derived; see identify.go.
	Provider string `json:"provider,omitempty"`
	Mark     string `json:"mark,omitempty"`

	Settings []Setting `json:"settings"`
}

// List returns every remote rclone knows about in the order of their labels,
// with the secrets withheld. A secret that is set still reports that it is there.
func List() []Remote {
	data := config.LoadedData()
	names := data.GetSectionList()

	out := make([]Remote, 0, len(names))
	for _, name := range names {
		// Not nil: a remote with nothing but a type would marshal its settings
		// as null and break the page.
		r := Remote{Name: name, Label: labelOf(data, name), Settings: []Setting{}}
		r.Type, _ = data.GetValue(name, "type")
		flags := map[string]string{}
		for _, key := range data.GetKeyList(name) {
			if key == "type" || key == LabelKey {
				continue
			}
			value, _ := data.GetValue(name, key)
			if flag, ok := strings.CutPrefix(key, overridePrefix); ok {
				flags[flag] = withheld(flag, value)
				continue
			}
			if IsSecret(r.Type, key) {
				r.Settings = append(r.Settings, Setting{Key: key, Secret: true, Value: placeholderFor(value)})
				continue
			}
			r.Settings = append(r.Settings, Setting{Key: key, Value: withheld(key, value)})
		}
		if len(flags) > 0 {
			r.Settings = append(r.Settings, Setting{Key: FlagsKey, Value: flagLine(flags)})
		}
		sort.Slice(r.Settings, func(i, j int) bool { return r.Settings[i].Key < r.Settings[j].Key })
		// The provider is read from the settings gathered above.
		r.Provider = ProviderFor(r)
		r.Mark = MarkFor(r)
		out = append(out, r)
	}
	sort.Slice(out, func(i, j int) bool {
		a, b := strings.ToLower(out[i].Label), strings.ToLower(out[j].Label)
		if a != b {
			return a < b
		}
		return out[i].Name < out[j].Name
	})
	return out
}

// Placeholder stands in for a secret that is set. It travels to the screen and
// back again unchanged, and coming back unchanged is what tells Save to leave
// the real value alone.
const Placeholder = "********"

// placeholderFor says whether a secret is set without saying what it is.
func placeholderFor(value string) string {
	if value == "" {
		return ""
	}
	return Placeholder
}

// editing keeps to one change of a target's settings at a time, so what a check
// writes back never lands on settings changed since it looked.
var editing sync.Mutex

// Save writes a remote, obscuring anything that needs it. A secret submitted as
// the placeholder is left as it was, so editing another field in a form does
// not overwrite the password with asterisks. The label is written only when
// settings carry one under LabelKey, and the flags only when they carry the
// line under FlagsKey.
func Save(name, backend string, settings map[string]string) error {
	if err := validName(name); err != nil {
		return err
	}
	if backend == "" {
		return fmt.Errorf("a remote needs a type, for example s3 or sftp")
	}
	if _, err := rclonefs.Find(backend); err != nil {
		return fmt.Errorf("this build does not include the %q backend: %w", backend, err)
	}
	editing.Lock()
	defer editing.Unlock()
	data := config.LoadedData()
	full, err := readForm(name, backend, settings)
	if err != nil {
		return err
	}
	if full, err = filledIn(data, name, backend, full); err != nil {
		return err
	}
	label, relabel := settings[LabelKey]
	label = strings.TrimSpace(label)
	if relabel {
		if err := checkLabel(data, name, label); err != nil {
			return err
		}
	}
	existed := data.HasSection(name)
	saved := func(k string) string { v, _ := data.GetValue(name, k); return strings.TrimSpace(v) }
	oldServer, oldPin := serverOf(saved), saved(hostKeysKey)
	key := formKey(name, backend, settings)
	if was, _ := data.GetValue(name, "type"); existed && was != backend {
		for _, k := range data.GetKeyList(name) {
			if IsSecret(was, k) {
				data.DeleteKey(name, k)
			}
		}
	}
	data.SetValue(name, "type", backend)
	if relabel {
		setLabel(data, name, label)
	}
	if _, reflag := settings[FlagsKey]; reflag {
		dropFlags(data, name)
	}

	for key, value := range full {
		if key == "type" || key == LabelKey {
			continue
		}
		// Withholding and obscuring are separate questions: a value is obscured
		// only if rclone unobscures it on reading. S3's secret_access_key is
		// withheld but stored plain. See obscuring.go.
		if IsSecret(backend, key) {
			if value == Placeholder {
				continue // came back untouched from the screen, so leave it be
			}
			if value == "" {
				data.DeleteKey(name, key)
				continue
			}
			if needsObscure(backend, key) {
				hidden, err := obscure.Obscure(value)
				if err != nil {
					return fmt.Errorf("obscure %s: %w", key, err)
				}
				data.SetValue(name, key, hidden)
				continue
			}
			data.SetValue(name, key, value)
			continue
		}
		if value == "" && !strings.HasPrefix(key, overridePrefix) {
			data.DeleteKey(name, key)
			continue
		}
		data.SetValue(name, key, value)
	}
	// What a test of this form learned outlasts what the form holds: the
	// token typed into it may be spent by now.
	setRaw(data, name, tried.recall(key))
	dropUsedCode(data, name, backend)
	server := serverOf(saved)
	if backend == "sftp" {
		// A pin the form carried along belongs to the server it named before.
		carried := server != oldServer && saved(hostKeysKey) == oldPin
		if carried || !checksHostKey(saved) {
			setRaw(data, name, tried.recall(server))
		}
	}

	if err := saveConfig(data); err != nil {
		if !existed {
			data.DeleteSection(name)
		}
		return fmt.Errorf("write rclone's configuration: %w", err)
	}
	tried.forget(key)
	tried.forget(server)
	tried.forgetTarget(name)
	return nil
}

// ErrExists is what Create answers for a name that is already a remote.
var ErrExists = errors.New("a target by this name already exists")

// Create writes a new remote like Save but refuses a name already in use, which
// Save would merge into, keeping the old remote's keys beside the new ones.
func Create(name, backend string, settings map[string]string) error {
	if config.LoadedData().HasSection(name) {
		return fmt.Errorf("%w: %s", ErrExists, name)
	}
	return Save(name, backend, settings)
}

// Delete removes a remote.
func Delete(name string) error {
	editing.Lock()
	defer editing.Unlock()
	data := config.LoadedData()
	if !data.HasSection(name) {
		return noTarget(name)
	}
	if err := checkEdit(func(conf *goconfig.ConfigFile) { conf.DeleteSection(name) }); err != nil {
		return err
	}
	data.DeleteSection(name)
	if err := saveConfig(data); err != nil {
		return fmt.Errorf("write rclone's configuration: %w", err)
	}
	tried.forgetTarget(name)
	return nil
}

// noTarget is the answer for a name no saved target has. rclone takes
// parameters after a name, so a name that is not looked up first could send a
// target's login elsewhere.
func noTarget(name string) error { return fmt.Errorf("no remote called %q", name) }

// saveConfig writes rclone's configuration file. rclone moves the old file
// onto an empty placeholder it has only just closed, and on a network share
// the virus scanner still holds that placeholder for a moment, so Windows
// refuses the move. rclone retries its own saves as well.
func saveConfig(data config.Storage) error {
	return fsretry.Do(data.Save)
}

// Check opens a remote and lists it, which is the only way to know whether the
// settings are right.
func Check(ctx context.Context, name string) error {
	// rclone has no deadline here and the operating system's is minutes long,
	// so an address the device cannot route to would leave the check hanging.
	ctx, stop := context.WithTimeout(ctx, CheckWait)
	defer stop()
	_, err := inTime(ctx, func() (struct{}, error) { return struct{}{}, check(ctx, name) })
	return err
}

func check(ctx context.Context, name string) error {
	data := config.LoadedData()
	if !data.HasSection(name) {
		return noTarget(name)
	}
	backend, _ := data.GetValue(name, "type")
	folder := checkedFolder(backend, func(key string) string { v, _ := data.GetValue(name, key); return v })
	f, err := rclonefs.NewFs(ctx, Join(name, folder))
	if err != nil {
		return checkErr(ctx, err)
	}
	defer release(ctx, f)
	return listRoot(ctx, f, backend, folder)
}

// release logs out of a target opened for one look. rclone keeps a login to an
// FTP server for a minute in case it is wanted again, and the server counts it
// against the few it allows.
func release(ctx context.Context, f rclonefs.Fs) {
	if shut := f.Features().Shutdown; shut != nil {
		_ = shut(ctx)
	}
}

// BucketKey is the setting that names the one bucket an S3 target opens. rclone
// has no such option and ignores it; it is kept in the target's section so the
// target stays whole in rclone.conf.
const BucketKey = "bucket"

// Root is the folder a target opens at: the bucket it names, or its top.
func Root(name string) string {
	data := config.LoadedData()
	if backend, _ := data.GetValue(name, "type"); backend != "s3" {
		return ""
	}
	bucket, _ := data.GetValue(name, BucketKey)
	return strings.Trim(bucket, "/")
}

// shareKey is the setting of an SMB target that names a share to check. The
// top of an SMB server lists its shares, and some servers refuse to.
const shareKey = "share"

// checkedFolder is the folder a check opens, from the settings get reads: the
// bucket an S3 target names, the share an SMB target names, or the top.
func checkedFolder(backend string, get func(string) string) string {
	switch backend {
	case "s3":
		return strings.Trim(get(BucketKey), "/")
	case "smb":
		return strings.Trim(strings.TrimSpace(get(shareKey)), "/")
	}
	return ""
}

// CheckWait is how long a target gets to answer before it counts as
// unreachable: long enough for a slow cloud on a bad connection to list.
const CheckWait = 30 * time.Second

// inTime runs work and gives up once ctx is done, since rclone keeps dialling
// an SFTP server that never answers long past the context's deadline.
func inTime[T any](ctx context.Context, work func() (T, error)) (T, error) {
	type result struct {
		value T
		err   error
	}
	done := make(chan result, 1)
	go func() {
		value, err := work()
		done <- result{value, err}
	}()
	select {
	case r := <-done:
		return r.value, r.err
	case <-ctx.Done():
		var zero T
		return zero, checkErr(ctx, ctx.Err())
	}
}

// checkErr says when the deadline stopped the check, since rclone's
// wording for a cancelled request reads like an internal fault.
func checkErr(ctx context.Context, err error) error {
	if errors.Is(ctx.Err(), context.DeadlineExceeded) {
		return fmt.Errorf("no answer within %s: %w", CheckWait, err)
	}
	// rclone's words for it name a command line flag.
	if strings.Contains(err.Error(), "host key mismatch") {
		return fmt.Errorf("the server shows another host key than the one saved for this target, so it was not trusted. "+
			"If the server was reinstalled or its key renewed, empty host_keys in the target's settings and test it again; "+
			"otherwise someone may be listening in between: %w", err)
	}
	return err
}

// Usage is how full a target is, as far as the target is willing to say. The
// fields are pointers because unknown is common and is not zero: S3 has no
// quota to report, while a full disk reports Free as a real zero.
type Usage struct {
	// Supported is false when the backend cannot answer at all, as with most
	// bucket stores and a plain SFTP login.
	Supported bool   `json:"supported"`
	Total     *int64 `json:"total,omitempty"`
	Used      *int64 `json:"used,omitempty"`
	Free      *int64 `json:"free,omitempty"`
	Trashed   *int64 `json:"trashed,omitempty"`
	Other     *int64 `json:"other,omitempty"`
}

// About asks a target how much room is left on it. A backend that cannot say
// is not an error: it returns a Usage with Supported false.
func About(ctx context.Context, name string) (Usage, error) {
	// An address the device cannot route to hangs rather than refusing, for
	// minutes on Android.
	ctx, done := context.WithTimeout(ctx, CheckWait)
	defer done()
	return inTime(ctx, func() (Usage, error) { return about(ctx, name) })
}

func about(ctx context.Context, name string) (Usage, error) {
	if !config.LoadedData().HasSection(name) {
		return Usage{}, noTarget(name)
	}
	f, err := rclonefs.NewFs(ctx, name+":")
	if err != nil {
		return Usage{}, err
	}
	defer release(ctx, f)
	ask := f.Features().About
	if ask == nil {
		return Usage{}, nil
	}
	got, err := ask(ctx)
	if err != nil {
		return Usage{}, err
	}
	if got == nil {
		return Usage{}, nil
	}
	backend, _ := config.LoadedData().GetValue(name, "type")
	return usageOf(backend, got), nil
}

// usageOf drops the zeros that mean unknown: a total of zero, and zero in use
// from a WebDAV server without a quota, since Nextcloud reports a home folder
// it has not counted as empty and leaves mounted storage out.
func usageOf(backend string, got *rclonefs.Usage) Usage {
	u := Usage{Total: got.Total, Used: got.Used, Free: got.Free, Trashed: got.Trashed, Other: got.Other}
	zero := func(v *int64) bool { return v != nil && *v == 0 }
	if zero(u.Total) {
		u.Total = nil
		if zero(u.Free) {
			u.Free = nil
		}
	}
	if backend == "webdav" && u.Total == nil && zero(u.Used) {
		u.Used = nil
	}
	u.Supported = u.Total != nil || u.Used != nil || u.Free != nil || u.Trashed != nil || u.Other != nil
	return u
}

// isEmptyTarget reports whether an error only means the target does not exist
// yet, which is fine for a remote that was just set up. A WebDAV or HTTP
// remote's root is the address itself, so there it means a wrong address.
func isEmptyTarget(backend string, err error) bool {
	if backend == "webdav" || backend == "http" {
		return false
	}
	return err == rclonefs.ErrorDirNotFound || err == rclonefs.ErrorObjectNotFound
}

// listRoot lists a remote's root once, which proves the credentials and the
// address. A bucket or share the target names has to exist, unlike a folder.
func listRoot(ctx context.Context, f rclonefs.Fs, backend, folder string) error {
	_, err := f.List(ctx, "")
	if folder != "" && errors.Is(err, rclonefs.ErrorDirNotFound) {
		what := "bucket"
		if backend == "smb" {
			what = "share"
		}
		return fmt.Errorf("the login works, but there is no %s %s: %w", what, folder, err)
	}
	if err == nil || isEmptyTarget(backend, err) {
		return nil
	}
	if errors.Is(err, rclonefs.ErrorDirNotFound) {
		err = fmt.Errorf("the login works, but there is nothing at this address: %w", err)
	}
	return checkErr(ctx, err)
}

// validName keeps a remote name to what rclone itself will accept, and refuses
// the characters that would let a name change the meaning of a remote string.
func validName(name string) error {
	if name == "" {
		return fmt.Errorf("a remote needs a name")
	}
	if strings.ContainsAny(name, ":/\\,\"' \t") {
		return fmt.Errorf("a remote name cannot contain spaces, quotes, commas, slashes or colons: %q", name)
	}
	return nil
}
