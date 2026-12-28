package remotes

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"maps"
	"net"
	"slices"
	"strings"
	"sync"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
)

// Try checks a target's form before it is saved: the settings as the form
// holds them after rclone's own setup, with the secrets it withheld filled in
// from the saved target called name. What rclone writes back while it connects, a refreshed token or
// the session a two-factor code opened, cannot be had a second time: Box and
// Jottacloud void the token a refresh used, and a code works once. So it goes
// to the saved target the form edits, and the Save of the same form keeps it.
// An SFTP server's host key is pinned the same way, and returned so the
// person can compare it with the one the provider publishes.
func Try(ctx context.Context, name, backend string, form map[string]string) (Tried, error) {
	// Checked before the setup, which may spend a login token that works once.
	if _, err := readForm(name, backend, form); err != nil {
		return Tried{}, err
	}
	// Save receives the form, flag line and all, after the same setup, which
	// it remembers, so the two name the form alike.
	set, question, err := Setup(ctx, backend, form)
	if err != nil || question != nil {
		return Tried{Question: question}, err
	}
	key := formKey(name, backend, set)
	// Once more, since the setup takes settings out of what was pasted as a
	// token.
	if set, err = readForm(name, backend, set); err != nil {
		return Tried{}, err
	}
	settings := map[string]string{}
	maps.Copy(settings, WithSavedSecrets(name, backend, set))
	for k, v := range settings {
		if !IsSecret(backend, k) && strings.Contains(v, Placeholder) {
			return Tried{}, typeInFull(k)
		}
	}
	for k, v := range tried.recall(key) {
		settings[k] = typedForm(backend, k, v)
	}

	var shown *HostKey
	learned := map[string]string{}
	if backend == "sftp" {
		pinned, read, err := pinTry(ctx, name, settings)
		if err != nil {
			return Tried{}, err
		}
		shown = pinned
		if read {
			learned[hostKeysKey] = pinned.Pin
			server := serverOf(func(k string) string { return strings.TrimSpace(settings[k]) })
			tried.keep(server, map[string]string{hostKeysKey: pinned.Pin})
		}
	}

	wrote, err := checkSettings(ctx, backend, settings)
	maps.Copy(learned, wrote)
	if len(learned) > 0 {
		if carryBack(name, backend, set, learned) {
			// The target renews its own sign-in from here on, and an older one
			// kept beside it would undo that at the next save.
			maps.DeleteFunc(learned, func(k, _ string) bool { return IsSecret(backend, k) })
		}
		tried.keep(key, learned)
	}
	return Tried{HostKey: shown}, err
}

// Tried is what a test found besides whether the target answers.
type Tried struct {
	// HostKey is the key an SFTP server was held to.
	HostKey *HostKey
	// Question is a choice rclone's setup leaves open. The target is checked
	// once it is answered.
	Question *Question
}

// pinTry pins sftp settings that do not say how to check the server to the
// key it shows now, and returns the key the check will hold the server to.
// read says the key was read rather than pinned already. A pin belongs to the
// server it was read from, so a form that names another host or port than
// the saved target is pinned afresh.
func pinTry(ctx context.Context, name string, settings map[string]string) (key *HostKey, read bool, err error) {
	data := config.LoadedData()
	saved := func(k string) string { v, _ := data.GetValue(name, k); return v }
	if name != "" && data.HasSection(name) && settings[hostKeysKey] == saved(hostKeysKey) &&
		(settings["host"] != saved("host") || settings["port"] != saved("port")) {
		delete(settings, hostKeysKey)
	}

	get := func(k string) string { return strings.TrimSpace(settings[k]) }
	if pins := get(hostKeysKey); pins != "" {
		if got, ok := pinnedKey(pins); ok {
			return &got, false, nil
		}
		return nil, false, nil
	}
	if checksHostKey(get) || get("host") == "" {
		return nil, false, nil
	}
	got, err := readHostKey(ctx, get)
	if err != nil {
		return nil, false, err
	}
	settings[hostKeysKey] = got.Pin
	return &got, true, nil
}

