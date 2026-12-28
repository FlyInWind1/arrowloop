package scan

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"github.com/rclone/rclone/fs"

	"github.com/junkerderprovinz/arrowloop/internal/filter"
)

func symlinkOrSkip(t *testing.T, target, link string) {
	t.Helper()
	if err := os.Symlink(target, link); err != nil {
		t.Skipf("this system does not let the test create a symlink: %v", err)
	}
}

func TestTheListingNamesSymlinksItCannotCarry(t *testing.T) {
	side := sideWithSubfolder(t)
	symlinkOrSkip(t, filepath.Join(side.Root(), "top.txt"), filepath.Join(side.Root(), "Projects", "link.txt"))

	l, err := List(context.Background(), side, Options{})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(l.Unsupported) != 1 || l.Unsupported[0].Path != "Projects/link.txt" || l.Unsupported[0].Kind != "symbolic link" {
		t.Fatalf("unsupported %+v, want Projects/link.txt as a symbolic link", l.Unsupported)
	}
	if l.Files["projects/link.txt"] != nil || l.Files["Projects/link.txt"] != nil {
		t.Fatal("the symlink was listed as a file")
	}
}

func TestAKeptSymlinkIsListedAndNotNamed(t *testing.T) {
	ctx, ci := fs.AddConfig(context.Background())
	ci.Links = true
	root := sideWithSubfolder(t).Root()
	symlinkOrSkip(t, "../top.txt", filepath.Join(root, "Projects", "link.txt"))
	side, err := fs.NewFs(ctx, root)
	if err != nil {
		t.Fatalf("fs: %v", err)
	}

	l, err := List(ctx, side, Options{})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(l.Unsupported) != 0 {
		t.Fatalf("unsupported %+v, want none", l.Unsupported)
	}
	if e := l.Files["Projects/link.txt"+fs.LinkSuffix]; e == nil || e.Size != int64(len("../top.txt")) {
		t.Fatalf("the symlink was not listed as its translated file: %+v", l.Files)
	}
}

func TestAFollowedSymlinkIsNotNamed(t *testing.T) {
	root := sideWithSubfolder(t).Root()
	symlinkOrSkip(t, filepath.Join("..", "top.txt"), filepath.Join(root, "Projects", "link.txt"))
	t.Setenv("RCLONE_COPY_LINKS", "true")
	side, err := fs.NewFs(context.Background(), root)
	if err != nil {
		t.Fatalf("fs: %v", err)
	}

	l, err := List(context.Background(), side, Options{})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if l.Files["Projects/link.txt"] == nil {
		t.Fatalf("the followed link was not listed: %+v", l.Files)
	}
	if len(l.Unsupported) != 0 {
		t.Fatalf("unsupported %+v, want none", l.Unsupported)
	}
}

func TestAnExcludedSymlinkIsNotNamed(t *testing.T) {
	side := sideWithSubfolder(t)
	symlinkOrSkip(t, filepath.Join(side.Root(), "top.txt"), filepath.Join(side.Root(), "Projects", "link.txt"))
	exclude, err := filter.New([]string{"Projects/**"})
	if err != nil {
		t.Fatalf("compile: %v", err)
	}

	l, err := List(context.Background(), side, Options{Exclude: exclude})
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(l.Unsupported) != 0 {
		t.Fatalf("unsupported %+v, want none", l.Unsupported)
	}
}
