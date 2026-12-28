package scrub

import (
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/hook"
)

func TestAConnectionStringLosesItsParameters(t *testing.T) {
	for in, want := range map[string]string{
		":s3,access_key_id=AK,secret_access_key=SK:bucket/photos": ":s3:bucket/photos",
		`nas,pass="a:b":share`:     "nas:share",
		"cloud:photos":             "cloud:photos",
		"/srv/photos, 2024":        "/srv/photos, 2024",
		`C:\Users\me\Pictures,old`: `C:\Users\me\Pictures,old`,
		"photos,2024/raw":          "photos,2024/raw",
	} {
		if got := WithoutParameters(in); got != want {
			t.Errorf("WithoutParameters(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestAValueIsQuotedOnlyRightAfterItsEqualsSign(t *testing.T) {
	for in, want := range map[string]string{
		`nas,pass=it's:share`:      "nas:share",
		`nas,pass="a""b:c":share`:  "nas:share",
		`nas,pass='never closed:x`: "nas",
	} {
		if got := WithoutParameters(in); got != want {
			t.Errorf("WithoutParameters(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestAHomeFolderBecomesATilde(t *testing.T) {
	for in, want := range map[string]string{
		"/home/bob/Pictures":                   "~/Pictures",
		`C:\Users\Junker der Provinz\Pictures`: `~\Pictures`,
		"/Users/anna":                          "~",
		"nas:/home/bob/x":                      "nas:~/x",
		`open "C:\Users\bob\x": access denied`: `open "~\x": access denied`,
		"/var/home/bob/Pictures":               "~/Pictures",
		"/run/media/bob/Stick/x":               "~/Stick/x",
		"/media/bob/Stick":                     "~/Stick",
		"/srv/media/films/2024":                "/srv/media/films/2024",
		"/mnt/user/photos":                     "/mnt/user/photos",
		"/storage/emulated/0/DCIM":             "/storage/emulated/0/DCIM",
	} {
		if got := Home(in); got != want {
			t.Errorf("Home(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestAConnectionStringInFreeTextLosesItsParameters(t *testing.T) {
	for in, want := range map[string]string{
		"open nas,user=bob,pass=hunter2:share: refused":            "open nas:share: refused",
		`list :s3,access_key_id=AK,secret_access_key="a:b":bucket`: "list :s3:bucket",
		`the side ":sftp,host=h,pass=\"a:b\":/x" is gone`:          `the side ":sftp:/x" is gone`,
		"gone: :sftp,host=h,key_file_pass=X\nnext line: kept":      "gone: :sftp\nnext line: kept",
		"a :webdav,url=u,bearer_token=T:/a and nas,pass=P:/b":      "a :webdav:/a and nas:/b",
		"3 copied, 0 moved, 0 trashed":                             "3 copied, 0 moved, 0 trashed",
		"could not reach ftp://alice:s3cret@host/path":             "could not reach ftp://alice:***@host/path",
	} {
		if got := Text(in); got != want {
			t.Errorf("Text(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestATokenOrPasswordInAnErrorIsLeftOut(t *testing.T) {
	for in, want := range map[string]string{
		"GET https://api.example.com/files?access_token=ya29.SECRET&page=2: 401":                   "GET https://api.example.com/files?access_token=***&page=2: 401",
		"PUT https://host/blob?se=2027&sig=SECRET: 403":                                            "PUT https://host/blob?se=2027&sig=***: 403",
		"login as bob with password=SECRET refused":                                                "login as bob with password=*** refused",
		"Authorization: Bearer eyJhbGciOi.SECRET":                                                  "Authorization: Bearer ***",
		"sent Bearer eyJhbGciOiJIUzI1NiJ9.SECRET and got 401":                                      "sent Bearer *** and got 401",
		`token refresh: {"access_token":"SECRET","refresh_token": "SECRET","expiry":"2027-01-01"}`: `token refresh: {"access_token":"***","refresh_token": "***","expiry":"2027-01-01"}`,
		"Failed to copy: key not found":                                                            "Failed to copy: key not found",
		"token refresh failed: invalid_grant":                                                      "token refresh failed: invalid_grant",
		"basic authentication failed":                                                              "basic authentication failed",
	} {
		if got := Text(in); got != want {
			t.Errorf("Text(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestAPasswordThatBreaksItsAddressIsLeftOut(t *testing.T) {
	for in, want := range map[string]string{
		`parse "https://bob:pa/ss@host/dav": invalid port ":pa" after host`:       `parse "https://bob:***@host/dav": invalid port "***" after host`,
		`parse "https://bob:pa ss@host/dav": invalid character " " in host name`:  `parse "https://bob:***@host/dav": invalid character "***" in host name`,
		`parse "https://bob:p%zz@host/dav": invalid URL escape "%zz"`:             `parse "https://bob:***@host/dav": invalid URL escape "***"`,
		`parse "https://bob:p\"a/ss@host/dav": invalid port ":p\"a" after host`:   `parse "https://bob:***@host/dav": invalid port "***" after host`,
		`parse "https://host:port/dav": invalid port ":port" after host`:          `parse "https://host:port/dav": invalid port ":port" after host`,
		"could not reach ftp://bob:pa@ss@host/path":                               "could not reach ftp://bob:***@host/path",
		"could not reach ftp://bob:pa/ss@host/path":                               "could not reach ftp://bob:***@host/path",
		"could not reach ftp://bob@example.org:pass@host/path":                    "could not reach ftp://bob@example.org:***@host/path",
		`{"url":"https://nas.example:5001/dav","mail":"bob@example.org"}`:         `{"url":"https://nas.example:5001/dav","mail":"bob@example.org"}`,
		"could not reach https://nas.example:5001/dav, ask bob@example.org about": "could not reach https://nas.example:5001/dav, ask bob@example.org about",
	} {
		if got := Text(in); got != want {
			t.Errorf("Text(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestWhatAHookPrintedIsLeftOut(t *testing.T) {
	got := Text("photos: the command before the run failed, so the run did not start: exit status 3: HOOKSECRET")
	if strings.Contains(got, "HOOKSECRET") || !strings.Contains(got, "exit status 3") {
		t.Errorf("Text kept the output or lost the status: %q", got)
	}
}

func TestTheOwnersOwnViewLosesOnlySecrets(t *testing.T) {
	for in, want := range map[string]string{
		"open /home/bob/Pictures/a.jpg: access denied":                                "open /home/bob/Pictures/a.jpg: access denied",
		hook.BeforeFailed + ": exit status 1: mount: no such disk":                    hook.BeforeFailed + ": exit status 1: mount: no such disk",
		`Get "https://filelu.com/rclone/folder/list?folder_path=%2F&key=abc123": EOF`: `Get "https://filelu.com/rclone/folder/list?folder_path=%2F&key=***": EOF`,
		"PROPFIND https://bob:hunter2@dav.example.org/: 401":                          "PROPFIND https://bob:***@dav.example.org/: 401",
		"open nas,user=bob,pass=hunter2:share: refused":                               "open nas:share: refused",
	} {
		if got := Secrets(in); got != want {
			t.Errorf("Secrets(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestTheOutputOfEveryHookInALogIsLeftOut(t *testing.T) {
	got := Text("a: the command after the run failed: exit status 1: FIRST\n" +
		"b: 3 copied\n" +
		"c: the command before the run failed, so the run did not start: exit status 3: SECOND\n" +
		"d: 1 copied")
	if strings.Contains(got, "FIRST") || strings.Contains(got, "SECOND") {
		t.Errorf("Text kept what a command printed: %q", got)
	}
	if !strings.Contains(got, "b: 3 copied") || !strings.Contains(got, "d: 1 copied") {
		t.Errorf("Text lost the lines of other jobs: %q", got)
	}
}