// carryBack writes what a check learned into the saved target the form edits,
// where the form used the target's own sign-in rather than one typed in. A
// form somebody cancels then still leaves the target with a token that works.
// It reports whether it did.
func carryBack(name, backend string, form, learned map[string]string) bool {
	editing.Lock()
	defer editing.Unlock()
	data := config.LoadedData()
	if name == "" || !data.HasSection(name) {
		return false
	}
	form = untouched(data, name, form)
	if stored, _ := data.GetValue(name, "type"); stored != backend || !sameTarget(data, name, backend, form) {
		return false
	}
	for k := range learned {
		if typed := form[k]; typed != "" && typed != Placeholder {
			return false
		}
	}
	setRaw(data, name, learned)
	dropUsedCode(data, name, backend)
	_ = saveConfig(data)
	return true
}

// setRaw writes values as rclone wrote them, so nothing is obscured twice. An
// empty value is one rclone cleared.
func setRaw(data config.Storage, name string, values map[string]string) {
	for k, v := range values {
		if v == "" {
			data.DeleteKey(name, k)
			continue
		}
		data.SetValue(name, k, v)
	}
}

// oneTimeCode is the setting Mega and Proton Drive take a two-factor code in,
// and sessionKey the one that holds the session the code opened. Seafile has
// a setting of the same name that only says two-factor sign-in is on.
const oneTimeCode = "2fa"

var sessionKey = map[string]string{"mega": "session_id", "protondrive": "client_uid"}

// dropUsedCode removes a two-factor code once the session it opened is kept:
// it worked once, and a connection that sent it again would be refused.
func dropUsedCode(data config.Storage, name, backend string) {
	session, coded := sessionKey[backend]
	if !coded {
		return
	}
	if v, _ := data.GetValue(name, session); v != "" {
		data.DeleteKey(name, oneTimeCode)
	}
}

// checking keeps checks to one at a time, since rclone addresses what it
// writes back for a connection string by the backend's name alone.
var checking sync.Mutex

// writeBack catches what rclone saves for the connection string under check.
// rclone drops such a value rather than keep it, so a token it refreshed
// there would be lost with the old one already voided.
var writeBack struct {
	mu      sync.Mutex
	section string
	values  map[string]string
}

var listening sync.Once

// listen routes rclone's saves for the connection string under check to
// writeBack. Every other save goes to the config file. rclone only saves for a
// section the config file has, so the section under check is reported as one.
func listen() {
	save := rclonefs.ConfigFileSet
	rclonefs.ConfigFileSet = func(section, key, value string) error {
		writeBack.mu.Lock()
		caught := writeBack.values != nil && section == writeBack.section
		if caught {
			writeBack.values[key] = value
		}
		writeBack.mu.Unlock()
		if caught {
			return nil
		}
		return save(section, key, value)
	}
	has := rclonefs.ConfigFileHasSection
	rclonefs.ConfigFileHasSection = func(section string) bool {
		writeBack.mu.Lock()
		caught := writeBack.values != nil && section == writeBack.section
		writeBack.mu.Unlock()
		return caught || has(section)
	}
}

// catch starts or ends catching rclone's saves for section, and returns what
// was caught.
func catch(section string, on bool) map[string]string {
	writeBack.mu.Lock()
	defer writeBack.mu.Unlock()
	caught := writeBack.values
	writeBack.section, writeBack.values = section, nil
	if on {
		writeBack.values = map[string]string{}
	}
	return caught
}

// checkSettings reports whether a target built from settings that have not
// been saved answers, and returns what rclone wrote back while reaching it. It
// goes through an inline connection string, so no remote holding real
// credentials is written.
func checkSettings(ctx context.Context, backend string, settings map[string]string) (map[string]string, error) {
	if backend == "" {
		return nil, fmt.Errorf("a remote needs a type, for example s3 or sftp")
	}
	if _, err := rclonefs.Find(backend); err != nil {
		return nil, fmt.Errorf("this build does not include the %q backend: %w", backend, err)
	}

	listening.Do(listen)
	checking.Lock()
	defer checking.Unlock()
	catch(":"+backend, true)

	ctx, stop := context.WithTimeout(ctx, CheckWait)
	defer stop()

	if tokenBackends[backend] {
		settings = renewNow(settings)
	}
	folder := checkedFolder(backend, func(key string) string { return settings[key] })
	f, err := rclonefs.NewFs(ctx, connectionString(backend, settings)+folder)
	if err == nil {
		err = listRoot(ctx, f, backend, folder)
		release(ctx, f)
	} else {
		err = checkErr(ctx, err)
	}
	return catch("", false), err
}

