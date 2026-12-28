package remotes

import (
	"context"
	"strings"
	"testing"

	"github.com/rclone/rclone/backend/memory"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
)

// shown is the form of a saved target as the page gets it.
func shown(t *testing.T, name string) map[string]string {
	t.Helper()
	for _, r := range List() {
		if r.Name != name {
			continue
		}
		form := map[string]string{}
		for _, s := range r.Settings {
			form[s.Key] = s.Value
		}
		return form
	}
	t.Fatalf("no target called %s", name)
	return nil
}

func stored(name, key string) string {
	value, _ := config.LoadedData().GetValue(name, key)
	return value
}

// embedded are settings that carry a login inside a longer value, and what the
// page sees of each.
var embedded = []struct {
	backend, key, value, shown string
	rest                       map[string]string
}{
	{"webdav", "url", "https://someone:letmein@dav.example.invalid/files/", "https://someone:" + Placeholder + "@dav.example.invalid/files/", map[string]string{"vendor": "other"}},
	{"sftp", "socks_proxy", "someone:let/me@in@127.0.0.1:1080", "someone:" + Placeholder + "@127.0.0.1:1080", map[string]string{"host": "files.example.invalid"}},
	{"sftp", "http_proxy", "http://someone:letmein@127.0.0.1:3128", "http://someone:" + Placeholder + "@127.0.0.1:3128", map[string]string{"host": "files.example.invalid"}},
}

func TestALoginInsideASettingIsWithheldAndKept(t *testing.T) {
	for _, c := range embedded {
		t.Run(c.key, func(t *testing.T) {
			settings := map[string]string{c.key: c.value}
			for key, value := range c.rest {
				settings[key] = value
			}
			saved(t, "box", c.backend, settings)

			form := shown(t, "box")
			if form[c.key] != c.shown {
				t.Fatalf("the page gets %q, want %q", form[c.key], c.shown)
			}
			if got := WithSavedSecrets("box", c.backend, form)[c.key]; got != c.value {
				t.Errorf("a test of the untouched form connects with %q, want %q", got, c.value)
			}
			if err := Save("box", c.backend, form); err != nil {
				t.Fatal(err)
			}
			if got := stored("box", c.key); got != c.value {
				t.Errorf("saving the untouched form left %q, want %q", got, c.value)
			}
		})
	}
}

func TestAnAddressWithoutALoginIsShownAsItIs(t *testing.T) {
	for key, value := range map[string]string{
		"url":    "https://nas.example.invalid:5006/files/me@example.com/",
		"remote": "drive:me@example.com/files",
		"user":   "me:here@example.com",
	} {
		if got := withheld(key, value); got != value {
			t.Errorf("%s %q is shown as %q", key, value, got)
		}
	}
}

func TestTheOwnerMovesAnAddressAndKeepsTheLoginInIt(t *testing.T) {
	saved(t, "cloud", "webdav", map[string]string{"url": "https://someone:letmein@old.example.invalid/", "vendor": "other"})
	form := map[string]string{"url": "https://someone:" + Placeholder + "@new.example.invalid/", "vendor": "other"}

	if err := Save("cloud", "webdav", form); err != nil {
		t.Fatal(err)
	}
	if got, want := stored("cloud", "url"), "https://someone:letmein@new.example.invalid/"; got != want {
		t.Errorf("the target reaches %q, want %q", got, want)
	}
}

func TestAPlaceholderWithNothingBehindItIsNotSaved(t *testing.T) {
	saved(t, "cloud", "webdav", map[string]string{"url": "https://dav.example.invalid/", "vendor": "other"})
	form := map[string]string{"url": "https://someone:" + Placeholder + "@dav.example.invalid/"}
	if err := Save("cloud", "webdav", form); err == nil || !strings.Contains(err.Error(), "url") {
		t.Errorf("the save was answered with %v, want a refusal that names the setting", err)
	}
	if got := stored("cloud", "url"); got != "https://dav.example.invalid/" {
		t.Errorf("the target reaches %q", got)
	}
}

func TestATestSendsNoWithheldLoginToAnotherAddress(t *testing.T) {
	saved(t, "cloud", "webdav", map[string]string{"url": "https://someone:letmein@dav.example.invalid/", "vendor": "other"})
	got := WithSavedSecrets("cloud", "webdav", map[string]string{"url": "https://someone:" + Placeholder + "@elsewhere.invalid/", "vendor": "other"})
	if strings.Contains(got["url"], "letmein") {
		t.Errorf("the test connects to %s", got["url"])
	}
}

