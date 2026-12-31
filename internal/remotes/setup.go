package remotes

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"net/netip"
	"sort"
	"strings"
	"sync"
	"time"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config/configmap"
)

// Question is a choice rclone's own setup of a backend leaves to the person
// setting it up, such as which of several drives a sign-in opens. A question
// without choices, such as a two-factor code, is answered by typing. The
// answer goes back as the setting Name.
type Question struct {
	Name    string    `json:"name"`
	Choices []Example `json:"choices"`
}

// setupStep is the part of rclone's interactive setup that a form cannot
// replace with fields, for one backend.
type setupStep struct {
	// due says whether the settings still need the step.
	due func(settings map[string]string) bool
	// answers are the questions answered without asking.
	answers map[string]string
	// asked maps a question of the setup to the setting that answers it. That
	// setting stays out of what the setup starts from, since the setup writes
	// its own value under the name.
	asked map[string]string
}

// typedIn is a value typed into the form rather than one kept from a saved
// target, which comes back as the placeholder and has had its setup.
func typedIn(value string) bool {
	value = strings.TrimSpace(value)
	return value != "" && value != Placeholder
}

var setupSteps = map[string]setupStep{
	// Jottacloud signs in with a personal login token from its security page,
	// which only its setup trades for an OAuth token and the client it
	// belongs to. The login token works once. Its setup then asks which
	// device and mountpoint to use: Archive, Sync or a computer's backup.
	"jottacloud": {
		due: func(s map[string]string) bool {
			return typedIn(s["token"]) && !strings.HasPrefix(strings.TrimSpace(s["token"]), "{")
		},
		answers: map[string]string{"config_type": "standard", "config_non_standard": "true"},
		asked:   map[string]string{"config_login_token": "token"},
	},
	// OneDrive needs the drive a token opens, which only the setup looks up.
	"onedrive": {
		due: func(s map[string]string) bool {
			return typedIn(s["token"]) && (s["drive_id"] == "" || s["drive_type"] == "")
		},
		answers: map[string]string{"config_refresh_token": "false", "config_type": "onedrive", "config_drive_ok": "true"},
	},
	// Zoho WorkDrive needs the workspace to work in.
	"zoho": {
		due:     func(s map[string]string) bool { return typedIn(s["token"]) && s["root_folder_id"] == "" },
		answers: map[string]string{"config_refresh_token": "false"},
	},
	// Internxt hands out the mnemonic that decrypts the files, and a token,
	// only to a sign-in through its setup, which asks for a two-factor code
	// where the account has one. A saved password left alone keeps the
	// sign-in it had.
	"internxt": {
		due: func(s map[string]string) bool { return typedIn(s["pass"]) },
	},
}

// findBackend is where Setup looks up a backend's setup, so a test can walk
// one without the network.
var findBackend = rclonefs.Find

// setupName is the remote name rclone's setup is told it configures. Nothing
// is written under it: the setup runs on a map.
const setupName = "arrowloop-setup"

// AsksServer reports whether Setup goes online for these settings.
func AsksServer(backend string, settings map[string]string) bool {
	out := maps.Clone(settings)
	unpackAuthorize(out)
	if backend == "s3" {
		tidyS3(out)
		return lacksRegion(out)
	}
	if asksForID(backend, out) || asksForPath(backend, out) {
		return true
	}
	step, ok := setupSteps[backend]
	if !ok || !step.due(out) {
		return false
	}
	_, done := setups.recall(setupKey(backend, settings))
	return !done
}

