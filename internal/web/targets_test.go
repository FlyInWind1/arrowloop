package web_test

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"

	_ "github.com/rclone/rclone/backend/http"
	_ "github.com/rclone/rclone/backend/jottacloud"
	_ "github.com/rclone/rclone/backend/s3"
	_ "github.com/rclone/rclone/backend/sftp"
	_ "github.com/rclone/rclone/backend/smb"
	_ "github.com/rclone/rclone/backend/webdav"
	"github.com/rclone/rclone/fs/config"
	"golang.org/x/crypto/ssh"

	"github.com/junkerderprovinz/arrowloop/internal/certpin"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
	"github.com/junkerderprovinz/arrowloop/internal/volume"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

type volumeList struct {
	Volumes []struct {
		ID       string `json:"id"`
		Label    string `json:"label"`
		Mount    string `json:"mount"`
		Attached bool   `json:"attached"`
		Path     string `json:"path"`
	} `json:"volumes"`
}

// Plug a disk in, give it a name and get back the string a job stores, without
// anybody typing the identity.
func TestMarkingADriveThroughTheScreen(t *testing.T) {
	h := newHarness(t)
	drive := t.TempDir()
	realCandidates := volume.Candidates
	volume.Candidates = func() []string { return []string{drive} }
	t.Cleanup(func() { volume.Candidates = realCandidates })

	resp := h.post(t, "/api/volumes", `{"mount":`+quote(drive)+`,"label":"Backup drive"}`)
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("marking a drive: %s", resp.Status)
	}
	var marked struct {
		ID   string `json:"id"`
		Path string `json:"path"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&marked); err != nil {
		t.Fatalf("decode: %v", err)
	}
	if marked.Path != "volume:"+marked.ID {
		t.Fatalf("the screen was given %q, which is not what a job stores", marked.Path)
	}

	var list volumeList
	h.get(t, "/api/volumes", &list)
	if len(list.Volumes) != 1 || !list.Volumes[0].Attached || list.Volumes[0].Label != "Backup drive" {
		t.Fatalf("the marked drive is not listed as attached: %+v", list.Volumes)
	}

	// Unplugged: still listed, still named, no longer attached.
	unplugged := filepath.Join(t.TempDir(), "unplugged")
	if err := os.Rename(drive, unplugged); err != nil {
		t.Fatalf("unplug: %v", err)
	}
	volume.Candidates = func() []string { return nil }
	h.get(t, "/api/volumes", &list)
	if len(list.Volumes) != 1 {
		t.Fatalf("an unplugged drive vanished from the list: %+v", list.Volumes)
	}
	if list.Volumes[0].Attached {
		t.Error("an unplugged drive is listed as attached")
	}
	if list.Volumes[0].Label != "Backup drive" {
		t.Errorf("an unplugged drive lost its name and is listed as %q", list.Volumes[0].Label)
	}

	req, err := http.NewRequest(http.MethodDelete, h.srv.URL+"/api/volumes/"+marked.ID, nil)
	if err != nil {
		t.Fatalf("build the request: %v", err)
	}
	forgotten, err := h.srv.Client().Do(req)
	if err != nil {
		t.Fatalf("forget: %v", err)
	}
	forgotten.Body.Close()

	h.get(t, "/api/volumes", &list)
	if len(list.Volumes) != 0 {
		t.Errorf("a forgotten drive is still listed: %+v", list.Volumes)
	}
	// The marker stays on the disk, so plugging it back in brings it back.
	if _, err := os.Stat(filepath.Join(unplugged, ".arrowloop", "volume.json")); err != nil {
		t.Errorf("forgetting a drive deleted the marker on it: %v", err)
	}
}

// Inside a container every folder is bound in at a path its owner chose, so
// there is no drive to follow and registering one is not offered.
func TestAContainerOffersNoDriveToRegister(t *testing.T) {
	for deployment, want := range map[string]bool{"container": false, "server": true, "desktop": true} {
		h := newHarness(t)
		srv := httptest.NewServer((&web.Server{History: h.history, Runner: h.runner, Deployment: deployment}).Handler())
		t.Cleanup(srv.Close)
		resp, err := srv.Client().Get(srv.URL + "/api/volumes")
		if err != nil {
			t.Fatalf("GET: %v", err)
		}
		var got struct {
			Registering bool `json:"registering"`
			Letters     bool `json:"letters"`
		}
		err = json.NewDecoder(resp.Body).Decode(&got)
		resp.Body.Close()
		if err != nil {
			t.Fatalf("decode: %v", err)
		}
		if got.Registering != want {
			t.Errorf("%s: registering = %v, want %v", deployment, got.Registering, want)
		}
		if got.Letters != (runtime.GOOS == "windows") {
			t.Errorf("%s: letters = %v on %s", deployment, got.Letters, runtime.GOOS)
		}
	}
}

// The screen sends back a mount it was offered, spelled the way the browser
// left it, and that still counts as the offered drive.
func TestMarkingAcceptsAnOfferedDriveSpelledDifferently(t *testing.T) {
	h := newHarness(t)
	drive := t.TempDir()
	realCandidates := volume.Candidates
	volume.Candidates = func() []string { return []string{drive} }
	t.Cleanup(func() { volume.Candidates = realCandidates })

	resp := h.post(t, "/api/volumes", `{"mount":`+quote(drive+string(filepath.Separator))+`,"label":"Backup drive"}`)
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("marking an offered drive: %s", resp.Status)
	}
	if _, err := os.Stat(filepath.Join(drive, ".arrowloop", "volume.json")); err != nil {
		t.Errorf("the offered drive carries no marker: %v", err)
	}
}

// A marker outside the places a drive is looked for would never be found
// again, and writing it would let a request drop files into any folder.
func TestMarkingRefusesAFolderThatIsNoDrive(t *testing.T) {
	h := newHarness(t)
	drive := t.TempDir()
	elsewhere := t.TempDir()
	realCandidates := volume.Candidates
	volume.Candidates = func() []string { return []string{drive} }
	t.Cleanup(func() { volume.Candidates = realCandidates })

	resp := h.post(t, "/api/volumes", `{"mount":`+quote(elsewhere)+`,"label":"Not a drive"}`)
	resp.Body.Close()
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("marking a folder that is no drive answered %s", resp.Status)
	}
	if _, err := os.Stat(filepath.Join(elsewhere, ".arrowloop")); !os.IsNotExist(err) {
		t.Errorf("a refused folder was written to: %v", err)
	}
}

// A backend the binary does not carry would give a job that fails on its first
// run with a misleading error.
func TestTheBackendsOfferedAreTheOnesBuiltIn(t *testing.T) {
	h := newHarness(t)
	var got struct {
		Backends []struct {
			Name    string `json:"name"`
			Options []struct {
				Name     string `json:"name"`
				Required bool   `json:"required"`
				Secret   bool   `json:"secret"`
			} `json:"options"`
		} `json:"backends"`
	}
	h.get(t, "/api/remotes", &got)

	offered := map[string]bool{}
	for _, b := range got.Backends {
		offered[b.Name] = true
	}
	// The three the product promises beyond a plain local path.
	for _, want := range []string{"s3", "sftp", "smb"} {
		if !offered[want] {
			t.Errorf("%s is promised and not offered", want)
		}
	}
	if offered["local"] {
		t.Error("local is offered as a remote, which asks somebody to name the folder they are looking at")
	}
	// This test binary does not compile dropbox in.
	if offered["dropbox"] {
		t.Error("a backend this build cannot reach is offered")
	}

	// The promised ones come first; the registry alone would start with crypt.
	if len(got.Backends) == 0 || got.Backends[0].Name != "webdav" {
		var leading string
		if len(got.Backends) > 0 {
			leading = got.Backends[0].Name
		}
		t.Errorf("the list opens on %q rather than on a backend this product promises", leading)
	}

	for _, b := range got.Backends {
		if b.Name != "sftp" {
			continue
		}
		var checked int
		for _, o := range b.Options {
			if o.Name == "pass" || o.Name == "key_pem" {
				checked++
				if !o.Secret {
					t.Errorf("sftp %s is not marked as a secret", o.Name)
				}
			}
			if o.Name == "host" && o.Secret {
				t.Error("sftp host is marked as a secret, which would hide it from the person typing it")
			}
		}
		if checked != 2 {
			t.Errorf("only %d of the two sftp secrets were found at all", checked)
		}
	}
}

func TestASecretNeverLeavesTheProcess(t *testing.T) {
	h := newHarness(t)
	withRcloneConfig(t)

	body := `{"type":"sftp","settings":{"host":"backup.example","user":"reeve","pass":"the-real-password"}}`
	resp, said := h.put(t, "/api/remotes/backup", body)
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("saving a remote: %s %s", resp.Status, said)
	}

	var got struct {
		Remotes []struct {
			Name     string `json:"name"`
			Type     string `json:"type"`
			Settings []struct {
				Key    string `json:"key"`
				Value  string `json:"value"`
				Secret bool   `json:"secret"`
			} `json:"settings"`
		} `json:"remotes"`
	}
	h.get(t, "/api/remotes", &got)

	var found bool
	for _, r := range got.Remotes {
		if r.Name != "backup" {
			continue
		}
		found = true
		for _, s := range r.Settings {
			if strings.Contains(s.Value, "the-real-password") {
				t.Fatalf("the password came back over the wire in %s", s.Key)
			}
			switch s.Key {
			case "pass":
				if !s.Secret || s.Value != remotes.Placeholder {
					t.Errorf("a set password reported itself as %q, secret=%v", s.Value, s.Secret)
				}
			case "host":
				if s.Value != "backup.example" {
					t.Errorf("the host came back as %q", s.Value)
				}
			}
		}
	}
	if !found {
		t.Fatal("the saved remote is not listed")
	}

	// Sending the placeholder back with another edit leaves the password alone.
	edit := `{"type":"sftp","settings":{"host":"other.example","user":"reeve","pass":"` + remotes.Placeholder + `"}}`
	if resp, said = h.put(t, "/api/remotes/backup", edit); resp.StatusCode != http.StatusOK {
		t.Fatalf("editing the remote: %s %s", resp.Status, said)
	}

	raw := readRcloneConfig(t)
	if strings.Contains(raw, remotes.Placeholder) {
		t.Fatal("editing another field replaced the stored password with the placeholder")
	}
	if !strings.Contains(raw, "other.example") {
		t.Error("the edit did not take")
	}
}

// Adding a target under a name already in use would turn the existing one into
// a mix of both and point every job that uses it at the new server.
func TestAddingATargetRefusesANameInUse(t *testing.T) {
	h := newHarness(t)
	withRcloneConfig(t)

	first := `{"type":"s3","settings":{"provider":"AWS","region":"eu-central-1"}}`
	if resp, said := h.put(t, "/api/remotes/backup?new=1", first); resp.StatusCode != http.StatusOK {
		t.Fatalf("adding a target: %s %s", resp.Status, said)
	}

	second := `{"type":"sftp","settings":{"host":"backup.example"}}`
	resp, said := h.put(t, "/api/remotes/backup?new=1", second)
	if resp.StatusCode != http.StatusConflict {
		t.Fatalf("a second target under the same name answered %s %s", resp.Status, said)
	}
	raw := readRcloneConfig(t)
	if !strings.Contains(raw, "type = s3") || strings.Contains(raw, "backup.example") {
		t.Fatalf("the refused target changed the existing one:\n%s", raw)
	}

	// Editing the target keeps its name, and goes through.
	edit := `{"type":"s3","settings":{"provider":"AWS","region":"eu-west-1"}}`
	if resp, said := h.put(t, "/api/remotes/backup", edit); resp.StatusCode != http.StatusOK {
		t.Fatalf("editing the target: %s %s", resp.Status, said)
	}
	if !strings.Contains(readRcloneConfig(t), "eu-west-1") {
		t.Error("the edit did not take")
	}
}

func quote(s string) string {
	out, err := json.Marshal(s)
	if err != nil {
		panic(err)
	}
	return string(out)
}

// withRcloneConfig points rclone at a configuration file this test owns rather
// than the real rclone.conf of the machine running it.
func withRcloneConfig(t *testing.T) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "rclone.conf")
	if err := useRcloneConfig(path); err != nil {
		t.Fatal(err)
	}
	// Back to the package's own file, never to whatever was set before, which
	// could be the default path.
	t.Cleanup(func() {
		if err := useRcloneConfig(testRcloneConf); err != nil {
			t.Error(err)
		}
	})
	return path
}

func readRcloneConfig(t *testing.T) string {
	t.Helper()
	body, err := os.ReadFile(config.GetConfigPath())
	if err != nil {
		t.Fatalf("read the configuration: %v", err)
	}
	return string(body)
}

// The row's verdict is said in the reader's language, which needs the kind of
// failure and not only rclone's English.
func TestACheckThatFailsNamesTheKindOfFailure(t *testing.T) {
	h := newHarness(t)
	withRcloneConfig(t)

	// .invalid never resolves, so the answer comes without a network.
	settings := `{"host":"nowhere.invalid","user":"demo","pass":"demo"}`
	if resp, said := h.put(t, "/api/remotes/nowhere", `{"type":"sftp","settings":`+settings+`}`); resp.StatusCode != http.StatusOK {
		t.Fatalf("saving a target: %s %s", resp.Status, said)
	}

	asks := map[string]string{
		"/api/remotes/nowhere/check": `{}`,
		"/api/remotes-check":         `{"type":"sftp","settings":` + settings + `}`,
	}
	for path, request := range asks {
		resp := h.post(t, path, request)
		var got struct {
			OK      bool             `json:"ok"`
			Reason  string           `json:"reason"`
			Failure *failure.Failure `json:"failure"`
		}
		if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if got.OK || got.Reason == "" {
			t.Fatalf("%s: a host that does not exist answered ok=%v reason=%q", path, got.OK, got.Reason)
		}
		if got.Failure == nil || got.Failure.Code != failure.Unreachable {
			t.Errorf("%s: failure = %+v for %q, want %s", path, got.Failure, got.Reason, failure.Unreachable)
		}
	}
}

// A save signs in where the backend's setup does, and a sign-in that is
// refused says so as the test of the same settings would.
func TestASaveWhoseSignInIsRefusedNamesTheKindOfFailure(t *testing.T) {
	h := newHarness(t)
	withRcloneConfig(t)

	jotta := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet {
			json.NewEncoder(w).Encode(map[string]string{"token_endpoint": "http://" + r.Host + "/token"})
			return
		}
		http.Error(w, `{"error":"invalid_grant"}`, http.StatusUnauthorized)
	}))
	defer jotta.Close()
	login, _ := json.Marshal(map[string]string{"username": "me", "auth_token": "wrong", "well_known_link": jotta.URL})
	token := base64.RawURLEncoding.EncodeToString(login)

	resp, said := h.put(t, "/api/remotes/jotta?new=1", `{"type":"jottacloud","settings":{"token":`+quote(token)+`}}`)
	if resp.StatusCode != http.StatusBadRequest {
		t.Fatalf("a refused sign-in saved with %s %s", resp.Status, said)
	}
	var got struct {
		Error   string           `json:"error"`
		Failure *failure.Failure `json:"failure"`
	}
	if err := json.Unmarshal([]byte(said), &got); err != nil {
		t.Fatal(err)
	}
	if got.Error == "" || got.Failure == nil || got.Failure.Code != failure.SignInFailed {
		t.Errorf("the save answered %s, want the error with the failure %s", said, failure.SignInFailed)
	}
}

// A server whose certificate is not trusted shows the certificate, so the
// page can offer to trust it.
func TestACheckRefusedOverTheCertificateShowsTheCertificate(t *testing.T) {
	h := newHarness(t)
	withRcloneConfig(t)
	srv := httptest.NewTLSServer(http.NotFoundHandler())
	defer srv.Close()

	resp := h.post(t, "/api/remotes-check", `{"type":"webdav","settings":{"url":"`+srv.URL+`","vendor":"other"}}`)
	defer resp.Body.Close()
	var got struct {
		OK          bool               `json:"ok"`
		Failure     *failure.Failure   `json:"failure"`
		Certificate *certpin.Untrusted `json:"certificate"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
		t.Fatal(err)
	}
	if got.OK || got.Certificate == nil || got.Certificate.Fingerprint != certpin.Fingerprint(srv.Certificate().Raw) {
		t.Fatalf("the answer was ok=%v certificate=%+v, want the server's certificate", got.OK, got.Certificate)
	}
	if got.Failure == nil || got.Failure.Code != failure.CertificateUntrusted {
		t.Errorf("failure = %+v, want %s", got.Failure, failure.CertificateUntrusted)
	}
}

