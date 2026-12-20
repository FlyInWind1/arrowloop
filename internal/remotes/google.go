package remotes

import (
	"context"

	_ "github.com/rclone/rclone/backend/drive"
	_ "github.com/rclone/rclone/backend/googlecloudstorage"
	_ "github.com/rclone/rclone/backend/googlephotos"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/config/configmap"
)

// googleBackends sign in at Google's token endpoint.
var googleBackends = []string{"drive", "google photos", "google cloud storage"}

// Google answers the client credentials grant with unsupported_grant_type. A
// target with that switch on works on its pasted token for an hour and is then
// never renewed, so the switch counts as off here and the form leaves it out.
func init() {
	for _, backend := range googleBackends {
		wrap(backend, func(next newFs) newFs {
			return func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
				return next(ctx, name, root, overridden{Mapper: m, values: map[string]string{config.ConfigClientCredentials: "false"}})
			}
		})
	}
}
