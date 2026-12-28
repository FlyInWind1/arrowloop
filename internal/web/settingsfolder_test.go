package web_test

import (
	"bytes"
	"encoding/json"
	"maps"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	_ "github.com/rclone/rclone/backend/combine"
	_ "github.com/rclone/rclone/backend/crypt"
	_ "github.com/rclone/rclone/backend/union"
	"github.com/rclone/rclone/fs/config/obscure"

	"github.com/junkerderprovinz/arrowloop/internal/pairing"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

// windowOn serves h's interface as a window of another instance reaches it.
func windowOn(t *testing.T, h *harness) *harness {
	t.Helper()
	store, err := pairing.Open(h.dir, bytes.Repeat([]byte{3}, 32))
	if err != nil {
		t.Fatal(err)
	}
	s := &web.Server{History: h.history, Runner: h.runner, Pairing: store}
	return servedAs(t, h, web.RemoteUI(s))
}

// programOn serves h's interface to a program that sends the API token.
func programOn(t *testing.T, h *harness) *harness {
	t.Helper()
	const token = "a-long-random-token"
	t.Setenv(web.APITokenEnv, token)
	s := &web.Server{History: h.history, Runner: h.runner}
	protected := s.Protect(s.Handler())
	return servedAs(t, h, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Header.Set("X-Arrowloop-Token", token)
		protected.ServeHTTP(w, r)
	}))
}

func servedAs(t *testing.T, h *harness, handler http.Handler) *harness {
	t.Helper()
	srv := httptest.NewServer(handler)
	t.Cleanup(srv.Close)
	as := *h
	as.srv = srv
	return &as
}

func (h *harness) add(t *testing.T, job map[string]any) (int, string) {
	t.Helper()
	body, err := json.Marshal(job)
	if err != nil {
		t.Fatal(err)
	}
	resp := h.post(t, "/api/jobs", string(body))
	defer resp.Body.Close()
	var said bytes.Buffer
	_, _ = said.ReadFrom(resp.Body)
	return resp.StatusCode, said.String()
}

// waysInto are sides that land on dir, each by another way.
func waysInto(t *testing.T, dir string) map[string]string {
	t.Helper()
	slashed := filepath.ToSlash(dir)
	above, name := filepath.ToSlash(filepath.Dir(dir)), filepath.Base(dir)
	return map[string]string{
		"plain":   slashed,
		"below":   slashed + "/state",
		"above":   above,
		"local":   ":local:" + slashed,
		"alias":   `:alias,remote="` + slashed + `":`,
		"crypt":   `:crypt,filename_encryption=off,password=` + obscure.MustObscure("x") + `,remote="` + above + `":` + name,
		"union":   `:union,upstreams="` + above + `:ro":` + name,
		"combine": `:combine,upstreams="own=` + slashed + `":own/state`,
		"nested":  `:alias,remote=":local:` + slashed + `":`,
	}
}

func TestOnlyTheOwnerMakesAJobOnTheSettingsFolder(t *testing.T) {
	config, left, _ := apart(t)
	h := engineFor(t, config)
	ownFolder(t, h)
	for who, as := range map[string]*harness{"a window": windowOn(t, h), "a program": programOn(t, h)} {
		for way, side := range waysInto(t, h.dir) {
			for _, key := range []string{"left", "right"} {
				job := map[string]any{"name": "grab " + way, "left": filepath.ToSlash(left) + "/a", "right": filepath.ToSlash(left) + "/b"}
				job[key] = side
				if status, said := as.add(t, job); status != http.StatusBadRequest || !strings.Contains(said, "settings") {
					t.Errorf("%s made a job with the %s side %s: %d %s", who, key, side, status, said)
				}
			}
		}
		job := map[string]any{"name": who, "left": filepath.ToSlash(left) + "/a", "right": filepath.ToSlash(left) + "/b"}
		if status, said := as.add(t, job); status != http.StatusCreated {
			t.Errorf("%s could not make a job on other folders: %d %s", who, status, said)
		}
	}
	job := map[string]any{"name": "backup", "left": filepath.ToSlash(h.dir), "right": filepath.ToSlash(left) + "/backup"}
	if status, said := h.add(t, job); status != http.StatusCreated {
		t.Errorf("the owner could not back the settings folder up: %d %s", status, said)
	}
}

