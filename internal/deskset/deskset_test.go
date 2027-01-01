package deskset

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"
)

// Without a tray icon a hidden window could not be brought back.
func TestWithNowhereToSendItBothSettingsGoOff(t *testing.T) {
	dir := t.TempDir()
	s := Open(filepath.Join(dir, "arrowloop.json"))

	if err := s.Set(Settings{Tray: true, CloseToTray: true, MinimiseToTray: true}); err != nil {
		t.Fatalf("set: %v", err)
	}
	if got := s.Get(); !got.CloseToTray || !got.MinimiseToTray {
		t.Fatalf("with an icon, both settings should stand: %+v", got)
	}

	if err := s.Set(Settings{Tray: false, CloseToTray: true, MinimiseToTray: true}); err != nil {
		t.Fatalf("set: %v", err)
	}
	got := s.Get()
	if got.CloseToTray || got.MinimiseToTray {
		t.Errorf("without an icon the window can be hidden with no way back: %+v", got)
	}
}

func TestTheDefaultCloseButtonCloses(t *testing.T) {
	if Default().CloseToTray {
		t.Error("a fresh install hides the window when told to close it")
	}
	if Default().MinimiseToTray {
		t.Error("a fresh install minimises somewhere other than the taskbar")
	}
	if !Default().Tray {
		t.Error("a background program with no icon anywhere is a program with no way back")
	}
}

