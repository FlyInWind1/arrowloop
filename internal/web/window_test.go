package web_test

import (
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"sync"
	"testing"
	"testing/fstest"

	"github.com/junkerderprovinz/arrowloop/internal/autostart"
	"github.com/junkerderprovinz/arrowloop/internal/deskset"
	"github.com/junkerderprovinz/arrowloop/internal/shadow"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// A container has no window, so the routes are not registered and the card is
// left out rather than drawn inert.
func TestAContainerHasNoWindowSettings(t *testing.T) {
	h := newHarness(t)
	resp, err := h.srv.Client().Get(h.srv.URL + "/api/window")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusOK {
		t.Error("a build with no window answered a question about its window")
	}

	// The capabilities say so up front.
	var can struct {
		Window bool `json:"window"`
	}
	getJSON(t, h.srv, "/api/capabilities", &can)
	if can.Window {
		t.Error("a build with no window claims to have one")
	}
}

func TestADesktopBuildAnswersAndRemembers(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	desktop := &web.Server{History: h.history, Runner: h.runner, Window: store}
	srv := newServer(t, desktop)

	var can struct {
		Window bool `json:"window"`
	}
	getJSON(t, srv, "/api/capabilities", &can)
	if !can.Window {
		t.Error("a desktop build does not admit to having a window")
	}

	var got deskset.Settings
	getJSON(t, srv, "/api/window", &got)
	if got != deskset.Default() {
		t.Errorf("a fresh desktop build did not answer with the default: %+v", got)
	}

	// The autostart fields are not part of deskset.Settings. Both keys have to
	// be present, since a missing field decodes to false just like autostart
	// being off.
	var raw map[string]any
	getJSON(t, srv, "/api/window", &raw)
	for _, key := range []string{"startWithSystem", "canStartWithSystem"} {
		if _, ok := raw[key]; !ok {
			t.Errorf("the answer carries no %q, so the interface can never draw the switch", key)
		}
	}

	var view struct {
		StartWithSystem    bool `json:"startWithSystem"`
		CanStartWithSystem bool `json:"canStartWithSystem"`
	}
	getJSON(t, srv, "/api/window", &view)
	if view.CanStartWithSystem != autostart.Supported() {
		t.Errorf("the wire says autostart is %v here, the system says %v",
			view.CanStartWithSystem, autostart.Supported())
	}
	on, err := autostart.Enabled()
	if err != nil {
		t.Fatalf("read the autostart entry: %v", err)
	}
	if view.StartWithSystem != on {
		t.Errorf("the wire says autostart is %v, the system itself says %v", view.StartWithSystem, on)
	}

	// The switch is never flipped here: Set registers the running binary, so
	// the test would point the machine's real entry at a temporary executable.
	// That leaves the was != next compare in writeWindow untested, which only
	// saves a needless registry write.
	putJSON(t, srv, "/api/window", `{"tray":true,"closeToTray":true,"minimiseToTray":false,`+
		`"startWithSystem":`+strconv.FormatBool(on)+`}`)
	getJSON(t, srv, "/api/window", &view)
	if view.StartWithSystem != on {
		t.Errorf("saving the other settings moved the autostart switch from %v to %v", on, view.StartWithSystem)
	}
	if after, err := autostart.Enabled(); err != nil || after != on {
		t.Errorf("the system's own entry changed to %v (err %v) with nobody asking", after, err)
	}

	body := `{"tray":true,"closeToTray":true,"minimiseToTray":false}`
	if resp, said := putJSON(t, srv, "/api/window", body); resp.StatusCode != http.StatusOK {
		t.Fatalf("saving: %s %s", resp.Status, said)
	}
	getJSON(t, srv, "/api/window", &got)
	if !got.CloseToTray {
		t.Errorf("the choice was not kept: %+v", got)
	}

	// With no tray icon there is nowhere to send the window, and the answer
	// says what will actually happen.
	putJSON(t, srv, "/api/window", `{"tray":false,"closeToTray":true,"minimiseToTray":true}`)
	getJSON(t, srv, "/api/window", &got)
	if got.CloseToTray || got.MinimiseToTray {
		t.Errorf("the window can be hidden with no way back: %+v", got)
	}
}

func TestOnlyThePauseButtonPauses(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	srv := newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store})

	if resp, said := putJSON(t, srv, "/api/window/paused", `{"paused":true}`); resp.StatusCode != http.StatusOK {
		t.Fatalf("pausing: %s %s", resp.Status, said)
	}
	var got deskset.Settings
	getJSON(t, srv, "/api/window", &got)
	if !got.Paused {
		t.Fatal("the pause button did not pause")
	}

	// What the settings page sends when somebody flips an unrelated switch.
	on, err := autostart.Enabled()
	if err != nil {
		t.Fatalf("read the autostart entry: %v", err)
	}
	putJSON(t, srv, "/api/window", `{"tray":true,"minimiseToTray":true,"paused":false,`+
		`"startWithSystem":`+strconv.FormatBool(on)+`}`)
	getJSON(t, srv, "/api/window", &got)
	if !got.Paused {
		t.Error("saving the settings page resumed the sync")
	}
}