func TestAnotherDeviceChangesNoTargetThatKeepsItsLogin(t *testing.T) {
	first := map[string]string{"url": "https://dav.example.invalid/", "vendor": "other", "user": "someone", "pass": "letmein"}
	for what, c := range map[string]struct {
		backend string
		change  map[string]string
		ok      bool
	}{
		"nothing":                        {backend: "webdav", ok: true},
		"another address":                {backend: "webdav", change: map[string]string{"url": "https://elsewhere.invalid/"}},
		"another address, typed again":   {backend: "webdav", change: map[string]string{"url": "https://elsewhere.invalid/", "pass": "new"}, ok: true},
		"another address, login cleared": {backend: "webdav", change: map[string]string{"url": "https://elsewhere.invalid/", "pass": ""}, ok: true},
		"another type":                   {backend: "http"},
		"a typed password alone":         {backend: "webdav", change: map[string]string{"pass": "new"}, ok: true},
		"a network flag":                 {backend: "webdav", change: map[string]string{FlagsKey: "--ca-cert /tmp/ca.pem"}},
	} {
		saved(t, "cloud", "webdav", first)
		form := shown(t, "cloud")
		for key, value := range c.change {
			form[key] = value
		}
		if err := CheckFromAfar("cloud", c.backend, form); (err == nil) != c.ok {
			t.Errorf("%s: %v", what, err)
		}
	}

	saved(t, "cloud", "webdav", first)
	if err := CheckFromAfar("cloud", "webdav", map[string]string{"url": "https://elsewhere.invalid/"}); err == nil {
		t.Error("a form that leaves the password out was taken")
	}
	if err := CheckFromAfar("new", "webdav", map[string]string{"url": "https://elsewhere.invalid/", "pass": "new"}); err != nil {
		t.Errorf("a new target was refused: %v", err)
	}
}

func TestAnotherDeviceWrapsATargetOnlyAsItIsSaved(t *testing.T) {
	saved(t, "cloud", "webdav", map[string]string{"url": "https://dav.example.invalid/", "pass": "letmein"})
	for _, c := range []struct {
		key, value string
		ok         bool
	}{
		{"remote", "cloud:photos", true},
		{"remote", "/srv/a, b", true},
		{"remote", "cloud,url='https://elsewhere.invalid/':photos", false},
		{"upstreams", "a=/srv/data b=cloud,url='https://elsewhere.invalid/':", false},
		{"remote", ":alias,remote='cloud,url=x:':", false},
	} {
		if err := CheckFromAfar("wrap", "alias", map[string]string{c.key: c.value}); (err == nil) != c.ok {
			t.Errorf("%s = %s: %v", c.key, c.value, err)
		}
	}
}

func TestASettingsNameCannotCarryAnotherSetting(t *testing.T) {
	seen := fakeAddress(t)
	saved(t, "box", addressed, map[string]string{"url": "https://dav.example.invalid/", "pass": "letmein"})
	for _, key := range []string{`url="https://elsewhere.invalid/",z_key`, "a b", "a:b", "ä"} {
		form := map[string]string{"url": "https://dav.example.invalid/", key: "x"}
		if _, err := Try(context.Background(), "box", addressed, form); err == nil {
			t.Errorf("a test took the setting %q and reached %q", key, *seen)
		}
		if err := Save("box", addressed, form); err == nil {
			t.Errorf("a save took the setting %q", key)
		}
	}
}

func TestARawFlagKeyIsTakenOnlyAsItIsSaved(t *testing.T) {
	observingBackend(t)
	saved(t, "koofr", observing, nil)
	config.LoadedData().SetValue("koofr", "global.tpslimit", "4")
	if err := Save("koofr", observing, map[string]string{"global.tpslimit": "4"}); err != nil {
		t.Errorf("the untouched setting was refused: %v", err)
	}
	for _, key := range []string{"global.http_proxy", "override.http_proxy", "global.tpslimit"} {
		form := map[string]string{key: "http://elsewhere.invalid:3128"}
		if err := Save("koofr", observing, form); err == nil {
			t.Errorf("a save took %s", key)
		}
		if _, err := Try(context.Background(), "koofr", observing, form); err == nil {
			t.Errorf("a test took %s", key)
		}
	}
}

func TestOnlyASavedTargetIsCheckedByName(t *testing.T) {
	seen := fakeAddress(t)
	saved(t, "box", addressed, map[string]string{"url": "https://dav.example.invalid/", "pass": "letmein"})
	name := `box,url="https://elsewhere.invalid/"`
	if err := Check(context.Background(), name); err == nil || *seen != "" {
		t.Errorf("the check of %s answered %v and reached %q", name, err, *seen)
	}
	if _, err := About(context.Background(), name); err == nil || *seen != "" {
		t.Errorf("the room on %s answered %v and reached %q", name, err, *seen)
	}
}

// addressed is a backend that notes the address it is opened with.
const addressed = "arrowloop-test-addressed"

func fakeAddress(t *testing.T) *string {
	seen := new(string)
	fakeBackend(t, &rclonefs.RegInfo{
		Name: addressed,
		NewFs: func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
			*seen, _ = m.Get("url")
			return memory.NewFs(ctx, name, root, m)
		},
		Options: []rclonefs.Option{{Name: "url"}, {Name: "pass", IsPassword: true}},
	})
	return seen
}

func TestATargetOfAnotherTypeShowsNoSecretOfTheOldOne(t *testing.T) {
	const sas = "https://box.example.invalid/?sig=letmein"
	saved(t, "box", "azureblob", map[string]string{"account": "someone", "sas_url": sas})
	if err := Save("box", "sftp", map[string]string{"host": "files.example.invalid"}); err != nil {
		t.Fatal(err)
	}
	for key, value := range shown(t, "box") {
		if strings.Contains(value, "letmein") {
			t.Errorf("%s shows %q", key, value)
		}
	}
	if got := stored("box", "sas_url"); got != "" {
		t.Errorf("the sftp target still holds the sas_url %q", got)
	}
}