func jobsOf(t *testing.T, h *harness) []map[string]any {
	t.Helper()
	var doc struct {
		Jobs []map[string]any `json:"jobs"`
	}
	h.get(t, "/api/config", &doc)
	return doc.Jobs
}

func (h *harness) saveJobs(t *testing.T, jobs ...map[string]any) (int, string) {
	t.Helper()
	body, err := json.Marshal(map[string]any{"jobs": jobs})
	if err != nil {
		t.Fatal(err)
	}
	resp, said := h.put(t, "/api/config", string(body))
	return resp.StatusCode, said
}

func TestAWindowPointsNoJobAtTheSettingsFolder(t *testing.T) {
	h := newHarness(t)
	ownFolder(t, h)
	window := windowOn(t, h)
	job := jobsOf(t, window)[0]

	job["schedule"] = "0 5 * * *"
	if status, said := window.saveJobs(t, job); status != http.StatusOK {
		t.Fatalf("the schedule of a job that lies in the settings folder already = %d %s", status, said)
	}
	outside := filepath.ToSlash(t.TempDir())
	job["right"] = outside
	if status, said := window.saveJobs(t, job); status != http.StatusBadRequest || !strings.Contains(said, `"group-side-private"`) {
		t.Errorf("sending the settings folder elsewhere = %d %s, want it refused", status, said)
	}
	job["left"] = filepath.ToSlash(t.TempDir())
	if status, said := window.saveJobs(t, job); status != http.StatusOK {
		t.Errorf("pointing the job away from the settings folder = %d %s", status, said)
	}
}

func TestAWindowPointsNoTargetOfAJobAtTheSettingsFolder(t *testing.T) {
	config, _, right := apart(t)
	h := engineFor(t, config)
	ownFolder(t, h)
	alias := func(dir string) string {
		body, _ := json.Marshal(map[string]any{"type": "alias", "settings": map[string]string{"remote": filepath.ToSlash(dir)}})
		return string(body)
	}
	if resp, said := h.put(t, "/api/remotes/shelf", alias(right)); resp.StatusCode != http.StatusOK {
		t.Fatalf("saving the target: %s %s", resp.Status, said)
	}
	if status, said := h.add(t, map[string]any{"name": "shelved", "left": filepath.ToSlash(right) + "/a", "right": "shelf:b"}); status != http.StatusCreated {
		t.Fatalf("a job on the target = %d %s", status, said)
	}
	window := windowOn(t, h)
	if resp, said := window.put(t, "/api/remotes/shelf", alias(h.dir)); resp.StatusCode != http.StatusBadRequest || !strings.Contains(said, "settings") {
		t.Errorf("pointing the target at the settings folder: %s %s", resp.Status, said)
	}
	if resp, said := window.put(t, "/api/remotes/shelf", alias(filepath.Dir(right))); resp.StatusCode != http.StatusOK {
		t.Errorf("pointing the target elsewhere: %s %s", resp.Status, said)
	}
}

func TestAWindowNeitherSeesNorRedirectsTheCommandsOfAJob(t *testing.T) {
	h := engineFor(t, withCommands)
	window := windowOn(t, h)
	job := jobsOf(t, window)[0]
	if _, shown := job["after"]; shown {
		t.Errorf("the window reads the job as %v, want it without its command", job)
	}

	before := readFile(t, h.configPath)
	for key, value := range map[string]string{
		"left":  filepath.ToSlash(filepath.Join(h.left, "sub")),
		"right": filepath.ToSlash(filepath.Join(h.right, "sub")),
		"name":  "pictures",
	} {
		changed := maps.Clone(job)
		changed[key] = value
		if status, said := window.saveJobs(t, changed); status != http.StatusBadRequest || !strings.Contains(said, `"group-commands"`) {
			t.Errorf("changing %s of a job with commands = %d %s, want 400 group-commands", key, status, said)
		}
	}
	renamed := maps.Clone(job)
	delete(renamed, "id")
	renamed["left"] = filepath.ToSlash(filepath.Join(h.left, "sub"))
	if status, said := window.saveJobs(t, renamed); status != http.StatusBadRequest {
		t.Errorf("changing a side of the job sent without its id = %d %s", status, said)
	}
	if after := readFile(t, h.configPath); after != before {
		t.Errorf("a refused save changed the file:\n%s", after)
	}

	job["schedule"] = "0 5 * * *"
	status, said := window.saveJobs(t, job)
	if status != http.StatusOK || strings.Contains(said, "example.invalid") {
		t.Errorf("changing the schedule = %d %s, want it saved and the command left out", status, said)
	}
	if file := readFile(t, h.configPath); !strings.Contains(file, `"0 5 * * *"`) || !strings.Contains(file, "curl https://example.invalid") {
		t.Errorf("the file after the save:\n%s\nwant the new schedule and the command it had", file)
	}
}