func TestTheTrayWordsAreKept(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	srv := newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store})

	body := `{"open":"Öffnen","syncNow":"Sync erzwingen","pause":"Sync pausieren",` +
		`"resume":"Sync fortsetzen","quit":"Beenden","paused":"Sync ist pausiert",` +
		`"running":"laufende Jobs: {count}","done":"fertig"}`
	if resp, said := putJSON(t, srv, "/api/window/words", body); resp.StatusCode != http.StatusOK {
		t.Fatalf("sending the words: %s %s", resp.Status, said)
	}
	if got := store.Words(); got.Open != "Öffnen" || got.Running != "laufende Jobs: {count}" {
		t.Errorf("the words did not arrive: %+v", got)
	}
}

func TestTheInterfaceSizeIsKeptOnAStep(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	srv := newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store})

	var got struct {
		Zoom float64 `json:"zoom"`
	}
	getJSON(t, srv, "/api/window", &got)
	if got.Zoom != 1 {
		t.Fatalf("a fresh desktop build answers a size of %v", got.Zoom)
	}

	resp, said := putJSON(t, srv, "/api/window/zoom", `{"zoom":1.3}`)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("setting the size: %s %s", resp.Status, said)
	}
	if store.Zoom() != 1.25 {
		t.Errorf("the store keeps %v", store.Zoom())
	}
	getJSON(t, srv, "/api/window", &got)
	if got.Zoom != 1.25 {
		t.Errorf("the window settings answer a size of %v", got.Zoom)
	}

	if resp, _ := putJSON(t, srv, "/api/window/zoom", `{"zoom":"big"}`); resp.StatusCode != http.StatusBadRequest {
		t.Errorf("a size that is no number answered %s", resp.Status)
	}
}

func TestTheOpenButtonReachesTheShell(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	opened := 0
	srv := newServer(t, &web.Server{
		History: h.history, Runner: h.runner, Window: store,
		OpenWindow: func() { opened++ },
	})
	if resp, said := doJSON(t, srv, http.MethodPost, "/api/window/open", ""); resp.StatusCode != http.StatusOK {
		t.Fatalf("opening: %s %s", resp.Status, said)
	}
	if opened != 1 {
		t.Errorf("the shell was asked %d times to open its window", opened)
	}
}

func TestTheWindowAsksTheDesktopForItsAccentEachTime(t *testing.T) {
	h := newHarness(t)
	colour := "#0078D7"
	srv := newServer(t, &web.Server{
		History: h.history, Runner: h.runner,
		SystemAccent: func() string { return colour },
	})
	var got struct {
		Accent string `json:"accent"`
	}
	getJSON(t, srv, "/api/window/accent", &got)
	if got.Accent != "#0078D7" {
		t.Errorf("accent = %q, want #0078D7", got.Accent)
	}

	colour = ""
	getJSON(t, srv, "/api/window/accent", &got)
	if got.Accent != "" {
		t.Errorf("a desktop without an accent answered %q", got.Accent)
	}
}

func TestAContainerHasNoSystemAccent(t *testing.T) {
	h := newHarness(t)
	resp, err := h.srv.Client().Get(h.srv.URL + "/api/window/accent")
	if err != nil {
		t.Fatalf("GET: %v", err)
	}
	resp.Body.Close()
	if resp.StatusCode == http.StatusOK {
		t.Error("a build without a desktop answered for one")
	}
}

