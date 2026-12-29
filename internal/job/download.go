package job

import (
	"slices"
	"strings"

	rclonefs "github.com/rclone/rclone/fs"
)

// ReadsWithoutDownload reports whether a side's files can be read to their end
// without a download from a cloud service: on this machine, on a share or on
// an SFTP or FTP server. A target built on others is as cheap as the dearest
// of them, and one of a backend that is not known counts as a cloud.
func ReadsWithoutDownload(side string) bool { return readsFreely(side, 8) }

// readsFreely follows at most deep targets built on one another, which stops
// one that points at itself.
func readsFreely(side string, deep int) bool {
	if deep == 0 {
		return false
	}
	info, _, _, cfg, err := rclonefs.ConfigFs(strings.TrimSpace(side))
	if err != nil {
		return false
	}
	below := func(remote string) bool { return readsFreely(remote, deep-1) }
	switch info.Name {
	case "local", "smb", "sftp", "ftp":
		return true
	case "alias", "crypt", "chunker", "compress", "hasher":
		remote, _ := cfg.Get("remote")
		return below(remote)
	case "union", "combine":
		list, _ := cfg.Get("upstreams")
		var upstreams rclonefs.SpaceSepList
		if err := upstreams.Set(list); err != nil || len(upstreams) == 0 {
			return false
		}
		return !slices.ContainsFunc(upstreams, func(upstream string) bool {
			if info.Name == "combine" {
				_, upstream, _ = strings.Cut(upstream, "=")
			}
			for _, mode := range []string{":ro", ":nc", ":writeback"} {
				upstream = strings.TrimSuffix(upstream, mode)
			}
			return !below(upstream)
		})
	}
	return false
}
