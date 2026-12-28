package remotes

import (
	"context"
	"errors"
	"slices"
	"testing"

	"github.com/rclone/rclone/backend/memory"
	"github.com/rclone/rclone/backend/overview"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
)

// fakeBackend registers a backend for one test, kept out of the tests that
// walk every backend. rclone logs an error for a backend whose overview it does
// not ship, so the fake brings an empty one.
func fakeBackend(t *testing.T, info *rclonefs.RegInfo) {
	t.Helper()
	info.Overview = new(overview.BackendConfig)
	rclonefs.Register(info)
	t.Cleanup(func() {
		rclonefs.Registry = slices.DeleteFunc(rclonefs.Registry, func(r *rclonefs.RegInfo) bool { return r == info })
	})
}

// refreshing is a backend that trades its token for a new one on every
// connection, as Box and Jottacloud do once the access token has run out: the
// token it was given is spent from then on.
const refreshing = "arrowloop-test-refreshing"

func refreshingBackend(t *testing.T) {
	fakeBackend(t, &rclonefs.RegInfo{
		Name: refreshing,
		NewFs: func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
			token, _ := m.Get("token")
			m.Set("token", token+"+1")
			return memory.NewFs(ctx, name, root, m)
		},
		Options: []rclonefs.Option{{Name: "token", Sensitive: true}},
	})
}

func TestATestOfASavedTargetKeepsTheTokenItRefreshed(t *testing.T) {
	refreshingBackend(t)
	saved(t, "box", refreshing, map[string]string{"token": "first"})

	if _, err := Try(context.Background(), "box", refreshing, map[string]string{"token": Placeholder}); err != nil {
		t.Fatalf("try: %v", err)
	}
	if got, _ := config.LoadedData().GetValue("box", "token"); got != "first+1" {
		t.Fatalf("the saved token is %q, want the refreshed first+1", got)
	}
}

func TestSavingATestedFormKeepsTheTokenTheTestRefreshed(t *testing.T) {
	refreshingBackend(t)
	ownConfig(t)
	form := map[string]string{"token": "pasted"}

	if _, err := Try(context.Background(), "", refreshing, form); err != nil {
		t.Fatalf("try: %v", err)
	}
	if err := Save("box", refreshing, form); err != nil {
		t.Fatalf("save: %v", err)
	}
	if got, _ := config.LoadedData().GetValue("box", "token"); got != "pasted+1" {
		t.Fatalf("the saved token is %q, want the refreshed pasted+1", got)
	}
}

// saveAsTheScreenDoes saves a form the way the page and the phone do: after
// rclone's setup, with the name the target goes by beside the settings.
func saveAsTheScreenDoes(t *testing.T, id, backend, label string, form map[string]string) {
	t.Helper()
	settings, _, err := Setup(context.Background(), backend, form)
	if err != nil {
		t.Fatalf("setup: %v", err)
	}
	settings[LabelKey] = label
	if err := Save(id, backend, settings); err != nil {
		t.Fatalf("save: %v", err)
	}
}

func TestSavingATestedFormUnderItsNameKeepsTheRefreshedToken(t *testing.T) {
	refreshingBackend(t)
	ownConfig(t)
	form := map[string]string{"token": "pasted"}

	if _, err := Try(context.Background(), "", refreshing, form); err != nil {
		t.Fatalf("try: %v", err)
	}
	saveAsTheScreenDoes(t, "box", refreshing, "Box", form)
	if got, _ := config.LoadedData().GetValue("box", "token"); got != "pasted+1" {
		t.Fatalf("the saved token is %q, want the refreshed pasted+1", got)
	}
}

func TestSavingATestedFormWithFlagsKeepsTheRefreshedToken(t *testing.T) {
	refreshingBackend(t)
	ownConfig(t)
	form := map[string]string{"token": "pasted", FlagsKey: "--disable-http2"}

	if _, err := Try(context.Background(), "", refreshing, form); err != nil {
		t.Fatalf("try: %v", err)
	}
	saveAsTheScreenDoes(t, "box", refreshing, "Box", form)
	if got, _ := config.LoadedData().GetValue("box", "token"); got != "pasted+1" {
		t.Fatalf("the saved token is %q, want the refreshed pasted+1", got)
	}
}

// A token typed into the form is the one somebody means to save, so a test
// of it leaves the saved target's own token alone until the form is saved.
func TestATestOfATypedTokenLeavesTheSavedOneAlone(t *testing.T) {
	refreshingBackend(t)
	saved(t, "box", refreshing, map[string]string{"token": "first"})

	if _, err := Try(context.Background(), "box", refreshing, map[string]string{"token": "other"}); err != nil {
		t.Fatalf("try: %v", err)
	}
	if got, _ := config.LoadedData().GetValue("box", "token"); got != "first" {
		t.Fatalf("the saved token is %q, want first", got)
	}
}

// coded is a backend that signs in with a two-factor code once and keeps the
// session it opened, as Mega and Proton Drive do.
const coded = "arrowloop-test-coded"

func codedBackend(t *testing.T) {
	used := map[string]bool{}
	fakeBackend(t, &rclonefs.RegInfo{
		Name: coded,
		NewFs: func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
			if session, _ := m.Get("session_id"); session == "" {
				code, _ := m.Get(oneTimeCode)
				if code == "" || used[code] {
					return nil, errors.New("the two-factor code was refused")
				}
				used[code] = true
				m.Set("session_id", "opened-by-"+code)
			}
			return memory.NewFs(ctx, name, root, m)
		},
		Options: []rclonefs.Option{
			{Name: "user"},
			{Name: "pass", IsPassword: true},
			{Name: oneTimeCode},
			{Name: "session_id", Sensitive: true},
		},
	})
	sessionKey[coded] = "session_id"
	t.Cleanup(func() { delete(sessionKey, coded) })
}

