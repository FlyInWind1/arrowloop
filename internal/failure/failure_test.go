package failure_test

import (
	"errors"
	"fmt"
	"net"
	"os"
	"reflect"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/appdocs"
	"github.com/junkerderprovinz/arrowloop/internal/apply"
	"github.com/junkerderprovinz/arrowloop/internal/certpin"
	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/engine"
	"github.com/junkerderprovinz/arrowloop/internal/failure"
	"github.com/junkerderprovinz/arrowloop/internal/hook"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/peerfs"
	"github.com/junkerderprovinz/arrowloop/internal/plan"
	"github.com/junkerderprovinz/arrowloop/internal/remotes"
)

// The space finding as precheck words it; precheck_test.go holds the template
// to the same words.
const tooFull = "the right side reports 16384 bytes free and this job would write at least 31649416331"

func TestTheEnginesOwnSentencesCarryTheirFigures(t *testing.T) {
	cases := []struct {
		text string
		want failure.Failure
	}{
		{
			fmt.Errorf("%w: %s", daemon.ErrNotEnoughSpace, tooFull).Error(),
			failure.Failure{Code: failure.NotEnoughSpace, Params: map[string]string{"side": "right", "free": "16384", "needed": "31649416331"}},
		},
		{
			fmt.Errorf("%w: left side USB disk (label Photos)", daemon.ErrVolumeMissing).Error(),
			failure.Failure{Code: failure.VolumeMissing, Params: map[string]string{"side": "left"}},
		},
		{
			fmt.Errorf("%w: %w", daemon.ErrVolumeMissing, &plan.GoneError{Side: plan.Right, Root: `F:\opencloud`}).Error(),
			failure.Failure{Code: failure.VolumeMissing, Params: map[string]string{"side": "right"}},
		},
		{
			fmt.Errorf("right side %q: %w", "/storage/emulated/0/DCIM", daemon.ErrNoFileAccess).Error(),
			failure.Failure{Code: failure.NoFileAccess, Params: map[string]string{"side": "right"}},
		},
		{
			fmt.Sprintf("%s: exit status 2: mount: no medium", hook.BeforeFailed),
			failure.Failure{Code: failure.BeforeFailed, Params: map[string]string{"output": "exit status 2: mount: no medium"}},
		},
		{
			fmt.Sprintf("%s: exit status 1", hook.AfterFailed),
			failure.Failure{Code: failure.AfterFailed, Params: map[string]string{"output": "exit status 1"}},
		},
		{
			fmt.Errorf("%w: %w", daemon.ErrVPNDown, errors.New("WireGuard: no handshake with 203.0.113.9:51820 within 45s")).Error(),
			failure.Failure{Code: failure.VPNDown, Params: map[string]string{"output": "WireGuard: no handshake with 203.0.113.9:51820 within 45s"}},
		},
		{
			fmt.Errorf("%w: %w", daemon.ErrVPNDown, errors.New("no VPN is set up in the settings")).Error(),
			failure.Failure{Code: failure.VPNDown, Params: map[string]string{"output": "no VPN is set up in the settings"}},
		},
		{
			fmt.Errorf("%w: the right side: %w", daemon.ErrVPNRefused, errors.New("a smb target cannot go through the VPN")).Error(),
			failure.Failure{Code: failure.VPNRefused, Params: map[string]string{"side": "right", "output": "a smb target cannot go through the VPN"}},
		},
		{
			fmt.Errorf("%w: %w", daemon.ErrVPNUnreached, errors.New("WireGuard: no handshake with 203.0.113.9:51820 within 45s")).Error(),
			failure.Failure{Code: failure.VPNUnreached, Params: map[string]string{"output": "WireGuard: no handshake with 203.0.113.9:51820 within 45s"}},
		},
		{
			daemon.ErrNoVPN.Error(),
			failure.Failure{Code: failure.NoVPN},
		},
		{
			(&apply.TrashRefusedError{Side: plan.Right, Err: errors.New(`mkdir "/.arrowloop" failed: permission denied`)}).Error(),
			failure.Failure{Code: failure.TrashRefused, Params: map[string]string{"side": "right"}},
		},
		{
			"failed to open source object: " + peerfs.ErrNoBridges.Error(),
			failure.Failure{Code: failure.NoBridges},
		},
		{
			"failed to open source object: " + peerfs.ErrRelayLimit.Error(),
			failure.Failure{Code: failure.RelayLimit},
		},
		{
			`left side ":arrowloop-peer,member=cellar,share=docs:": ` + peerfs.ErrOlderPeer.Error(),
			failure.Failure{Code: failure.OlderPeer},
		},
		{
			fmt.Sprintf(`list Apps: error listing "": sftp: %q (SSH_FX_FAILURE)`, &appdocs.LockedError{Folder: "Vault"}),
			failure.Failure{Code: failure.FolderLocked, Params: map[string]string{"folder": "Vault"}},
		},
		{
			daemon.ErrLeftWifi.Error(),
			failure.Failure{Code: failure.LeftWifi},
		},
		{
			`left side "volume:3f2a/photos": two attached drives carry the identity of "Backup": E:\ and F:\; detach one of them, or delete the file .arrowloop/volume.json on the copy and register it as a drive of its own`,
			failure.Failure{Code: failure.TwinDrives, Params: map[string]string{"drive": "Backup", "one": `E:\`, "other": `F:\`}},
		},
		{
			`both sides turned out to be the same folder, seen in "2024", and moving a file there would delete its only copy; give the job two different folders`,
			failure.Failure{Code: failure.SameFolder},
		},
		{
			(job.Job{Name: "photos"}).Clash("/data/photos", "/data/photos", nil).Error(),
			failure.Failure{Code: failure.SameFolder},
		},
		{
			`the command after the run failed: ARROWLOOP_LEFT holds one of &|<>^), so it has to stand in quotes in the command: "%ARROWLOOP_LEFT%"`,
			failure.Failure{Code: failure.ValueUnquoted, Params: map[string]string{"name": "ARROWLOOP_LEFT"}},
		},
		{
			"the command before the run failed, so the run did not start: ARROWLOOP_JOB holds %PATH, which Windows can replace inside a command, so the folder needs another name",
			failure.Failure{Code: failure.ValueReplaced, Params: map[string]string{"name": "ARROWLOOP_JOB", "text": "%PATH"}},
		},
		{
			"remote changes the settings of a saved target, and only the instance itself can do that",
			failure.Failure{Code: failure.OnlyThere},
		},
		{
			fmt.Sprintf("pass: %v", remotes.ErrTypeAgain),
			failure.Failure{Code: failure.TypeAgain},
		},
		{
			"url: " + remotes.Placeholder + " stands for a saved value that is not shown, so type this setting in full",
			failure.Failure{Code: failure.TypeInFull, Params: map[string]string{"field": "url"}},
		},
		{
			(&apply.LostError{Side: plan.Left, Tries: 6, Err: errors.New(`the connection stalled: nothing of "film.mkv" moved for 1m0s`)}).Error(),
			failure.Failure{Code: failure.Unreachable, Params: map[string]string{"side": "left"}},
		},
	}
	for _, c := range cases {
		got := failure.Of(c.text)
		if got == nil || !reflect.DeepEqual(*got, c.want) {
			t.Errorf("Of(%q) = %+v, want %+v", c.text, got, c.want)
		}
	}
}

func TestAJobWhoseFoldersAreMissingNamesTheOneThatIs(t *testing.T) {
	cases := []struct {
		missing []string
		path    string
	}{
		{[]string{"local:/storage/emulated/0/Rock and Roll"}, "/storage/emulated/0/Rock and Roll"},
		{[]string{"local://?/D:/Photos"}, "D:/Photos"},
		{[]string{"local{b1xYz}:/mnt/photos"}, "/mnt/photos"},
		{[]string{"nas{Ab-1_}:Photos"}, "nas:Photos"},
		{[]string{":arrowloop-peer{x1}:docs"}, ""},
		{[]string{"local:/mnt/photos", "nas:Photos"}, ""},
	}
	for _, c := range cases {
		text := (&engine.NothingToSyncError{Missing: c.missing}).Error()
		want := &failure.Failure{Code: failure.NotFound}
		if c.path != "" {
			want.Params = map[string]string{"path": c.path}
		}
		if got := failure.Of(text); !reflect.DeepEqual(got, want) {
			t.Errorf("Of(%q) = %+v, want %+v", text, got, want)
		}
	}
}

func TestBackendErrorsAreNamedWithTheirSide(t *testing.T) {
	cases := map[string]failure.Failure{
		`right side ":sftp,host=127.0.0.1,port=1,user=demo:/x": couldn't connect to ssh-agent: SSH agent requested, but could not detect Pageant`: {
			Code: failure.NoCredentials, Params: map[string]string{"side": "right"},
		},
		`left side "nas:photos": dial tcp 192.168.1.20:22: connect: connection refused`: {
			Code: failure.Unreachable, Params: map[string]string{"side": "left"},
		},
		`left side "D:\\Fotos": list D:\Fotos: open D:\Fotos: The system cannot find the path specified.`: {
			Code: failure.NotFound, Params: map[string]string{"side": "left", "path": `D:\Fotos`},
		},
		`the left side could not be listed: list local: failed to open directory "Android/data/com.example.maps": open /storage/1234-ABCD/Android/data/com.example.maps: no such file or directory`: {
			Code: failure.NotFound, Params: map[string]string{"side": "left", "path": "/storage/1234-ABCD/Android/data/com.example.maps"},
		},
		`the left side could not be listed: list local: failed to open directory "Fotos": open \\?\D:\Fotos: The system cannot find the file specified.`: {
			Code: failure.NotFound, Params: map[string]string{"side": "left", "path": `D:\Fotos`},
		},
		`the right side could not be listed: list local: directory not found`: {
			Code: failure.NotFound, Params: map[string]string{"side": "right"},
		},
		`right side "/mnt/backup": mkdir /mnt/backup/x: permission denied`: {
			Code: failure.PermissionDenied, Params: map[string]string{"side": "right"},
		},
		"googleapi: Error 403: The user's Drive storage quota has been exceeded., storageQuotaExceeded": {
			Code: failure.QuotaExceeded,
		},
		`the right side could not be opened: couldn't connect to ssh-agent: SSH agent requested, but could not detect Pageant`: {
			Code: failure.NoCredentials, Params: map[string]string{"side": "right"},
		},
		"cannot read nas:: couldn't connect to ssh-agent: SSH agent requested but SSH_AUTH_SOCK not-specified": {
			Code: failure.NoCredentials,
		},
		"the drive the left side lives on is not attached: USB disk (label Photos)": {
			Code: failure.VolumeMissing, Params: map[string]string{"side": "left"},
		},
		`left side "box:": couldn't connect SSH: ssh: handshake failed: sftp: host key mismatch for 127.0.0.1:2222: server offered ssh-ed25519 key with fingerprint SHA256:abc`: {
			Code: failure.HostKeyChanged, Params: map[string]string{"side": "left"},
		},
		"no answer within 1m0s: the right side could not be opened: read metadata failed: context deadline exceeded": {
			Code: failure.Unreachable, Params: map[string]string{"side": "right"},
		},
		`right side "cloud:": couldn't list files: Propfind "https://192.168.1.10/remote.php/webdav/": tls: failed to verify certificate: x509: certificate signed by unknown authority`: {
			Code: failure.CertificateUntrusted, Params: map[string]string{"side": "right"},
		},
		`left side "cloud:": couldn't list files: Propfind "https://nextcloud.lan/": ` + (&certpin.Untrusted{Certificate: certpin.Certificate{Fingerprint: "AB:CD"}, Changed: true}).Error(): {
			Code: failure.CertificateUntrusted, Params: map[string]string{"side": "left"},
		},
		"429 Too Many Requests": {Code: failure.RateLimited},
		"context canceled":      {Code: failure.Stopped},
	}
	for text, want := range cases {
		got := failure.Of(text)
		if got == nil || !reflect.DeepEqual(*got, want) {
			t.Errorf("Of(%q) = %+v, want %+v", text, got, want)
		}
	}
}

// Each FTP server words its cap on logins its own way: Apache FtpServer, which
// many phone apps are built on, vsftpd, pure-ftpd, ProFTPD, FileZilla and IIS.
func TestAnFTPServerOutOfLoginsIsNamed(t *testing.T) {
	cases := map[string]failure.Failure{
		`list FTP: list: failed to make FTP connection to "192.168.1.5:2221": 421 "Maximum login limit has been reached."`: {
			Code: failure.TooManyLogins,
		},
		`left side "FTP:SICS": NewFs: failed to make FTP connection to "192.168.1.5:21": 421 "There are too many connected users, please try later."`: {
			Code: failure.TooManyLogins, Params: map[string]string{"side": "left"},
		},
		`failed to make FTP connection to "nas:21": 421 "Too many connections (8) from this IP"`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "nas:21": 530 "Sorry, the maximum number of clients (3) for this user are already connected."`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "pc:21": 421 "Too many users are connected, please try again later."`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "phone:2121": 421 "I can't accept more than 2 connections as the same user"`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "nas:21": 421 "10 users (the maximum) are already logged in, sorry"`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "nas:21": 421 "There are too many connections from your internet address."`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "nas:21": 421 "Sorry, the maximum number of allowed clients (5) are already connected."`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "nas:21": 421 "Sorry, the maximum number of hosts (1) for this user are already connected."`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "nas:21": 530 "Sorry, the maximum number of connections (2) for your host are already connected."`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "nas:21": 421 "Maximum IP login limit has been reached."`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "nas:21": 421 "Too many sessions"`: {
			Code: failure.TooManyLogins,
		},
		`failed to make FTP connection to "pc:21": 421 "Too many users, try later."`: {
			Code: failure.TooManyLogins,
		},
	}
	for text, want := range cases {
		got := failure.Of(text)
		if got == nil || !reflect.DeepEqual(*got, want) {
			t.Errorf("Of(%q) = %+v, want %+v", text, got, want)
		}
	}
}

// Samba answers a share past its max connections with this status, and
// DietPi sets that limit to twice the cores.
func TestASambaShareOutOfConnectionsIsNamed(t *testing.T) {
	text := `list :smb{Pjiws}: couldn't initialize SMB: response error: Insufficient system resources exist to complete the API.`
	if got := failure.Of(text); got == nil || got.Code != failure.TooManyLogins {
		t.Errorf("Of(%q) = %+v, want the server out of logins", text, got)
	}
}

// pure-ftpd refuses a plain login with the same code as a full server, and a
// server busy with requests is not out of logins.
func TestOtherRefusalsAreNotTakenForTooManyLogins(t *testing.T) {
	for _, text := range []string{
		`failed to make FTP connection to "nas:21": 421 "Sorry, cleartext sessions and weak ciphers are not accepted on this server."`,
		"429 Too Many Requests",
		`failed to make FTP connection to "nas:21": 530 "Login authentication failed"`,
	} {
		if got := failure.Of(text); got != nil && got.Code == failure.TooManyLogins {
			t.Errorf("Of(%q) = %+v, want another failure", text, got)
		}
	}
}

// Internxt's server words its refusals in drive-server-wip's user.usecase.ts,
// and rclone's Internxt backend asks for a sign-in it cannot make by itself
// with the command that makes one at a terminal.
func TestAnInternxtSignInIsNamedByWhatItLacks(t *testing.T) {
	cases := map[string]failure.Failure{
		"login failed: failed to access: access: Wrong login credentials (status 401)":  {Code: failure.SignInFailed},
		"login failed: failed to access: access: Wrong 2-factor auth code (status 401)": {Code: failure.TwoFactorRefused},
		"mnemonic is required - please run: rclone config reconnect :internxt,email=me@example.invalid,pass=x:": {
			Code: failure.SignInAgain,
		},
		`right side "drive:": failed to fetch user info (re-auth failed: re-login fallback failed: account requires 2FA - please run: rclone config reconnect drive:): refresh token: Unauthorized (status 401)`: {
			Code: failure.SignInAgain, Params: map[string]string{"side": "right"},
		},
	}
	for text, want := range cases {
		got := failure.Of(text)
		if got == nil || !reflect.DeepEqual(*got, want) {
			t.Errorf("Of(%q) = %+v, want %+v", text, got, want)
		}
	}
}

// rclone's words when an OAuth provider refuses to renew a token, as
// lib/oauthutil words them for Google Drive.
func TestAnOAuthSignInTheProviderWillNotRenewIsNamed(t *testing.T) {
	const root = `couldn't find root directory ID: Get "https://www.googleapis.com/drive/v3/files/root?alt=json&fields=id&prettyPrint=false&supportsAllDrives=true": `
	cases := map[string]failure.Failure{
		root + `couldn't fetch token: invalid_client: if you're using your own client id/secret, make sure they're properly set up following the docs`: {
			Code: failure.SignInNotRenewed, Params: map[string]string{"output": "invalid_client"},
		},
		`right side "gdrive:Photos": ` + root + `couldn't fetch token: invalid_grant: maybe token expired? - try refreshing with "rclone config reconnect gdrive:"`: {
			Code: failure.SignInNotRenewed, Params: map[string]string{"side": "right", "output": "invalid_grant"},
		},
		root + `couldn't fetch token: unauthorized_client: if you're using your own client id/secret, make sure they're properly set up following the docs`: {
			Code: failure.SignInNotRenewed, Params: map[string]string{"output": "unauthorized_client"},
		},
		`token expired and there's no refresh token - manually refresh with "rclone config reconnect gdrive:"`: {
			Code: failure.SignInNotRenewed,
		},
		root + `couldn't fetch token: oauth2: cannot fetch token: 500 Internal Server Error`: {
			Code: failure.SignInNotRenewed,
		},
		root + `couldn't fetch token: Post "https://oauth2.googleapis.com/token": dial tcp: lookup oauth2.googleapis.com: no such host`: {
			Code: failure.Unreachable,
		},
		// Jottacloud's setup trading a login token that was typed wrong.
		`failed to get oauth token: HTTP error 401 (401 Unauthorized) returned body: "{\"error\":\"invalid_grant\"}"`: {
			Code: failure.SignInFailed,
		},
	}
	for text, want := range cases {
		got := failure.Of(text)
		if got == nil || !reflect.DeepEqual(*got, want) {
			t.Errorf("Of(%q) = %+v, want %+v", text, got, want)
		}
	}
}

func TestAFailureAfterAJobsNameIsStillNamed(t *testing.T) {
	text := "photos: " + fmt.Errorf("%w: %s", daemon.ErrNotEnoughSpace, tooFull).Error()
	if got := failure.Of(text); got == nil || got.Code != failure.NotEnoughSpace {
		t.Errorf("Of(%q) = %+v, want the space failure", text, got)
	}
	text = "photos: " + fmt.Sprintf("%s: exit status 1", hook.BeforeFailed)
	if got := failure.Of(text); got == nil || got.Params["output"] != "exit status 1" {
		t.Errorf("Of(%q) = %+v, want the command's output alone", text, got)
	}
}

func TestAnUnknownErrorIsLeftAsItIs(t *testing.T) {
	for _, text := range []string{"", "something nobody planned for", errors.New("bandwidth limit \"x\": bad").Error()} {
		if got := failure.Of(text); got != nil {
			t.Errorf("Of(%q) = %+v, want nil", text, got)
		}
	}
}

// worded is an error in the words of a system set to German, with the error
// it stands for underneath.
type worded struct {
	text string
	err  error
}

func (w worded) Error() string { return w.text }
func (w worded) Unwrap() error { return w.err }

// dialed is a connection to an FTP server on the right side that failed with
// err, wrapped the way rclone and the engine wrap it, in words that name no
// kind of failure.
func dialed(err error) error {
	return fmt.Errorf("right side %q: NewFs: failed to make FTP connection to %q: %w", ":ftp,host=nas:", "nas:21",
		&net.OpError{Op: "dial", Net: "tcp", Err: os.NewSyscallError("connectex", err)})
}

func TestAConnectionThatDidNotGetThroughIsNamedInAnyLanguage(t *testing.T) {
	const refusal = "Es konnte keine Verbindung hergestellt werden, da der Zielcomputer die Verbindung verweigerte."
	right := map[string]string{"side": "right"}
	cases := map[string]struct {
		err  error
		want *failure.Failure
	}{
		"refused": {dialed(worded{refusal, refused}), &failure.Failure{Code: failure.Unreachable, Params: right}},
		"timed out": {
			dialed(worded{"Ein Verbindungsversuch ist fehlgeschlagen, da die Gegenstelle nach einer bestimmten Zeitspanne nicht richtig reagiert hat.", timedOut}),
			&failure.Failure{Code: failure.Unreachable, Params: right},
		},
		"the VPN's": {
			fmt.Errorf("the VPN did not come up, so the run did not start: %w", worded{refusal, refused}),
			&failure.Failure{Code: failure.VPNDown, Params: map[string]string{"output": refusal}},
		},
		"another socket error": {dialed(worded{"Ein ungültiges Argument wurde angegeben.", errors.New("invalid argument")}), nil},
	}
	for name, c := range cases {
		if got := failure.OfError(c.err); !reflect.DeepEqual(got, c.want) {
			t.Errorf("%s: OfError(%q) = %+v, want %+v", name, c.err, got, c.want)
		}
	}
}

func TestTheReasonARunKeepsIsNamedFromItsTextAlone(t *testing.T) {
	err := dialed(worded{"Es konnte keine Verbindung hergestellt werden, da der Zielcomputer die Verbindung verweigerte.", refused})
	reason := failure.Reason(err)
	want := &failure.Failure{Code: failure.Unreachable, Params: map[string]string{"side": "right"}}
	if got := failure.Of(reason); !reflect.DeepEqual(got, want) {
		t.Errorf("Of(%q) = %+v, want %+v", reason, got, want)
	}
	if !strings.HasSuffix(reason, err.Error()) {
		t.Errorf("reason %q, want the system's own words %q at its end", reason, err.Error())
	}

	for _, text := range []string{"dial tcp 10.0.0.2:21: connect: connection refused", "something nobody planned for"} {
		if got := failure.Reason(errors.New(text)); got != text {
			t.Errorf("Reason(%q) = %q, want it as it is", text, got)
		}
	}
}

// Anybody who can put a file into a synced folder picks its name.
func TestWhatAFileIsCalledDoesNotNameTheFailure(t *testing.T) {
	op := &os.PathError{Op: "open", Path: "/photos/connection refused/quota exceeded.txt", Err: os.ErrPermission}
	for _, c := range []struct {
		err   error
		names []string
		want  string
	}{
		{op, nil, failure.PermissionDenied},
		{fmt.Errorf("copy: %w", op), nil, failure.PermissionDenied},
		{&os.LinkError{Op: "rename", Old: "/a/no such host", New: "/a/x", Err: os.ErrPermission}, nil, failure.PermissionDenied},
		{errors.New(`couldn't send "a/rate limit.txt": permission denied`), []string{"a/rate limit.txt"}, failure.PermissionDenied},
		{errors.New("rate limit.txt: permission denied"), []string{"a/rate limit.txt"}, failure.PermissionDenied},
		{errors.New("dial tcp 192.0.2.7:22: connection refused"), []string{"a/refused.txt"}, failure.Unreachable},
		{errors.New("dial tcp 192.0.2.7:22: connection refused"), []string{"connection"}, failure.Unreachable},
	} {
		if got := failure.OfError(c.err, c.names...); got == nil || got.Code != c.want {
			t.Errorf("%v: got %+v, want %s", c.err, got, c.want)
		}
	}
}
