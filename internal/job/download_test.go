package job

import (
	"testing"

	"github.com/rclone/rclone/fs/config"

	_ "github.com/rclone/rclone/backend/chunker"
	_ "github.com/rclone/rclone/backend/combine"
	_ "github.com/rclone/rclone/backend/crypt"
	_ "github.com/rclone/rclone/backend/union"
)

func TestReadingIsADownloadOnlyFromACloudService(t *testing.T) {
	targets(t,
		"nas: type=smb host=nas.local",
		"box: type=sftp host=box.local",
		"old: type=ftp host=old.local",
		"cloud: type=drive",
		"dav: type=webdav url=https://example.com/dav",
		"short: type=alias remote=nas:photos",
		"circle: type=alias remote=circle:a",
		"vault: type=crypt remote=box:vault",
		"cloudvault: type=crypt remote=cloud:vault",
		"pieces: type=chunker remote=vault:pieces",
	)
	several := func(name, kind, upstreams string) {
		targets(t, name+": type="+kind)
		config.FileSetValue(name, "upstreams", upstreams)
	}
	several("pool", "union", "nas:a /mnt/b:ro")
	several("mixedpool", "union", "nas:a cloud:b:nc")
	several("shelf", "combine", "a=nas:a b=/mnt/b")
	several("mixedshelf", "combine", "a=nas:a b=cloud:b")

	for side, want := range map[string]bool{
		t.TempDir():      true,
		"nas:photos":     true,
		"box:":           true,
		"old:pub":        true,
		"short:2026":     true,
		"vault:":         true,
		"pieces:x":       true,
		"pool:":          true,
		"shelf:":         true,
		"cloud:":         false,
		"dav:":           false,
		"cloudvault:":    false,
		"mixedpool:":     false,
		"mixedshelf:":    false,
		"circle:":        false,
		"notconfigured:": false,
	} {
		if got := ReadsWithoutDownload(side); got != want {
			t.Errorf("reading %s costs no download: %v, want %v", side, got, want)
		}
	}
}
