package remotes

import (
	"context"
	"testing"

	"github.com/rclone/rclone/backend/memory"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/config/configmap"
)

// onTop saves a target called below and another one, top, on top of it.
func onTop(t *testing.T, below string) {
	t.Helper()
	saved(t, below, addressed, map[string]string{"url": "https://old.example"})
	if err := Save("top", "alias", map[string]string{"remote": below + ":"}); err != nil {
		t.Fatal(err)
	}
}

func TestATargetOnTopFollowsAChangeOfTheOneBelow(t *testing.T) {
	seen := fakeAddress(t)
	onTop(t, "box")
	if err := Check(context.Background(), "top"); err != nil {
		t.Fatal(err)
	}

	if err := Save("box", addressed, map[string]string{"url": "https://new.example"}); err != nil {
		t.Fatal(err)
	}
	if err := Check(context.Background(), "top"); err != nil {
		t.Fatal(err)
	}
	if *seen != "https://new.example" {
		t.Errorf("the target on top still went to %s", *seen)
	}
}

func TestALookAtATargetOnTopLeavesARunConnected(t *testing.T) {
	ctx := context.Background()
	var opened, closed []int
	fakeBackend(t, &rclonefs.RegInfo{
		Name: addressed,
		NewFs: func(ctx context.Context, name, root string, m configmap.Mapper) (rclonefs.Fs, error) {
			f, err := memory.NewFs(ctx, name, root, m)
			if err != nil {
				return nil, err
			}
			n := len(opened)
			opened = append(opened, n)
			f.Features().Shutdown = func(context.Context) error {
				closed = append(closed, n)
				return nil
			}
			return f, nil
		},
		Options: []rclonefs.Option{{Name: "url"}},
	})
	onTop(t, "nas")

	if _, err := rclonefs.NewFs(ctx, "top:"); err != nil {
		t.Fatal(err)
	}
	run := opened[len(opened)-1]
	if err := Check(ctx, "top"); err != nil {
		t.Fatal(err)
	}
	if len(closed) == 0 {
		t.Fatal("the look did not log out")
	}
	for _, n := range closed {
		if n == run {
			t.Error("the look closed the connection the run was using")
		}
	}
}