func TestOneCodeServesTheTestTheSaveAndTheCheckAfter(t *testing.T) {
	codedBackend(t)
	ownConfig(t)
	form := map[string]string{"user": "someone", "pass": "letmein", oneTimeCode: "123456"}

	if _, err := Try(context.Background(), "", coded, form); err != nil {
		t.Fatalf("try: %v", err)
	}
	if err := Save("cloud", coded, form); err != nil {
		t.Fatalf("save: %v", err)
	}
	if err := Check(context.Background(), "cloud"); err != nil {
		t.Fatalf("the check after saving asked for the code again: %v", err)
	}
	if code, _ := config.LoadedData().GetValue("cloud", oneTimeCode); code != "" {
		t.Fatalf("the used code %q was saved", code)
	}
}

// Signing in again after a session ran out takes a fresh code, and nothing
// else about the target changes.
func TestAFreshCodeInTheEditFormSignsInWithTheSavedPassword(t *testing.T) {
	codedBackend(t)
	saved(t, "cloud", coded, map[string]string{"user": "someone", "pass": "letmein"})

	got := WithSavedSecrets("cloud", coded, map[string]string{"user": "someone", oneTimeCode: "654321"})
	if got["pass"] != "letmein" {
		t.Fatalf("pass = %q, want the saved password", got["pass"])
	}
}

// rclone's setup turns the form into the settings Save receives, here by
// unpacking what rclone authorize printed. The token the check refreshed has
// to reach that Save all the same.
func TestTheTokenRefreshedAfterTheSetupIsSaved(t *testing.T) {
	refreshingBackend(t)
	ownConfig(t)
	blob, err := configmap.Simple{"token": "pasted"}.Encode()
	if err != nil {
		t.Fatal(err)
	}
	form := map[string]string{"token": blob}

	if _, err := Try(context.Background(), "", refreshing, form); err != nil {
		t.Fatalf("try: %v", err)
	}
	settings, _, err := Setup(context.Background(), refreshing, form)
	if err != nil {
		t.Fatal(err)
	}
	if err := Save("box", refreshing, settings); err != nil {
		t.Fatalf("save: %v", err)
	}
	if got, _ := config.LoadedData().GetValue("box", "token"); got != "pasted+1" {
		t.Fatalf("the saved token is %q, want the refreshed pasted+1", got)
	}
}

// Two accounts at one provider look the same on screen: their tokens are both
// withheld behind the same placeholder.
func TestATokenATestRefreshedStaysWithItsTarget(t *testing.T) {
	refreshingBackend(t)
	saved(t, "mine", refreshing, map[string]string{"token": "mine"})
	if err := Save("theirs", refreshing, map[string]string{"token": "theirs"}); err != nil {
		t.Fatal(err)
	}
	form := map[string]string{"token": Placeholder}

	if _, err := Try(context.Background(), "theirs", refreshing, form); err != nil {
		t.Fatalf("try: %v", err)
	}
	if err := Save("mine", refreshing, form); err != nil {
		t.Fatalf("save: %v", err)
	}
	if got := stored("mine", "token"); got != "mine" {
		t.Errorf("after a test of the other target the token is %q, want mine", got)
	}
	if _, err := Try(context.Background(), "mine", refreshing, form); err != nil {
		t.Fatalf("try: %v", err)
	}
	if got := stored("mine", "token"); got != "mine+1" {
		t.Errorf("after its own test the token is %q, want mine+1", got)
	}
	if got := stored("theirs", "token"); got != "theirs+1" {
		t.Errorf("the other target's token is %q, want theirs+1", got)
	}
}

func TestASaveKeepsTheTokenARunRefreshedAfterTheTest(t *testing.T) {
	refreshingBackend(t)
	saved(t, "box", refreshing, map[string]string{"token": "first"})
	form := map[string]string{"token": Placeholder}

	if _, err := Try(context.Background(), "box", refreshing, form); err != nil {
		t.Fatalf("try: %v", err)
	}
	if err := Check(context.Background(), "box"); err != nil {
		t.Fatalf("check: %v", err)
	}
	if err := Save("box", refreshing, form); err != nil {
		t.Fatalf("save: %v", err)
	}
	if got := stored("box", "token"); got != "first+1+1" {
		t.Errorf("the saved token is %q, want first+1+1", got)
	}
}

func TestWhatATestLearnedEndsWithItsTarget(t *testing.T) {
	refreshingBackend(t)
	typed := map[string]string{"token": "typed"}
	for name, replace := range map[string]func() error{
		"another token saved": func() error { return Save("box", refreshing, map[string]string{"token": "other"}) },
		"removed and added again": func() error {
			if err := Delete("box"); err != nil {
				return err
			}
			return Save("box", refreshing, map[string]string{"token": "other"})
		},
	} {
		t.Run(name, func(t *testing.T) {
			saved(t, "box", refreshing, map[string]string{"token": "first"})
			if _, err := Try(context.Background(), "box", refreshing, typed); err != nil {
				t.Fatalf("try: %v", err)
			}
			if err := replace(); err != nil {
				t.Fatal(err)
			}
			if err := Save("box", refreshing, typed); err != nil {
				t.Fatal(err)
			}
			if got := stored("box", "token"); got != "typed" {
				t.Errorf("the saved token is %q, want the one just typed", got)
			}
		})
	}
}