// inline is an engine whose job writes to a server named with its login in
// the side itself.
const inline = `{"jobs":[{"id":"job-inline","name":"photos","left":"%[1]s/left","right":":sftp,host=nas.lan,user=ana,pass=hunter2:/photos","state":"%[1]s/photos.db","quietPeriod":"0s"}]}`

func TestALoginInASideStaysWithTheOwner(t *testing.T) {
	h := engineFor(t, inline)
	for who, as := range map[string]*harness{"a window": windowOn(t, h), "a program": programOn(t, h)} {
		resp, said := as.read(t, "/api/jobs")
		if resp != http.StatusOK || strings.Contains(said, "hunter2") || !strings.Contains(said, ":sftp:/photos") {
			t.Errorf("%s lists the jobs as %d %s", who, resp, said)
		}
	}
	window := windowOn(t, h)
	job := jobsOf(t, window)[0]
	if job["right"] != ":sftp:/photos" {
		t.Errorf("a window reads the side as %v", job["right"])
	}
	job["schedule"] = "0 5 * * *"
	if status, said := window.saveJobs(t, job); status != http.StatusOK || strings.Contains(said, "hunter2") {
		t.Errorf("saving the job from a window = %d %s", status, said)
	}
	if file := readFile(t, h.configPath); !strings.Contains(file, "pass=hunter2") || !strings.Contains(file, "0 5 * * *") {
		t.Errorf("the file after the save:\n%s\nwant the login it had and the new schedule", file)
	}
	if _, said := h.read(t, "/api/jobs"); !strings.Contains(said, "hunter2") {
		t.Errorf("the owner lists the jobs as %s", said)
	}
}

func (h *harness) read(t *testing.T, path string) (int, string) {
	t.Helper()
	resp, err := h.srv.Client().Get(h.srv.URL + path)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	var said bytes.Buffer
	_, _ = said.ReadFrom(resp.Body)
	return resp.StatusCode, said.String()
}

func TestAPairedInstanceKeepsTheLoginInASideItOnlySeesWithout(t *testing.T) {
	a, b, _, bID := pairedPair(t, inline)
	got := openOn(t, a, bID, "photos")
	if got.Job["right"] != ":sftp:/photos" {
		t.Errorf("the side as opened = %v", got.Job["right"])
	}
	got.Job["schedule"] = "0 5 * * *"
	if status, body := saveOn(t, a, bID, "photos", got.Job); status != http.StatusOK || strings.Contains(body, "hunter2") {
		t.Errorf("save = %d %s", status, body)
	}
	if file := readFile(t, b.configPath); !strings.Contains(file, "pass=hunter2") || !strings.Contains(file, "0 5 * * *") {
		t.Errorf("the owner's file after the save:\n%s", file)
	}
}

