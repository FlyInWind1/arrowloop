package remotes

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/rclone/rclone/fs/fshttp"
)

// CompleteAddress adds the WebDAV path to the address a cloud has in the
// browser. An address that already names a WebDAV path stays as typed, except
// for Nextcloud's older one, which rclone refuses for its chunked uploads.
func CompleteAddress(backend string, settings map[string]string) {
	completeFor(backend, settings, settings["user"])
}

func completeFor(backend string, settings map[string]string, user string) {
	base, inside, ok := cloudAt(backend, settings)
	if !ok {
		return
	}
	path := "remote.php/webdav/"
	if settings["vendor"] == "nextcloud" {
		if user == "" {
			return
		}
		path = "remote.php/dav/files/" + url.PathEscape(user) + "/"
	}
	if isOxiCloud(settings) {
		path = "webdav/"
	}
	settings["url"] = base.JoinPath(path + strings.TrimPrefix(inside, "/")).String()
}

// cloudAt splits the address of a cloud whose WebDAV path is missing into
// where the cloud sits and the folder inside it the address went on to name.
func cloudAt(backend string, settings map[string]string) (base *url.URL, inside string, ok bool) {
	at, err := url.Parse(strings.TrimSpace(settings["url"]))
	if backend != "webdav" || err != nil || at.Host == "" {
		return nil, "", false
	}
	root := at.EscapedPath()
	before, dav, found := strings.Cut(root, "/remote.php")
	switch settings["vendor"] {
	case "nextcloud":
		if !found {
			root = beforePage(root)
			break
		}
		root = before
		if folder, older := strings.CutPrefix(dav, "/webdav"); older && settings["nextcloud_chunk_size"] != "0" {
			inside = folder
		} else if dav = strings.TrimSuffix(dav, "/"); dav != "" && dav != "/dav" && dav != "/dav/files" {
			return nil, "", false
		}
	case "owncloud":
		root = beforePage(root)
	case "infinitescale":
		// It has a host of its own, so any path is a page of its interface.
		if !found && !strings.Contains(root+"/", "/dav/") {
			root = ""
		}
	default:
		if !isOxiCloud(settings) || strings.Contains(root+"/", "/webdav/") {
			return nil, "", false
		}
		root = ""
	}
	if strings.Contains(root+"/", ".php/") || strings.Contains(root+"/", "/dav/") {
		return nil, "", false
	}
	host := &url.URL{Scheme: at.Scheme, User: at.User, Host: at.Host}
	return host.JoinPath(root), inside, true
}

// isOxiCloud tells OxiCloud by the description its tile writes, since rclone
// has no vendor for it.
func isOxiCloud(settings map[string]string) bool {
	return settings["description"] == "OxiCloud"
}

// beforePage cuts a path copied from the browser down to where the cloud is
// installed.
func beforePage(path string) string {
	for _, page := range []string{"/index.php", "/apps/", "/login"} {
		path, _, _ = strings.Cut(path, page)
	}
	return path
}

// asksForID reports whether a Nextcloud address is missing the account's ID
// and there is a password to ask for it with.
func asksForID(backend string, settings map[string]string) bool {
	_, _, ok := cloudAt(backend, settings)
	return ok && settings["vendor"] == "nextcloud" && settings["user"] != "" && typedIn(settings["pass"])
}

// accountID asks Nextcloud for the ID an account's files are kept under, which
// is another name than the one it signs in with where that is an e-mail
// address or comes from a directory. It is "" where the server does not say.
func accountID(ctx context.Context, settings map[string]string) string {
	base, _, _ := cloudAt("webdav", settings)
	ctx, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	ctx, err := throughPin(ctx, strings.TrimSpace(settings[CertificateKey]))
	if err != nil {
		return ""
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base.JoinPath("ocs/v1.php/cloud/user").String()+"?format=json", nil)
	if err != nil {
		return ""
	}
	req.SetBasicAuth(settings["user"], settings["pass"])
	req.Header.Set("OCS-APIRequest", "true")
	resp, err := fshttp.NewClient(ctx).Do(req)
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var answer struct {
		OCS struct {
			Data struct {
				ID string `json:"id"`
			} `json:"data"`
		} `json:"ocs"`
	}
	if resp.StatusCode != http.StatusOK || json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&answer) != nil {
		return ""
	}
	return answer.OCS.Data.ID
}