// renewNow marks a token as run out, so the check asks the provider for a new
// one. A client the provider will not renew with passes every check until the
// token's hour is up, and the first run after it fails. A token without a
// refresh token, or one that never runs out, is left as it is.
func renewNow(settings map[string]string) map[string]string {
	var token map[string]any
	if json.Unmarshal([]byte(settings["token"]), &token) != nil {
		return settings
	}
	if refresh, _ := token["refresh_token"].(string); refresh == "" {
		return settings
	}
	expiry, _ := token["expiry"].(string)
	if at, err := time.Parse(time.RFC3339Nano, expiry); err != nil || at.IsZero() {
		return settings
	}
	token["expiry"] = time.Unix(0, 0).UTC().Format(time.RFC3339)
	raw, _ := json.Marshal(token)
	out := maps.Clone(settings)
	out["token"] = string(raw)
	return out
}

// formKey names a form by the saved target it edits, its backend and the
// settings it holds. Try and Save receive the same form, empty fields aside,
// and Save the name of a target it adds with it, which Try does not know.
func formKey(name, backend string, form map[string]string) string {
	if !config.LoadedData().HasSection(name) {
		name = ""
	}
	h := sha256.New()
	fmt.Fprintf(h, "%q", backend)
	for _, k := range slices.Sorted(maps.Keys(form)) {
		if k == "type" || k == LabelKey || form[k] == "" {
			continue
		}
		fmt.Fprintf(h, "\x00%q=%q", k, form[k])
	}
	return formsOf(name) + hex.EncodeToString(h.Sum(nil))
}

// serverOf names the server of an sftp target, whatever else its settings say.
// The key somebody compared belongs to it, also once a password is corrected.
func serverOf(get func(string) string) string {
	return "sftp " + net.JoinHostPort(strings.Trim(get("host"), "[]"), cmp.Or(get("port"), "22"))
}

// formsOf is what formKey starts with for every form of the target called name.
func formsOf(name string) string { return name + "\x00" }

// learnedSignIns keeps what checks of a form learned until the form is saved.
type learnedSignIns struct {
	mu   sync.Mutex
	byID map[string]learnedSignIn
}

type learnedSignIn struct {
	values map[string]string
	at     time.Time
}

const (
	// keepSignIn is how long a form may stay open between its test and its
	// save.
	keepSignIn = 6 * time.Hour
	// keptSignIns bounds the forms remembered at once.
	keptSignIns = 32
)

var tried learnedSignIns

func (l *learnedSignIns) recall(key string) map[string]string {
	l.mu.Lock()
	defer l.mu.Unlock()
	got, ok := l.byID[key]
	if !ok || time.Since(got.at) > keepSignIn {
		return nil
	}
	return maps.Clone(got.values)
}

func (l *learnedSignIns) keep(key string, values map[string]string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.byID == nil {
		l.byID = map[string]learnedSignIn{}
	}
	merged := l.byID[key].values
	if merged == nil {
		merged = map[string]string{}
	}
	maps.Copy(merged, values)
	l.byID[key] = learnedSignIn{values: merged, at: time.Now()}

	for len(l.byID) > keptSignIns {
		oldest := ""
		for k, v := range l.byID {
			if oldest == "" || v.at.Before(l.byID[oldest].at) {
				oldest = k
			}
		}
		delete(l.byID, oldest)
	}
}

func (l *learnedSignIns) forget(key string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	delete(l.byID, key)
}

// forgetTarget drops what checks of the saved target called name learned.
func (l *learnedSignIns) forgetTarget(name string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	maps.DeleteFunc(l.byID, func(key string, _ learnedSignIn) bool { return strings.HasPrefix(key, formsOf(name)) })
}