func TestACheckAsksForTheServersKeyBeforeItSignsIn(t *testing.T) {
	h := newHarness(t)
	withRcloneConfig(t)
	_, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	key, err := ssh.NewSignerFromKey(private)
	if err != nil {
		t.Fatal(err)
	}
	var signIns atomic.Int32
	server := &ssh.ServerConfig{PasswordCallback: func(ssh.ConnMetadata, []byte) (*ssh.Permissions, error) {
		signIns.Add(1)
		return nil, errors.New("no")
	}}
	server.AddHostKey(key)
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	defer ln.Close()
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				_, _, _, _ = ssh.NewServerConn(c, server)
			}()
		}
	}()
	_, port, _ := net.SplitHostPort(ln.Addr().String())

	ask := func(settings map[string]string) (got struct {
		OK         bool   `json:"ok"`
		HostKey    string `json:"hostKey"`
		HostKeyPin string `json:"hostKeyPin"`
	}) {
		t.Helper()
		body, _ := json.Marshal(map[string]any{"type": "sftp", "settings": settings})
		resp := h.post(t, "/api/remotes-check", string(body))
		defer resp.Body.Close()
		if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
			t.Fatal(err)
		}
		return got
	}
	settings := map[string]string{"host": "127.0.0.1", "port": port, "user": "demo", "pass": "demo"}
	first := ask(settings)
	if first.OK || first.HostKeyPin == "" || first.HostKey != ssh.FingerprintSHA256(key.PublicKey()) {
		t.Fatalf("the first check answered %+v, want the server's key to confirm", first)
	}
	if n := signIns.Load(); n != 0 {
		t.Fatalf("the password was sent %d times before the key was confirmed", n)
	}

	settings["host_keys"] = first.HostKeyPin
	if second := ask(settings); second.HostKeyPin != "" || signIns.Load() == 0 {
		t.Errorf("the confirmed check answered %+v after %d sign-ins, want it to sign in", second, signIns.Load())
	}
}

