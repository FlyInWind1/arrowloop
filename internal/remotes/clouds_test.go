package remotes

import (
	"context"
	"encoding/base64"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/rclone/rclone/fs/config/obscure"
)

func TestACloudAddressGetsItsWebDAVPath(t *testing.T) {
	for _, c := range []struct{ vendor, typed, want string }{
		{"nextcloud", "https://cloud.example.com", "https://cloud.example.com/remote.php/dav/files/jo/"},
		{"nextcloud", " https://cloud.example.com/ ", "https://cloud.example.com/remote.php/dav/files/jo/"},
		{"nextcloud", "http://192.168.1.10:8080", "http://192.168.1.10:8080/remote.php/dav/files/jo/"},
		{"nextcloud", "https://example.com/nextcloud/", "https://example.com/nextcloud/remote.php/dav/files/jo/"},
		{"nextcloud", "https://cloud.example.com/index.php/apps/files/?dir=/Photos", "https://cloud.example.com/remote.php/dav/files/jo/"},
		{"nextcloud", "https://example.com/nextcloud/apps/dashboard/", "https://example.com/nextcloud/remote.php/dav/files/jo/"},
		{"nextcloud", "https://cloud.example.com/login", "https://cloud.example.com/remote.php/dav/files/jo/"},
		{"nextcloud", "https://cloud.example.com/remote.php/webdav/", "https://cloud.example.com/remote.php/dav/files/jo/"},
		{"nextcloud", "https://cloud.example.com/remote.php/webdav/Photos", "https://cloud.example.com/remote.php/dav/files/jo/Photos"},
		{"nextcloud", "https://cloud.example.com/remote.php/dav/", "https://cloud.example.com/remote.php/dav/files/jo/"},
		{"nextcloud", "https://cloud.example.com/remote.php/dav/files/", "https://cloud.example.com/remote.php/dav/files/jo/"},
		{"nextcloud", "https://cloud.example.com/remote.php/dav/files/else", "https://cloud.example.com/remote.php/dav/files/else"},
		{"nextcloud", "https://cloud.example.com/public.php/dav/files/abc", "https://cloud.example.com/public.php/dav/files/abc"},
		{"nextcloud", "cloud.example.com", "cloud.example.com"},
		{"owncloud", "https://cloud.example.com", "https://cloud.example.com/remote.php/webdav/"},
		{"owncloud", "https://cloud.example.com/remote.php/dav/files/jo/", "https://cloud.example.com/remote.php/dav/files/jo/"},
		{"infinitescale", "https://cloud.example.com", "https://cloud.example.com/remote.php/webdav/"},
		{"infinitescale", "https://cloud.example.com/files/spaces/personal/jo", "https://cloud.example.com/remote.php/webdav/"},
		{"infinitescale", "https://cloud.example.com/remote.php/webdav/Photos", "https://cloud.example.com/remote.php/webdav/Photos"},
		{"infinitescale", "https://cloud.example.com/dav/spaces/abc", "https://cloud.example.com/dav/spaces/abc"},
		{"other", "https://cloud.example.com", "https://cloud.example.com"},
	} {
		got := map[string]string{"vendor": c.vendor, "url": c.typed, "user": "jo"}
		CompleteAddress("webdav", got)
		if got["url"] != c.want {
			t.Errorf("%s at %q became %q, want %q", c.vendor, c.typed, got["url"], c.want)
		}
	}
}

func TestAUserNameIsEscapedInTheAddress(t *testing.T) {
	got := map[string]string{"vendor": "nextcloud", "url": "https://cloud.example.com", "user": "jo doe@example.com"}
	CompleteAddress("webdav", got)
	if want := "https://cloud.example.com/remote.php/dav/files/jo%20doe@example.com/"; got["url"] != want {
		t.Fatalf("got %q, want %q", got["url"], want)
	}
}

func TestANextcloudAddressWithoutAUserStaysAsTyped(t *testing.T) {
	got := map[string]string{"vendor": "nextcloud", "url": "https://cloud.example.com"}
	CompleteAddress("webdav", got)
	if got["url"] != "https://cloud.example.com" {
		t.Fatalf("got %q", got["url"])
	}
}

// With chunked uploads off, rclone reaches Nextcloud's older address too.
func TestTheOlderAddressStaysWithoutChunkedUploads(t *testing.T) {
	const older = "https://cloud.example.com/remote.php/webdav/"
	got := map[string]string{"vendor": "nextcloud", "url": older, "user": "jo", "nextcloud_chunk_size": "0"}
	CompleteAddress("webdav", got)
	if got["url"] != older {
		t.Fatalf("got %q", got["url"])
	}
}

// nextcloudServer knows one account, which signs in with its e-mail address
// and keeps its files under the ID jo-17.
func nextcloudServer(t *testing.T) string {
	t.Helper()
	login := "Basic " + base64.StdEncoding.EncodeToString([]byte("jo@example.com:letmein"))
	mux := http.NewServeMux()
	mux.HandleFunc("/ocs/v1.php/cloud/user", func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != login || r.Header.Get("OCS-APIRequest") != "true" {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		_, _ = w.Write([]byte(`{"ocs":{"meta":{"statuscode":100},"data":{"id":"jo-17"}}}`))
	})
	mux.HandleFunc("/remote.php/dav/files/jo-17/", answerFolder)
	srv := httptest.NewServer(mux)
	t.Cleanup(srv.Close)
	return srv.URL
}

func answerFolder(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	w.WriteHeader(http.StatusMultiStatus)
	_, _ = w.Write([]byte(`<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"><d:response><d:href>` + r.URL.Path +
		`</d:href><d:propstat><d:prop><d:resourcetype><d:collection/></d:resourcetype></d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat></d:response></d:multistatus>`))
}

