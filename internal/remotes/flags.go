package remotes

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strings"

	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
	"github.com/rclone/rclone/fs/config/configstruct"
)

// FlagsKey is the setting that carries a target's rclone flags to the screen
// and back, as one line in rclone's command line syntax. rclone.conf holds each
// flag as an override key, which rclone applies to this target alone when it
// starts the backend, so the target behaves the same from rclone's command line.
const FlagsKey = "rclone_flags"

const overridePrefix = "override."

// refusedFlags are network options ArrowLoop sets itself. The bandwidth limit
// is process-wide, a proxy would take the target around the VPN it is routed
// through, and a target trusts the one certificate its test showed rather than
// every certificate. client_pass would sit in rclone.conf in clear.
var refusedFlags = map[string]string{
	"bwlimit":              "the bandwidth limit is set in ArrowLoop's settings",
	"bwlimit_file":         "the bandwidth limit is set in ArrowLoop's settings",
	"http_proxy":           "a proxy would bypass the VPN a target can be routed through",
	"no_check_certificate": "test the target and trust the certificate it shows instead",
	"client_pass":          "the password would be stored in clear",
}

// flagOption finds the rclone option a flag sets. A target opens its own
// connections, so only network settings take effect there. The retries of a
// single request count too, since the backend builds its pacer at start.
func flagOption(name string) (*rclonefs.Option, error) {
	key := strings.ReplaceAll(name, "-", "_")
	option := rclonefs.ConfigOptionsInfo.Get(key)
	if option == nil {
		return nil, fmt.Errorf("rclone has no flag --%s. The backend's own options are fields of the target's form", name)
	}
	if why, refused := refusedFlags[key]; refused {
		return nil, fmt.Errorf("--%s cannot be set on a target: %s", name, why)
	}
	if !slices.Contains(strings.Split(option.Groups, ","), "Networking") && key != "low_level_retries" {
		return nil, fmt.Errorf("--%s is not a network setting, and a target only takes those", name)
	}
	return option, nil
}

func isSwitch(option *rclonefs.Option) bool {
	_, ok := option.Default.(bool)
	return ok
}

// parseFlags reads a flag line into rclone option names and values, refusing
// the whole line for one flag rclone or a target would not take.
func parseFlags(line string) (map[string]string, error) {
	words, err := splitWords(line)
	if err != nil {
		return nil, err
	}
	flags := map[string]string{}
	for i := 0; i < len(words); i++ {
		name, found := strings.CutPrefix(words[i], "--")
		if !found || name == "" {
			return nil, fmt.Errorf("%q is not a flag, every flag starts with --", words[i])
		}
		name, value, given := strings.Cut(name, "=")
		option, err := flagOption(name)
		if err != nil {
			return nil, err
		}
		switch {
		case given:
		case isSwitch(option):
			value = "true"
		case i+1 < len(words) && !strings.HasPrefix(words[i+1], "--"):
			i++
			value = words[i]
		default:
			return nil, fmt.Errorf("--%s needs a value", name)
		}
		ci := *rclonefs.GetConfig(context.Background())
		if err := configstruct.Set(configmap.Simple{option.Name: value}, &ci); err != nil {
			return nil, fmt.Errorf("--%s %s: %w", name, value, err)
		}
		flags[option.Name] = value
	}
	return flags, nil
}

// splitWords splits a line at spaces, keeping what stands in quotes together
// as the shell would.
func splitWords(line string) ([]string, error) {
	var words []string
	var word strings.Builder
	inWord := false
	var quote rune
	for _, r := range line {
		switch {
		case quote != 0 && r == quote:
			quote = 0
		case quote != 0:
			word.WriteRune(r)
		case r == '"' || r == '\'':
			quote = r
			inWord = true
		case r == ' ' || r == '\t' || r == '\n':
			if inWord {
				words = append(words, word.String())
				word.Reset()
				inWord = false
			}
		default:
			word.WriteRune(r)
			inWord = true
		}
	}
	if quote != 0 {
		return nil, errors.New("a quote in the rclone flags is not closed")
	}
	if inWord {
		words = append(words, word.String())
	}
	return words, nil
}

// flagLine writes flags back as the line parseFlags reads, sorted by name.
func flagLine(flags map[string]string) string {
	words := make([]string, 0, len(flags))
	for _, key := range slices.Sorted(maps.Keys(flags)) {
		flag := "--" + strings.ReplaceAll(key, "_", "-")
		value := flags[key]
		if option := rclonefs.ConfigOptionsInfo.Get(key); option != nil && isSwitch(option) && value == "true" {
			words = append(words, flag)
			continue
		}
		if value == "" || strings.ContainsAny(value, " \t\"'") {
			value = `"` + value + `"`
			if strings.Contains(flags[key], `"`) {
				value = "'" + flags[key] + "'"
			}
		}
		words = append(words, flag+" "+value)
	}
	return strings.Join(words, " ")
}

// dropFlags removes every flag saved on a target.
func dropFlags(data config.Storage, name string) {
	for _, key := range data.GetKeyList(name) {
		if strings.HasPrefix(key, overridePrefix) {
			data.DeleteKey(name, key)
		}
	}
}

// withFlags turns a form's flag line into the override keys rclone reads.
func withFlags(form map[string]string) (map[string]string, error) {
	line, ok := form[FlagsKey]
	if !ok {
		return form, nil
	}
	flags, err := parseFlags(line)
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(form)+len(flags))
	for key, value := range form {
		if key != FlagsKey {
			out[key] = value
		}
	}
	for key, value := range flags {
		out[overridePrefix+key] = value
	}
	return out, nil
}