// The interface shows a job's commands without letting anybody set them, and
// a target's options hold to the same rule.
func TestATargetFromTheInterfaceCannotSetACommand(t *testing.T) {
	h := newHarness(t)
	withRcloneConfig(t)

	settings := `{"host":"127.0.0.1","user":"x","ssh":"arrowloop-no-such-program"}`
	resp := h.post(t, "/api/remotes-check", `{"type":"sftp","settings":`+settings+`}`)
	defer resp.Body.Close()
	var got struct {
		OK     bool   `json:"ok"`
		Reason string `json:"reason"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
		t.Fatal(err)
	}
	if got.OK || !strings.Contains(got.Reason, remotes.ErrCommand.Error()) {
		t.Errorf("the test of the form answered %+v", got)
	}
	resp, said := h.put(t, "/api/remotes/box?new=1", `{"type":"sftp","settings":`+settings+`}`)
	if resp.StatusCode != http.StatusBadRequest || !strings.Contains(said, remotes.ErrCommand.Error()) {
		t.Errorf("the save answered %s %s", resp.Status, said)
	}
}

// A provider that takes its key in the address has it quoted by every error
// of the connection.
func TestATestThatFailsQuotesNoKey(t *testing.T) {
	h := newHarness(t)
	resp := h.post(t, "/api/remotes-check", `{"type":"http","settings":{"url":"http://nowhere.invalid/?key=letmein"}}`)
	defer resp.Body.Close()
	var got struct {
		Reason string `json:"reason"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&got); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(got.Reason, "nowhere.invalid") || strings.Contains(got.Reason, "letmein") {
		t.Errorf("the test answered %q", got.Reason)
	}
}