func TestSettingsSurviveARestart(t *testing.T) {
	dir := t.TempDir()
	config := filepath.Join(dir, "arrowloop.json")

	fresh := Open(config)
	if fresh.Get() != Default() {
		t.Fatalf("a missing file is not the default: %+v", fresh.Get())
	}
	if err := fresh.Set(Settings{Tray: true, MinimiseToTray: true}); err != nil {
		t.Fatalf("set: %v", err)
	}

	again := Open(config)
	if !again.Get().MinimiseToTray {
		t.Errorf("the choice did not survive: %+v", again.Get())
	}

	if err := os.WriteFile(filepath.Join(dir, "window.json"), []byte("{not json"), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	if broken := Open(config); broken.Get() != Default() {
		t.Errorf("a corrupt file did not fall back to the default: %+v", broken.Get())
	}
}

func TestUpdatesAreOnUnlessTurnedOff(t *testing.T) {
	dir := t.TempDir()
	config := filepath.Join(dir, "arrowloop.json")
	if !Open(config).Get().AutoUpdate {
		t.Error("a fresh install does not update itself")
	}

	// A window.json that does not name the switch.
	old := `{"tray": true, "closeToTray": true, "minimiseToTray": false, "notOnBattery": false, "notOnMetered": false, "paused": false}`
	if err := os.WriteFile(filepath.Join(dir, "window.json"), []byte(old), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	got := Open(config).Get()
	if !got.AutoUpdate {
		t.Error("an existing install does not update itself")
	}
	if !got.CloseToTray {
		t.Errorf("the file's own settings were lost: %+v", got)
	}

	if err := Open(config).Set(Settings{Tray: true, AutoUpdate: false}); err != nil {
		t.Fatalf("set: %v", err)
	}
	if Open(config).Get().AutoUpdate {
		t.Error("turning updates off did not survive a restart")
	}
}

func TestTheUpdateSwitchCanLiveInAFileOfItsOwn(t *testing.T) {
	dir := t.TempDir()
	config := filepath.Join(dir, "arrowloop.json")
	shared := filepath.Join(dir, "settings.json")

	s := Open(config)
	s.KeepAutoUpdateIn(shared)
	if !s.Get().AutoUpdate {
		t.Error("a missing shared file does not read as on")
	}
	if err := s.Set(Settings{Tray: true, AutoUpdate: false}); err != nil {
		t.Fatalf("set: %v", err)
	}
	if ReadAutoUpdate(shared) {
		t.Error("turning updates off did not reach the shared file")
	}

	// The shared file wins over whatever window.json says.
	again := Open(config)
	if err := os.WriteFile(shared, []byte(`{"autoUpdate": true}`), 0o644); err != nil {
		t.Fatalf("write: %v", err)
	}
	again.KeepAutoUpdateIn(shared)
	if !again.Get().AutoUpdate {
		t.Error("the shared file's switch was not read")
	}
}

func TestTheUpdateSwitchKeepsTheInstallersLanguage(t *testing.T) {
	dir := t.TempDir()
	shared := filepath.Join(dir, "settings.json")
	if err := os.WriteFile(shared, []byte(`{"autoUpdate":true,"language":"de"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	s := Open(filepath.Join(dir, "arrowloop.json"))
	s.KeepAutoUpdateIn(shared)
	if err := s.Set(Settings{Tray: true, AutoUpdate: false}); err != nil {
		t.Fatalf("set: %v", err)
	}
	if ReadAutoUpdate(shared) {
		t.Error("turning updates off did not reach the shared file")
	}
	if got := ReadLanguage(shared); got != "de" {
		t.Errorf("the language after switching updates off is %q, want de", got)
	}
}

func TestAnUpdateRequestKeepsTheSwitchAndTheLanguage(t *testing.T) {
	dir := t.TempDir()
	shared := filepath.Join(dir, "settings.json")
	if err := os.WriteFile(shared, []byte(`{"autoUpdate":false,"language":"de"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	s := Open(filepath.Join(dir, "arrowloop.json"))
	s.KeepAutoUpdateIn(shared)
	at := time.Date(2026, 11, 30, 9, 15, 0, 123, time.UTC)

	if err := s.RequestUpdate(at); err != nil {
		t.Fatal(err)
	}
	if got := UpdateRequested(shared); !got.Equal(at) {
		t.Errorf("the request reads back as %v, want %v", got, at)
	}
	if ReadAutoUpdate(shared) || ReadLanguage(shared) != "de" {
		t.Errorf("the request changed the switch or the language: %s", read(t, shared))
	}
}

func TestWithoutASharedFileThereIsNowhereToLeaveARequest(t *testing.T) {
	s := Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	if err := s.RequestUpdate(time.Now()); err == nil {
		t.Error("a request with no shared file reported no error")
	}
}

func TestAFileWithoutARequestReadsAsNone(t *testing.T) {
	dir := t.TempDir()
	for _, body := range []string{`{"autoUpdate":true}`, `{"updateRequested":"soon"}`, `not json`} {
		path := filepath.Join(dir, "settings.json")
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		if got := UpdateRequested(path); !got.IsZero() {
			t.Errorf("%s reads as a request at %v", body, got)
		}
	}
}

func read(t *testing.T, path string) string {
	t.Helper()
	b, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestOnlyALanguageCodeIsReadFromTheInstallersFile(t *testing.T) {
	dir := t.TempDir()
	for body, want := range map[string]string{
		`{"autoUpdate":true,"language":"fr"}`: "fr",
		`{"language":""}`:                     "",
		`{"language":"de-AT"}`:                "",
		`{"language":"DE"}`:                   "",
		`{"language":"d&"}`:                   "",
		`{"autoUpdate":true}`:                 "",
		`not json`:                            "",
	} {
		path := filepath.Join(dir, "install.json")
		if err := os.WriteFile(path, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		if got := ReadLanguage(path); got != want {
			t.Errorf("%s reads as %q, want %q", body, got, want)
		}
	}
	if got := ReadLanguage(filepath.Join(dir, "missing.json")); got != "" {
		t.Errorf("a missing file reads as %q", got)
	}
}

func TestASharedFileThatRefusesTheSwitchKeepsItsValue(t *testing.T) {
	dir := t.TempDir()
	s := Open(filepath.Join(dir, "arrowloop.json"))
	// A folder where the file should be cannot be written as a file.
	shared := filepath.Join(dir, "settings.json")
	if err := os.Mkdir(shared, 0o755); err != nil {
		t.Fatal(err)
	}
	s.KeepAutoUpdateIn(shared)

	if err := s.Set(Settings{Tray: true, AutoUpdate: false}); err == nil {
		t.Error("a refused write reported no error")
	}
	if !s.Get().AutoUpdate {
		t.Error("the page shows updates off although the file still says on")
	}
}

func TestAPauseSurvivesARestart(t *testing.T) {
	config := filepath.Join(t.TempDir(), "arrowloop.json")
	if err := Open(config).SetPaused(true); err != nil {
		t.Fatalf("pause: %v", err)
	}
	if !Open(config).Get().Paused {
		t.Error("a paused app starts syncing again after a restart")
	}
}

// The page sends back everything it read, and a pause set from the tray after
// the page loaded would otherwise be undone by the next unrelated switch.
func TestTheSettingsPageCannotResumeAPause(t *testing.T) {
	s := Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	if err := s.SetPaused(true); err != nil {
		t.Fatalf("pause: %v", err)
	}
	if err := s.Set(Settings{Tray: true, MinimiseToTray: true, Paused: false}); err != nil {
		t.Fatalf("set: %v", err)
	}
	got := s.Get()
	if !got.Paused {
		t.Error("saving the settings page resumed a paused app")
	}
	if !got.MinimiseToTray {
		t.Errorf("the page's own change was lost: %+v", got)
	}

	if err := s.SetPaused(false); err != nil {
		t.Fatalf("resume: %v", err)
	}
	if err := s.Set(Settings{Tray: true, Paused: true}); err != nil {
		t.Fatalf("set: %v", err)
	}
	if s.Get().Paused {
		t.Error("saving the settings page paused the app")
	}
}

func TestTheTrayWordsSurviveARestart(t *testing.T) {
	config := filepath.Join(t.TempDir(), "arrowloop.json")
	if got := Open(config).Words(); !reflect.DeepEqual(got, DefaultWords()) {
		t.Fatalf("a first start has no English words: %+v", got)
	}

	german := Words{Open: "Öffnen", SyncNow: "Sync erzwingen", Pause: "Sync pausieren",
		Resume: "Sync fortsetzen", Quit: "Beenden", Paused: "Sync ist pausiert",
		Running: "laufende Jobs: {count}", Done: "fertig",
		Failures: map[string]string{"permissionDenied": "Der Zugriff wurde verweigert."}}
	if err := Open(config).SetWords(german); err != nil {
		t.Fatalf("set words: %v", err)
	}
	again := Open(config)
	if !reflect.DeepEqual(again.Words(), german) {
		t.Errorf("the menu would start in English again: %+v", again.Words())
	}
	if again.Get() != Default() {
		t.Errorf("storing the words changed the settings: %+v", again.Get())
	}
}

func TestAWatcherHearsEveryChange(t *testing.T) {
	s := Open(filepath.Join(t.TempDir(), "arrowloop.json"))
	var seen []bool
	// Reading the store from inside the watcher is what the desktop shell does.
	s.Watch(func() { seen = append(seen, s.Get().Paused) })

	if err := s.Set(Settings{Tray: true}); err != nil {
		t.Fatalf("set: %v", err)
	}
	if err := s.SetPaused(true); err != nil {
		t.Fatalf("pause: %v", err)
	}
	if err := s.SetWords(DefaultWords()); err != nil {
		t.Fatalf("words: %v", err)
	}
	if len(seen) != 3 {
		t.Fatalf("the watcher heard %d of 3 changes", len(seen))
	}
	if seen[0] || !seen[1] {
		t.Errorf("the watcher saw a stale pause: %v", seen)
	}
}

func TestTheTrayWindowKeepsItsSizeAcrossARestart(t *testing.T) {
	dir := t.TempDir()
	config := filepath.Join(dir, "arrowloop.json")

	fresh := Open(config)
	if _, ok := fresh.ActivitySize(); ok {
		t.Fatal("a window nobody resized reports a size of its own")
	}
	if err := fresh.SetActivitySize(Size{Width: 420, Height: 640}); err != nil {
		t.Fatalf("set size: %v", err)
	}
	// A settings change rewrites the file and must not drop the size.
	if err := fresh.Set(Settings{Tray: true, CloseToTray: true}); err != nil {
		t.Fatalf("set: %v", err)
	}

	again := Open(config)
	got, ok := again.ActivitySize()
	if !ok || got != (Size{Width: 420, Height: 640}) {
		t.Errorf("the size came back as %+v, %v", got, ok)
	}
	if !again.Get().CloseToTray {
		t.Errorf("the size cost the settings: %+v", again.Get())
	}
}

func TestTheMainWindowKeepsItsPlaceAcrossARestart(t *testing.T) {
	config := filepath.Join(t.TempDir(), "arrowloop.json")

	fresh := Open(config)
	if _, ok := fresh.MainPlace(); ok {
		t.Fatal("a window nobody has seen yet reports a place")
	}
	want := Place{X: 40, Y: 60, Placed: true, Width: 1400, Height: 900, Maximised: true}
	if err := fresh.SetMainPlace(want); err != nil {
		t.Fatalf("set place: %v", err)
	}
	if err := fresh.Set(Settings{Tray: true}); err != nil {
		t.Fatalf("set: %v", err)
	}
	if got, ok := Open(config).MainPlace(); !ok || got != want {
		t.Errorf("the place came back as %+v, %v", got, ok)
	}
}

// An update ends the program without asking it, so where the main window was
// has to be on disk before that.
func TestAWindowInTheTrayIsStillThereAfterARestart(t *testing.T) {
	dir := t.TempDir()
	config := filepath.Join(dir, "arrowloop.json")

	fresh := Open(config)
	if fresh.InTray() {
		t.Fatal("a fresh install starts with its window in the tray")
	}
	if err := fresh.SetInTray(true); err != nil {
		t.Fatalf("to the tray: %v", err)
	}
	if err := fresh.Set(Settings{Tray: true, MinimiseToTray: true}); err != nil {
		t.Fatalf("set: %v", err)
	}
	if !Open(config).InTray() {
		t.Fatal("the window was in the tray, and the next start does not know")
	}

	if err := fresh.SetInTray(false); err != nil {
		t.Fatalf("back out: %v", err)
	}
	if Open(config).InTray() {
		t.Error("the window came back out, and the next start still hides it")
	}
}

func TestAFindingIsSaidInTheInterfaceWordsOrInEnglish(t *testing.T) {
	german := Words{Held: "„{job}“ ist angehalten: {what}", KindDelete: "Massenlöschung"}
	if got := german.Found("fotos", "delete", true); got != "„fotos“ ist angehalten: Massenlöschung" {
		t.Errorf("a held job reads %q", got)
	}
	// An interface from before the findings handed over none of these words.
	if got := (Words{}).Found("fotos", "overdue", false); got != `A note about "fotos": Overdue` {
		t.Errorf("without words a note reads %q, want it in English", got)
	}
}

func TestEveryKindOfNoteSaysWhatWasFound(t *testing.T) {
	for _, kind := range []string{"delete", "change", "empty", "failing", "overdue", "unusual", "differs", "waiting", "damaged"} {
		if got := (Words{}).Found("fotos", kind, false); strings.HasSuffix(got, ": ") {
			t.Errorf("a note of the kind %s reads %q", kind, got)
		}
	}
}

func TestAnUnusualRunNoteSaysWhatWasFound(t *testing.T) {
	german := Words{Note: "Ein Hinweis zu „{job}“", KindUnusual: "Ungewöhnlicher Lauf"}
	if got := german.Found("fotos", "unusual", false); got != "Ein Hinweis zu „fotos“: Ungewöhnlicher Lauf" {
		t.Errorf("an unusual run reads %q", got)
	}
	if got := (Words{}).Found("fotos", "unusual", false); got != `A note about "fotos": Unusual run` {
		t.Errorf("without words an unusual run reads %q, want it in English", got)
	}
}

func TestAFailingJobIsToldWhyAsTheHistorySaysIt(t *testing.T) {
	german := Words{
		Failures: map[string]string{
			"permissionDenied":       "Der Zugriff wurde verweigert.",
			"permissionDenied.right": "Der Zugriff auf die rechte Seite wurde verweigert.",
			"leftTwice":              "Einige Dateien ließen sich zwei Läufe hintereinander nicht übertragen.",
		},
		EngineSaid: "Meldung des Motors:",
	}
	cases := map[string]struct{ detail, want string }{
		"a kind with a side": {
			"the last 3 runs failed: the right side could not be listed: open /backup: permission denied",
			"Der Zugriff auf die rechte Seite wurde verweigert.",
		},
		"files left twice": {
			"the last 3 runs failed: left for later in two runs in a row: a.conf (Copy failed: disk full.)",
			"Einige Dateien ließen sich zwei Läufe hintereinander nicht übertragen. a.conf (Copy failed: disk full.)",
		},
		"a kind with no sentence": {
			"the last 3 runs failed: something nobody planned for",
			"Meldung des Motors: the last 3 runs failed: something nobody planned for",
		},
	}
	for name, c := range cases {
		if got := german.Failed(c.detail); got != c.want {
			t.Errorf("%s reads %q, want %q", name, got, c.want)
		}
	}
	// An interface from before this handed over no sentences.
	denied := "the last 3 runs failed: open /backup: permission denied"
	if got := (Words{}).Failed(denied); got != "The engine reported: "+denied {
		t.Errorf("without words the reason reads %q, want the engine's English", got)
	}
}