// Setup readies a target's settings the way rclone config would: it unpacks
// what `rclone authorize` printed with a config blob and runs the part of the
// backend's own setup the settings still need. Answers to an earlier Question
// come in as settings named after it and do not come out. Where the setup
// needs a choice with more than one way to go, or something only the person
// can type, such as a two-factor code, it returns that as a Question.
func Setup(ctx context.Context, backend string, settings map[string]string) (map[string]string, *Question, error) {
	out := make(map[string]string, len(settings))
	picked := map[string]string{}
	for k, v := range settings {
		if _, isOption := optionOf(backend, k); !isOption && strings.HasPrefix(k, "config_") {
			picked[k] = v
			continue
		}
		out[k] = v
	}
	unpackAuthorize(out)
	trimNames(out)
	bracketIPv6(backend, out)
	if backend == "s3" {
		tidyS3(out)
		awsRegion(ctx, out)
	}
	user := out["user"]
	online := ctx.Value(offlineKey{}) == nil
	if online && asksForID(backend, out) {
		if id := accountID(ctx, out); id != "" {
			user = id
		}
	}
	completeFor(backend, out, user)
	if online && asksForPath(backend, out) {
		findPath(ctx, out)
	}

	step, ok := setupSteps[backend]
	if !ok || !step.due(out) {
		return out, nil, nil
	}
	key := setupKey(backend, settings)
	if done, ok := setups.recall(key); ok {
		return done, nil, nil
	}
	info, err := findBackend(backend)
	if err != nil {
		return nil, nil, fmt.Errorf("this build does not include the %q backend: %w", backend, err)
	}

	choices := configmap.Simple{}
	maps.Copy(choices, step.answers)
	m := configmap.Simple{}
	for k, v := range out {
		m[k] = forConnection(backend, k, v)
	}
	for question, setting := range step.asked {
		choices[question] = out[setting]
		delete(m, setting)
	}

	ctx, stop := context.WithTimeout(ctx, CheckWait)
	defer stop()
	in := rclonefs.ConfigIn{}
	// A setup that spent the form's input before its first question goes on
	// from that question, since the input cannot be spent twice.
	base, spends := setupKey(backend, out), len(step.asked) > 0
	from, held := paused.recall(base)
	held = held && spends
	if held {
		answer, ok := pick(from.question, picked)
		if !ok {
			return nil, from.question, nil
		}
		m = maps.Clone(from.m)
		in = rclonefs.ConfigIn{State: from.state, Result: answer}
	}
	// A choice with one way to go is taken, so a person with one drive is
	// never asked which.
	for range 8 {
		next, err := rclonefs.BackendConfig(ctx, setupName, m, info, choices, in)
		if err != nil {
			return nil, nil, checkErr(ctx, err)
		}
		switch {
		case next == nil || next.State == "":
			done := learned(backend, m)
			setups.keep(key, done)
			return done, nil, nil
		case next.Error != "":
			return nil, nil, errors.New(firstLine(next.Error))
		case next.Option == nil:
			return nil, nil, fmt.Errorf("rclone's setup of %s stopped at %q", backend, next.State)
		case len(next.Option.Examples) == 1:
			in = rclonefs.ConfigIn{State: next.State, Result: next.Option.Examples[0].Value}
		default:
			q := questionOf(next.Option)
			if spends && !held {
				paused.keep(base, pause{m: maps.Clone(m), state: next.State, question: q})
				held = true
			}
			if answer, ok := pick(q, picked); ok {
				in = rclonefs.ConfigIn{State: next.State, Result: answer}
				continue
			}
			return nil, q, nil
		}
	}
	return nil, nil, fmt.Errorf("rclone's setup of %s kept asking", backend)
}

func questionOf(o *rclonefs.Option) *Question {
	// Empty rather than nil, so the page reads no choices as a field.
	q := &Question{Name: o.Name, Choices: []Example{}}
	for _, e := range o.Examples {
		q.Choices = append(q.Choices, Example{Value: e.Value, Help: firstLine(e.Help)})
	}
	return q
}

// pick is the form's answer to q. A choice counts only if it was offered:
// Jottacloud makes a new device or mountpoint out of a name it does not know.
func pick(q *Question, picked map[string]string) (string, bool) {
	answer := picked[q.Name]
	if answer == "" {
		return "", false
	}
	if len(q.Choices) == 0 {
		return answer, true
	}
	for _, c := range q.Choices {
		if c.Value == answer {
			return answer, true
		}
	}
	return "", false
}

// learned is what the setup left in m, as a form would type it. Its own
// inputs, named config_ by rclone's convention, are no settings.
func learned(backend string, m configmap.Simple) map[string]string {
	out := make(map[string]string, len(m))
	for k, v := range m {
		if _, isOption := optionOf(backend, k); !isOption && strings.HasPrefix(k, "config_") {
			continue
		}
		out[k] = typedForm(backend, k, v)
	}
	return out
}