func TestAPairedInstancePointsNoJobAtAFolderAboveTheSettings(t *testing.T) {
	config, left, right := apart(t)
	around := filepath.ToSlash(filepath.Dir(filepath.Dir(left)))
	jobs := strings.Replace(config, `]}`, `,{"name":"all","left":"`+around+`","right":"`+filepath.ToSlash(right)+`/all","state":"%[1]s/all.db","quietPeriod":"0s","disabled":true}]}`, 1)
	a, b, _, bID := pairedPair(t, jobs)
	ownFolder(t, b.harness)
	if err := remotes.Save("vault", "crypt", map[string]string{"remote": around, "password": "x", "filename_encryption": "off"}); err != nil {
		t.Fatal(err)
	}
	got := openOn(t, a, bID, "photos")
	for _, side := range []string{around, "vault:"} {
		changed := maps.Clone(got.Job)
		changed["left"] = side
		if status, body := saveOn(t, a, bID, "photos", changed); status != http.StatusBadRequest || !strings.Contains(body, `"group-side-private"`) {
			t.Errorf("the side %s = %d %s, want it refused", side, status, body)
		}
	}
	all := openOn(t, a, bID, "all")
	all.Job["right"] = filepath.ToSlash(left) + "/elsewhere"
	if status, body := saveOn(t, a, bID, "all", all.Job); status != http.StatusBadRequest || !strings.Contains(body, `"group-side-private"`) {
		t.Errorf("sending the folder around the settings elsewhere = %d %s, want it refused", status, body)
	}
	if status, body := a.send(t, http.MethodGet, "/api/instances/"+bID+"/browse?path="+around, ""); status != http.StatusOK {
		t.Errorf("browsing the folder around the settings = %d %s", status, body)
	}
}

func TestAnotherAppCreatesNoJobIntoAFolderThatHoldsFiles(t *testing.T) {
	shelf := t.TempDir()
	write(t, shelf, "Movies/old.mkv", "kept")
	if err := os.Mkdir(filepath.Join(shelf, "Empty"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := remotes.Save("shelf", "alias", map[string]string{"remote": filepath.ToSlash(shelf)}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = remotes.Delete("shelf") })
	h := newHarness(t)
	loader, engineID := creatorOf(t, h)
	for name, want := range map[string]string{"Movies": "name_taken", "Empty": "", "Fresh": ""} {
		body := map[string]string{"name": name, "source": "/mnt/user/downloads/x", "target": "remote:shelf", "mode": "mirror"}
		err := act(t, loader, engineID, "jobs.create", body, nil)
		if refusal(err) != want || want == "" && err != nil {
			t.Errorf("a job into %s: %v, want %q", name, err, want)
		}
	}
}

func TestASideFromTheGroupFollowsNoLinkOffItsDrive(t *testing.T) {
	config, left, _ := apart(t)
	drive := t.TempDir()
	marker, err := volume.Mark(drive, "Stick")
	if err != nil {
		t.Fatal(err)
	}
	was := volume.Candidates
	volume.Candidates = func() []string { return []string{drive} }
	t.Cleanup(func() { volume.Candidates = was })
	if err := web.Link(left, filepath.Join(drive, "away")); err != nil {
		t.Skipf("this system makes no links here: %v", err)
	}
	a, _, _, bID := pairedPair(t, config)
	volume.Attached()
	got := openOn(t, a, bID, "photos")
	got.Job["right"] = "volume:" + marker.ID + "/away"
	if status, body := saveOn(t, a, bID, "photos", got.Job); status != http.StatusBadRequest || !strings.Contains(body, `"group-side-outside"`) {
		t.Errorf("a link that leads off the drive = %d %s, want it refused", status, body)
	}
	got.Job["right"] = "volume:" + marker.ID + "/photos"
	if status, body := saveOn(t, a, bID, "photos", got.Job); status != http.StatusOK {
		t.Errorf("a folder on the drive = %d %s", status, body)
	}
}

func TestOnlyTheOwnerNamesAServerInASide(t *testing.T) {
	h := engineFor(t, inline)
	if err := remotes.Save("nas", "webdav", map[string]string{"url": "https://dav.example.invalid/", "vendor": "other", "user": "ana", "pass": "hunter2"}); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = remotes.Delete("nas") })
	window := windowOn(t, h)
	stored := jobsOf(t, window)[0]
	before := readFile(t, h.configPath)
	const said = "names a server with settings of its own"

	servers := []string{
		"nas,url='https://elsewhere.invalid/':photos",
		":webdav,url='https://elsewhere.invalid/':photos",
		":sftp,host=elsewhere.invalid:/photos",
		" nas,url='https://elsewhere.invalid/':photos",
	}
	for _, server := range servers {
		for _, key := range []string{"left", "right"} {
			fresh := map[string]any{"name": "fresh", "left": filepath.ToSlash(h.left) + "/a", "right": filepath.ToSlash(h.left) + "/b"}
			fresh[key] = server
			for who, as := range map[string]*harness{"a window": window, "a program": programOn(t, h)} {
				if status, answer := as.add(t, fresh); status != http.StatusBadRequest || !strings.Contains(answer, said) {
					t.Errorf("%s made a job with the %s side %s: %d %s", who, key, server, status, answer)
				}
			}
			if status, answer := window.saveJobs(t, stored, fresh); status != http.StatusBadRequest || !strings.Contains(answer, said) {
				t.Errorf("a window saved a job with the %s side %s: %d %s", key, server, status, answer)
			}
			changed := maps.Clone(stored)
			changed[key] = server
			if status, answer := window.saveJobs(t, changed); status != http.StatusBadRequest || !strings.Contains(answer, said) {
				t.Errorf("a window changed the %s side to %s: %d %s", key, server, status, answer)
			}
		}
	}
	if after := readFile(t, h.configPath); after != before {
		t.Errorf("a refused save changed the file:\n%s", after)
	}

	stored["left"] = "nas:photos"
	if status, answer := window.saveJobs(t, stored); status != http.StatusOK {
		t.Errorf("a saved target beside the server the job has already = %d %s", status, answer)
	}
	if file := readFile(t, h.configPath); !strings.Contains(file, "pass=hunter2") {
		t.Errorf("the file after the save:\n%s\nwant the server it had", file)
	}
	owned := map[string]any{"name": "owned", "left": filepath.ToSlash(h.left) + "/a", "right": servers[0]}
	if status, answer := h.add(t, owned); status != http.StatusCreated {
		t.Errorf("the owner could not name a server in a side: %d %s", status, answer)
	}
}

