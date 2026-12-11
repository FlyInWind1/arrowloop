package remotes_test

import (
	"testing"

	_ "github.com/rclone/rclone/backend/all"

	"github.com/junkerderprovinz/arrowloop/internal/remotes"
)

// What a backend's setup writes for itself is no field to type into.
func TestTheFormLeavesOutWhatASetupWritesItself(t *testing.T) {
	written := map[string][]string{
		"iclouddrive": {"_auth_session"},
		"internxt":    {"token", "2fa_code", "bucket"},
		"jottacloud":  {"configVersion", "tokenURL", "username", "password", "auth_code", "device", "mountpoint"},
		"linkbox":     {"web_token"},
		"pikpak":      {"captcha_token", "token"},
		"sugarsync":   {"username"},
	}
	seen := map[string]bool{}
	for _, b := range remotes.Backends() {
		keys, ok := written[b.Name]
		if !ok {
			continue
		}
		seen[b.Name] = true
		for _, o := range b.Options {
			for _, k := range keys {
				if o.Name == k {
					t.Errorf("the %s form offers %s, which its setup writes", b.Name, k)
				}
			}
		}
	}
	for name := range written {
		if !seen[name] {
			t.Errorf("%s is not compiled in", name)
		}
	}
}