// unpackAuthorize replaces a token that holds what `rclone authorize` prints
// when it is given a config blob with the settings the blob carries: ShareFile
// puts its address there and Zoho its region. A setting the form already has
// wins over the blob's, the token aside.
func unpackAuthorize(settings map[string]string) {
	raw := strings.TrimSpace(settings["token"])
	if raw == "" || raw == Placeholder || strings.HasPrefix(raw, "{") {
		return
	}
	blob := configmap.Simple{}
	if blob.Decode(raw) != nil || blob["token"] == "" {
		return
	}
	for k, v := range blob {
		if k == "token" || strings.TrimSpace(settings[k]) == "" {
			settings[k] = v
		}
	}
}

// setupKey names one set of settings without holding its secrets.
func setupKey(backend string, settings map[string]string) string {
	keys := make([]string, 0, len(settings))
	for k, v := range settings {
		if v != "" {
			keys = append(keys, k)
		}
	}
	sort.Strings(keys)
	h := sha256.New()
	fmt.Fprintf(h, "%s\x00", backend)
	for _, k := range keys {
		fmt.Fprintf(h, "%s=%s\x00", k, settings[k])
	}
	return hex.EncodeToString(h.Sum(nil))
}

// setups remembers what a setup found for a while, so the save after a test
// gets the same result. Jottacloud's login token cannot be traded twice.
var setups = &setupMemory{done: map[string]remembered{}}

const setupKept = 30 * time.Minute

type remembered struct {
	settings map[string]string
	at       time.Time
}

type setupMemory struct {
	mu   sync.Mutex
	done map[string]remembered
}

func (s *setupMemory) recall(key string) (map[string]string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	r, ok := s.done[key]
	if !ok || time.Since(r.at) > setupKept {
		return nil, false
	}
	return maps.Clone(r.settings), true
}

func (s *setupMemory) keep(key string, settings map[string]string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, r := range s.done {
		if time.Since(r.at) > setupKept {
			delete(s.done, k)
		}
	}
	s.done[key] = remembered{settings: maps.Clone(settings), at: time.Now()}
}

// trimNames drops the spaces a phone keyboard leaves after a word from the
// settings that name a server or an account, which no server takes with them.
// Passwords keep every character.
func trimNames(settings map[string]string) {
	for _, k := range []string{"host", "port", "user", "domain"} {
		if v, ok := settings[k]; ok {
			settings[k] = strings.TrimSpace(v)
		}
	}
}

// bracketIPv6 writes an IPv6 host the way a URL does. rclone's sftp, smb and
// ftp backends join host and port with a colon, and Go cannot dial a bare
// address such as a Yggdrasil one joined that way.
func bracketIPv6(backend string, settings map[string]string) {
	if backend != "sftp" && backend != "smb" && backend != "ftp" {
		return
	}
	host := strings.TrimSpace(settings["host"])
	if addr, err := netip.ParseAddr(host); err == nil && addr.Is6() {
		settings["host"] = "[" + host + "]"
	}
}

// paused holds setups that stopped at their first question after spending
// the form's input, by the form without its answers.
var paused = &pauseMemory{at: map[string]pause{}}

type pause struct {
	m        configmap.Simple
	state    string
	question *Question
	since    time.Time
}

type pauseMemory struct {
	mu sync.Mutex
	at map[string]pause
}

func (p *pauseMemory) recall(key string) (pause, bool) {
	p.mu.Lock()
	defer p.mu.Unlock()
	got, ok := p.at[key]
	if !ok || time.Since(got.since) > setupKept {
		return pause{}, false
	}
	return got, true
}

func (p *pauseMemory) keep(key string, at pause) {
	p.mu.Lock()
	defer p.mu.Unlock()
	for k, old := range p.at {
		if time.Since(old.since) > setupKept {
			delete(p.at, k)
		}
	}
	at.since = time.Now()
	p.at[key] = at
}