func TestTheSetupAsksNextcloudForTheAccountsID(t *testing.T) {
	at := nextcloudServer(t)
	form := map[string]string{"vendor": "nextcloud", "url": at, "user": "jo@example.com", "pass": "letmein"}
	got, _, err := Setup(context.Background(), "webdav", form)
	if err != nil || got["url"] != at+"/remote.php/dav/files/jo-17/" {
		t.Fatalf("got %q (%v)", got["url"], err)
	}
	if !AsksServer("webdav", form) {
		t.Error("the setup goes online without saying so")
	}
	if AsksServer("webdav", got) {
		t.Error("a complete address is asked about again")
	}
}

func TestTheSetupTakesTheUserNameWhereNextcloudGivesNoID(t *testing.T) {
	at := nextcloudServer(t)
	got, _, err := Setup(context.Background(), "webdav", map[string]string{"vendor": "nextcloud", "url": at, "user": "jo", "pass": "wrong"})
	if err != nil || got["url"] != at+"/remote.php/dav/files/jo/" {
		t.Fatalf("got %q (%v)", got["url"], err)
	}
}

func TestANextcloudIsReachedByItsBareAddress(t *testing.T) {
	ownConfig(t)
	form := map[string]string{"vendor": "nextcloud", "url": nextcloudServer(t), "user": "jo@example.com", "pass": "letmein"}
	if _, err := Try(context.Background(), "", "webdav", form); err != nil {
		t.Fatal(err)
	}
}

// Some targets were saved with an address rclone never got through to. Their
// test completes it, and the saved password still belongs to that server.
func TestASavedPasswordFollowsItsAddressBeingCompleted(t *testing.T) {
	saved(t, "cloud", "webdav", map[string]string{"vendor": "nextcloud", "url": "https://example.invalid/remote.php/webdav/", "user": "jo", "pass": "letmein"})
	form, _, err := Setup(context.Background(), "webdav", map[string]string{
		"vendor": "nextcloud", "url": "https://example.invalid/remote.php/webdav/", "user": "jo", "pass": Placeholder,
	})
	if err != nil {
		t.Fatal(err)
	}
	got := connectionString("webdav", WithSavedSecrets("cloud", "webdav", form))
	if back, err := obscure.Reveal(valueIn(got, "pass")); err != nil || back != "letmein" {
		t.Fatalf("rclone would log in with %q (%v)", back, err)
	}
}

// webdavAt answers WebDAV at one path alone and a page of its own elsewhere,
// as a cloud's web interface does.
func webdavAt(t *testing.T, path string) string {
	t.Helper()
	login := "Basic " + base64.StdEncoding.EncodeToString([]byte("jo:letmein"))
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !strings.HasPrefix(r.URL.Path, path) {
			return
		}
		if r.Header.Get("Authorization") != login {
			http.Error(w, "no", http.StatusUnauthorized)
			return
		}
		answerFolder(w, r)
	}))
	t.Cleanup(srv.Close)
	return srv.URL
}

func TestTheSetupFindsWhereAServerKeepsItsWebdav(t *testing.T) {
	for _, path := range []string{"/remote.php/webdav/", "/webdav/", "/dav/", "/seafdav/"} {
		at := webdavAt(t, path)
		for _, vendor := range []string{"", "other"} {
			form := map[string]string{"vendor": vendor, "url": at, "user": "jo", "pass": "letmein"}
			got, _, err := Setup(context.Background(), "webdav", form)
			if err != nil || got["url"] != at+path {
				t.Errorf("vendor %q: got %q (%v), want %q", vendor, got["url"], err, at+path)
			}
			if !AsksServer("webdav", form) {
				t.Error("the setup goes online without saying so")
			}
		}
	}
}

func TestAWrongPasswordStillFindsTheWebdavPath(t *testing.T) {
	at := webdavAt(t, "/dav/")
	got, _, err := Setup(context.Background(), "webdav", map[string]string{"vendor": "other", "url": at, "user": "jo", "pass": "wrong"})
	if err != nil || got["url"] != at+"/dav/" {
		t.Fatalf("got %q (%v)", got["url"], err)
	}
}

func TestAWebdavAddressThatAnswersStaysAsTyped(t *testing.T) {
	for name, c := range map[string]struct{ served, typed, pass string }{
		"at the root":           {"/", "/", "letmein"},
		"with a wrong password": {"/", "", "wrong"},
		"with a path":           {"/dav/", "/files/", "letmein"},
		"nowhere":               {"/elsewhere/", "", "letmein"},
	} {
		at := webdavAt(t, c.served) + c.typed
		got, _, err := Setup(context.Background(), "webdav", map[string]string{"vendor": "other", "url": at, "user": "jo", "pass": c.pass})
		if err != nil || got["url"] != at {
			t.Errorf("%s: got %q (%v), want %q", name, got["url"], err, at)
		}
	}
}

func TestAnOxiCloudAddressGetsItsPath(t *testing.T) {
	for typed, want := range map[string]string{
		"https://cloud.example.com":                "https://cloud.example.com/webdav/",
		"https://cloud.example.com/#/files":        "https://cloud.example.com/webdav/",
		"https://cloud.example.com/login":          "https://cloud.example.com/webdav/",
		"https://cloud.example.com/webdav/":        "https://cloud.example.com/webdav/",
		"https://cloud.example.com/webdav/Photos/": "https://cloud.example.com/webdav/Photos/",
	} {
		got := map[string]string{"vendor": "other", "description": "OxiCloud", "url": typed, "user": "jo"}
		CompleteAddress("webdav", got)
		if got["url"] != want {
			t.Errorf("%q became %q, want %q", typed, got["url"], want)
		}
	}
}