// withBackups is config with the automatic backups in a folder of their own.
func withBackups(t *testing.T, config string) (string, string) {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "kept", "backups")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	return strings.TrimSuffix(config, "}") + `,"autoBackup":{"folder":"` + filepath.ToSlash(dir) + `"}}`, dir
}

func TestOnlyTheOwnerMakesAJobOnTheBackupFolder(t *testing.T) {
	config, left, _ := apart(t)
	config, backups := withBackups(t, config)
	h := engineFor(t, config)
	away := filepath.ToSlash(left) + "/away"
	for who, as := range map[string]*harness{"a window": windowOn(t, h), "a program": programOn(t, h)} {
		for _, side := range []string{backups, filepath.Dir(backups), ":local:" + filepath.ToSlash(backups)} {
			job := map[string]any{"name": "grab", "left": filepath.ToSlash(side), "right": away}
			if status, said := as.add(t, job); status != http.StatusBadRequest || !strings.Contains(said, "settings") {
				t.Errorf("%s made a job from %s: %d %s", who, side, status, said)
			}
		}
	}
	job := map[string]any{"name": "copies", "left": filepath.ToSlash(backups), "right": away}
	if status, said := h.add(t, job); status != http.StatusCreated {
		t.Errorf("the owner could not send the backups elsewhere: %d %s", status, said)
	}
}

func TestAPairedInstancePointsNoJobAtTheBackupFolder(t *testing.T) {
	config, _, _ := apart(t)
	config, backups := withBackups(t, config)
	config = strings.Replace(config, `}],`, `},{"name":"copies","left":"`+filepath.ToSlash(filepath.Dir(backups))+`","right":"`+filepath.ToSlash(t.TempDir())+`","state":"%[1]s/copies.db","quietPeriod":"0s","disabled":true}],`, 1)
	a, _, _, bID := pairedPair(t, config)
	got := openOn(t, a, bID, "photos")
	got.Job["left"] = filepath.ToSlash(backups)
	if status, body := saveOn(t, a, bID, "photos", got.Job); status != http.StatusBadRequest || !strings.Contains(body, `"group-side-private"`) {
		t.Errorf("a job on the backup folder = %d %s, want it refused", status, body)
	}
	copies := openOn(t, a, bID, "copies")
	copies.Job["schedule"] = "0 5 * * *"
	if status, body := saveOn(t, a, bID, "copies", copies.Job); status != http.StatusOK {
		t.Errorf("a new schedule for the owner's job around that folder = %d %s", status, body)
	}
}
