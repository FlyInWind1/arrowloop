package remotes

import (
	"errors"
	"fmt"
	"regexp"
	"slices"
	"strings"
	"unicode"

	"github.com/rclone/rclone/fs/config"
)

// settingName is what a setting can be called. Anything else could end the
// name inside a connection string or a line of rclone.conf and start another
// setting there.
var settingName = regexp.MustCompile(`^[A-Za-z0-9_.-]+$`)

const globalPrefix = "global."

// readForm turns a form for the target called name into the keys rclone reads,
// its flag line included, and refuses what a form cannot set. What the target
// holds already passes, whoever wrote it into rclone.conf.
func readForm(name, backend string, form map[string]string) (map[string]string, error) {
	data := config.LoadedData()
	unchanged := func(key, value string) bool {
		stored, ok := data.GetValue(name, key)
		return ok && (value == stored || value == withheld(key, stored))
	}
	for key, value := range form {
		if (strings.HasPrefix(key, overridePrefix) || strings.HasPrefix(key, globalPrefix)) && !unchanged(key, value) {
			return nil, fmt.Errorf("%s cannot be set here, rclone's flags go into their own field", key)
		}
	}
	full, err := withFlags(form)
	if err != nil {
		return nil, err
	}
	for key, value := range full {
		if unchanged(key, value) {
			continue
		}
		if !settingName.MatchString(key) {
			return nil, fmt.Errorf("%q cannot be the name of a setting", key)
		}
		if !needsObscure(backend, key) && strings.ContainsFunc(strings.TrimSpace(value), breaksLine) {
			return nil, fmt.Errorf("%s holds a line break or another control character, which rclone's configuration cannot keep", key)
		}
	}
	return full, checkCommands(name, full)
}

func breaksLine(r rune) bool { return unicode.IsControl(r) && r != '\t' }

// ErrTypeAgain is a change from another device to a target that would go on
// using a login only this instance holds.
var ErrTypeAgain = errors.New("this target is being changed from another device, which cannot take over a saved login. Type it again, or make the change on the instance itself")

// CheckFromAfar refuses a form another device sends for the target called name
// when it changes the target and keeps a login saved in it, or wraps a saved
// target with other settings than its own. Whoever sits at that device could
// otherwise send a login they never see to a server of their choice.
func CheckFromAfar(name, backend string, form map[string]string) error {
	full, err := withFlags(form)
	if err != nil {
		return err
	}
	data := config.LoadedData()
	for _, key := range []string{"remote", "upstreams"} {
		if changesTarget(data, full[key]) {
			return fmt.Errorf("%s changes the settings of a saved target, and only the instance itself can do that", key)
		}
	}
	if !data.HasSection(name) {
		return nil
	}
	stored, _ := data.GetValue(name, "type")
	if stored == backend && sameTarget(data, name, backend, untouched(data, name, full)) {
		return nil
	}
	for _, key := range data.GetKeyList(name) {
		if value, given := full[key]; given && !strings.Contains(value, Placeholder) {
			continue
		}
		value, _ := data.GetValue(name, key)
		if value != "" && (IsSecret(stored, key) || IsSecret(backend, key) || withheld(key, value) != value) {
			return fmt.Errorf("%s: %w", key, ErrTypeAgain)
		}
	}
	return nil
}

// changesTarget reports whether value names a saved target with parameters of
// its own, as in nas,host=example.com:photos.
func changesTarget(data config.Storage, value string) bool {
	return slices.ContainsFunc(data.GetSectionList(), func(name string) bool {
		return regexp.MustCompile(`(^|[\s"'=])` + regexp.QuoteMeta(name) + `,`).MatchString(value)
	})
}
