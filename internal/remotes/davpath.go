package remotes

import (
	"context"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/rclone/rclone/fs/fshttp"
)

// davPaths are the places servers keep WebDAV at beside their web interface:
// Nextcloud and its relatives, OxiCloud, OpenList and Seafile, in that order.
var davPaths = []string{"remote.php/webdav/", "webdav/", "dav/", "seafdav/"}

type offlineKey struct{}

// Offline keeps Setup from asking a WebDAV server about its address, which a
// target can be saved without.
func Offline(ctx context.Context) context.Context {
	return context.WithValue(ctx, offlineKey{}, true)
}

// asksForPath reports whether a plain WebDAV address names a server and no
// path, with everything at hand to sign in there.
func asksForPath(backend string, settings map[string]string) bool {
	if vendor := settings["vendor"]; backend != "webdav" || (vendor != "" && vendor != "other") || isOxiCloud(settings) {
		return false
	}
	at, err := url.Parse(strings.TrimSpace(settings["url"]))
	return err == nil && at.Host != "" && strings.Trim(at.Path, "/") == "" &&
		settings["pass"] != Placeholder && settings["bearer_token"] != Placeholder
}

// findPath adds the path a server answers WebDAV at to an address that has
// none. The address stays as typed where the server answers there already or
// at none of the usual places.
func findPath(ctx context.Context, settings map[string]string) {
	base, err := url.Parse(strings.TrimSpace(settings["url"]))
	if err != nil {
		return
	}
	ctx, stop := context.WithTimeout(ctx, 10*time.Second)
	defer stop()
	ctx, err = throughPin(ctx, strings.TrimSpace(settings[CertificateKey]))
	if err != nil {
		return
	}
	client := fshttp.NewClient(ctx)
	status := func(at string) int {
		req, err := http.NewRequestWithContext(ctx, "PROPFIND", at, nil)
		if err != nil {
			return 0
		}
		req.Header.Set("Depth", "0")
		if token := settings["bearer_token"]; token != "" {
			req.Header.Set("Authorization", "Bearer "+token)
		} else if settings["user"] != "" || settings["pass"] != "" {
			req.SetBasicAuth(settings["user"], settings["pass"])
		}
		resp, err := client.Do(req)
		if err != nil {
			return 0
		}
		resp.Body.Close()
		return resp.StatusCode
	}

	switch status(base.String()) {
	case 0, http.StatusMultiStatus, http.StatusUnauthorized, http.StatusForbidden:
		return
	}
	locked := ""
	for _, path := range davPaths {
		at := base.JoinPath(path).String()
		switch status(at) {
		case http.StatusMultiStatus:
			settings["url"] = at
			return
		case http.StatusUnauthorized:
			if locked == "" {
				locked = at
			}
		}
	}
	// A path that wants another password is still the right one, and the test
	// then says so.
	if locked != "" {
		settings["url"] = locked
	}
}
