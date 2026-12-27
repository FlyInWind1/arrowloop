package remotes

import (
	"fmt"
	"maps"
	"strings"

	"github.com/rclone/rclone/fs/config"
)

// proxyKeys are the settings that hold a proxy's address, which rclone takes
// without a scheme as well.
var proxyKeys = map[string]bool{"socks_proxy": true, "http_proxy": true}

// withheld is a setting as the page sees it: a password inside its value gives
// way to the placeholder, and the rest stays readable.
func withheld(key, value string) string {
	key = flagName(key)
	if key == "client_pass" {
		return placeholderFor(value)
	}
	if before, _, after, ok := splitLogin(key, value); ok {
		return before + Placeholder + after
	}
	return value
}

func flagName(key string) string {
	return strings.TrimPrefix(strings.TrimPrefix(key, overridePrefix), globalPrefix)
}

// splitLogin cuts an address around the password of the login in it. In a web
// address the login ends before the path, which can hold an @ of its own.
func splitLogin(key, value string) (before, password, after string, ok bool) {
	start, end := 0, len(value)
	if i := strings.Index(value, "://"); i >= 0 {
		start = i + len("://")
	} else if !proxyKeys[key] {
		return "", "", "", false
	}
	if !proxyKeys[key] {
		if i := strings.IndexAny(value[start:], "/?#"); i >= 0 {
			end = start + i
		}
	}
	at := strings.LastIndexByte(value[start:end], '@')
	colon := strings.IndexByte(value[start:end], ':')
	if colon < 0 || at <= colon+1 {
		return "", "", "", false
	}
	return value[:start+colon+1], value[start+colon+1 : start+at], value[start+at:], true
}

// untouched puts every value of a form that is still as the page got it back
// to what the target called name holds.
func untouched(data config.Storage, name string, form map[string]string) map[string]string {
	out := maps.Clone(form)
	for key, value := range form {
		if stored, ok := data.GetValue(name, key); ok && value == withheld(key, stored) {
			out[key] = stored
		}
	}
	return out
}

// filledIn is a form with every login the page got withheld inside a longer
// value put back from the target called name, also where the rest of the value
// was edited.
func filledIn(data config.Storage, name, backend string, form map[string]string) (map[string]string, error) {
	out := untouched(data, name, form)
	for key, value := range out {
		if IsSecret(backend, key) || !strings.Contains(value, Placeholder) {
			continue
		}
		stored, _ := data.GetValue(name, key)
		before, typed, after, ok := splitLogin(flagName(key), value)
		_, password, _, had := splitLogin(flagName(key), stored)
		if !ok || !had || typed != Placeholder {
			return nil, typeInFull(key)
		}
		out[key] = before + password + after
	}
	return out, nil
}

func typeInFull(key string) error {
	return fmt.Errorf("%s: %s stands for a saved value that is not shown, so type this setting in full", key, Placeholder)
}