// The interface's fallback is right for a reloaded page and wrong under /api,
// where it would tell a client probing for a feature that it exists.
func TestAnUnknownApiAddressIsNotThePage(t *testing.T) {
	h := newHarness(t)
	withUI := &web.Server{
		History: h.history, Runner: h.runner,
		UI:          fstest.MapFS{"index.html": &fstest.MapFile{Data: []byte("<html>the app</html>")}},
		Placeholder: []byte("<html>no interface</html>"),
	}
	srv := newServer(t, withUI)

	if resp, err := srv.Client().Get(srv.URL + "/some/deep/route"); err != nil {
		t.Fatalf("GET: %v", err)
	} else {
		resp.Body.Close()
		if resp.StatusCode != http.StatusOK {
			t.Errorf("a reloaded page answered %s", resp.Status)
		}
	}

	for _, path := range []string{"/api/window", "/api/nothing-here", "/api/"} {
		resp, err := srv.Client().Get(srv.URL + path)
		if err != nil {
			t.Fatalf("GET %s: %v", path, err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusNotFound {
			t.Errorf("%s answered %s rather than saying there is no such address", path, resp.Status)
		}
	}
}

// A Flatpak is updated by the software centre, so the interface says so in
// place of the switch that would have the app replace itself.
func TestAFlatpakLeavesUpdatesToTheSoftwareCenter(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	srv := newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store})

	var view struct {
		UpdatesFromStore *bool `json:"updatesFromStore"`
	}
	t.Setenv("FLATPAK_ID", "")
	getJSON(t, srv, "/api/window", &view)
	if view.UpdatesFromStore == nil || *view.UpdatesFromStore {
		t.Errorf("outside a Flatpak updatesFromStore is %v", view.UpdatesFromStore)
	}

	t.Setenv("FLATPAK_ID", "io.github.junkerderprovinz.arrowloop")
	t.Setenv("HOME", t.TempDir())
	view.UpdatesFromStore = nil
	getJSON(t, srv, "/api/window", &view)
	if view.UpdatesFromStore == nil || !*view.UpdatesFromStore {
		t.Errorf("inside a Flatpak updatesFromStore is %v", view.UpdatesFromStore)
	}
}

type fakeUpdates struct {
	mu        sync.Mutex
	status    web.UpdateStatus
	started   int
	restarted chan struct{}
}

func (f *fakeUpdates) Status() web.UpdateStatus {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.status
}

func (f *fakeUpdates) Start() {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.started++
	f.status.Busy = true
}

func (f *fakeUpdates) Restart() { close(f.restarted) }

func TestTheVersionCardDrivesTheDesktopsOwnUpdate(t *testing.T) {
	h := newHarness(t)
	up := &fakeUpdates{status: web.UpdateStatus{Percent: -1}, restarted: make(chan struct{})}
	srv := newServer(t, &web.Server{History: h.history, Runner: h.runner, Updates: up})

	var got web.UpdateStatus
	getJSON(t, srv, "/api/window/update", &got)
	if got.Busy || got.Percent != -1 {
		t.Errorf("before anything started: %+v", got)
	}

	resp, said := doJSON(t, srv, http.MethodPost, "/api/window/update", "")
	up.mu.Lock()
	started := up.started
	up.mu.Unlock()
	if resp.StatusCode != http.StatusAccepted || started != 1 {
		t.Fatalf("starting: %s %s, started %d times", resp.Status, said, started)
	}
	getJSON(t, srv, "/api/window/update", &got)
	if !got.Busy {
		t.Error("the update started by hand does not show as running")
	}

	if resp, said := doJSON(t, srv, http.MethodPost, "/api/window/restart", ""); resp.StatusCode != http.StatusAccepted {
		t.Fatalf("restarting: %s %s", resp.Status, said)
	}
	<-up.restarted
}

func TestAContainerCannotUpdateItself(t *testing.T) {
	h := newHarness(t)
	for _, path := range []string{"/api/window/update", "/api/window/restart"} {
		resp, _ := doJSON(t, h.srv, http.MethodPost, path, "")
		if resp.StatusCode < 400 {
			t.Errorf("%s answered %s on a container", path, resp.Status)
		}
	}
}

// Every window call the page makes has a route on a desktop build.
func TestADesktopAnswersEveryWindowCallThePageMakes(t *testing.T) {
	src, err := os.ReadFile(filepath.Join("..", "..", "web", "src", "lib", "api.ts"))
	if err != nil {
		t.Fatal(err)
	}
	calls := regexp.MustCompile(`request<[^(]*\('(/api/window[^']*)'(?:,\s*\{\s*method:\s*'([A-Z]+)')?`).FindAllStringSubmatch(string(src), -1)
	if len(calls) == 0 {
		t.Fatal("found no window calls in web/src/lib/api.ts")
	}

	h := newHarness(t)
	srv := newServer(t, &web.Server{
		History:      h.history,
		Runner:       h.runner,
		Window:       deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json")),
		OpenWindow:   func() {},
		SystemAccent: func() string { return "" },
		Updates:      &fakeUpdates{restarted: make(chan struct{})},
	})
	for _, call := range calls {
		path, method := call[1], call[2]
		if method == "" {
			method = http.MethodGet
		}
		resp, said := doJSON(t, srv, method, path, "")
		if resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusMethodNotAllowed {
			t.Errorf("the page calls %s %s, which a desktop build answers with %s %s", method, path, resp.Status, said)
		}
	}
}

// fakeShadowSwitch plays the desktop app's "always allow" setting, which on
// Windows asks for administrator rights to change.
type fakeShadowSwitch struct {
	on      bool
	set     []bool
	decline bool
}

func (f *fakeShadowSwitch) Enabled() (bool, error) { return f.on, nil }

func (f *fakeShadowSwitch) Set(on bool) error {
	f.set = append(f.set, on)
	if f.decline {
		return shadow.ErrDeclined
	}
	f.on = on
	return nil
}

func TestWaitingForPowerIsOfferedWhereTheSystemCanTell(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	for _, can := range []bool{false, true} {
		srv := newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store, HoldsOnPower: can})
		if resp, said := putJSON(t, srv, "/api/window", `{"notOnBattery":true,"notOnMetered":true}`); resp.StatusCode != http.StatusOK {
			t.Fatalf("switching on: %s %s", resp.Status, said)
		}
		var view struct {
			NotOnBattery   bool `json:"notOnBattery"`
			NotOnMetered   bool `json:"notOnMetered"`
			CanHoldOnPower bool `json:"canHoldOnPower"`
		}
		getJSON(t, srv, "/api/window", &view)
		if view.CanHoldOnPower != can || !view.NotOnBattery || !view.NotOnMetered {
			t.Errorf("a system that can tell is %v, got %+v", can, view)
		}
	}
}

func TestAlwaysAllowIsShownWhereTheAppOffersIt(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	var view struct {
		ShadowAlways    bool `json:"shadowAlways"`
		CanShadowAlways bool `json:"canShadowAlways"`
	}

	getJSON(t, newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store}), "/api/window", &view)
	if view.CanShadowAlways {
		t.Error("offers always allow where the app has no such setting")
	}

	getJSON(t, newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store, Shadow: &fakeShadowSwitch{on: true}}), "/api/window", &view)
	if !view.CanShadowAlways || !view.ShadowAlways {
		t.Errorf("got %+v, want the setting offered and on", view)
	}
}

func TestAlwaysAllowChangesOnlyWhenThePageChangesIt(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	sw := &fakeShadowSwitch{}
	srv := newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store, Shadow: sw})

	// A page that does not know the setting leaves it alone, since a change
	// asks Windows for administrator rights.
	putJSON(t, srv, "/api/window", `{"tray":true}`)
	putJSON(t, srv, "/api/window", `{"tray":true,"shadowAlways":false}`)
	if len(sw.set) != 0 {
		t.Errorf("changed the setting to %v with nobody asking", sw.set)
	}

	if resp, said := putJSON(t, srv, "/api/window", `{"tray":true,"shadowAlways":true}`); resp.StatusCode != http.StatusOK {
		t.Fatalf("switching on: %s %s", resp.Status, said)
	}
	if len(sw.set) != 1 || !sw.set[0] {
		t.Errorf("changed the setting to %v, want on once", sw.set)
	}
}

func TestADeclinedAlwaysAllowIsAnsweredWithACode(t *testing.T) {
	h := newHarness(t)
	store := deskset.Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	srv := newServer(t, &web.Server{History: h.history, Runner: h.runner, Window: store, Shadow: &fakeShadowSwitch{decline: true}})

	resp, said := putJSON(t, srv, "/api/window", `{"tray":true,"closeToTray":true,"shadowAlways":true}`)
	if resp.StatusCode != http.StatusConflict || !regexp.MustCompile(`"code":\s*"shadow-declined"`).MatchString(said) {
		t.Errorf("answered %s %s, want a conflict with the code shadow-declined", resp.Status, said)
	}
	var got deskset.Settings
	getJSON(t, srv, "/api/window", &got)
	if got.CloseToTray {
		t.Error("kept the other settings of a save that was refused")
	}
}
