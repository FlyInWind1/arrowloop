package remotes

import (
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	_ "github.com/rclone/rclone/backend/chunker"
	_ "github.com/rclone/rclone/backend/combine"
	_ "github.com/rclone/rclone/backend/crypt"
	_ "github.com/rclone/rclone/backend/union"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/object"
	"github.com/rclone/rclone/fs/operations"

	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
	"github.com/junkerderprovinz/arrowloop/internal/scan"
)

const written = "written by ArrowLoop"

// ownDir makes a configuration folder that no job may change, with the folder
// data beside it.
func ownDir(t *testing.T) (dir string) {
	t.Helper()
	top := t.TempDir()
	dir = filepath.Join(top, "config")
	for _, d := range []string{dir, filepath.Join(top, "data")} {
		if err := os.Mkdir(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	path := filepath.Join(dir, "arrowloop.json")
	if err := os.WriteFile(path, []byte(written), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := ownfiles.Keep(path); err != nil {
		t.Fatal(err)
	}
	return dir
}

func openFs(t *testing.T, path string) rclonefs.Fs {
	t.Helper()
	f, err := rclonefs.NewFs(context.Background(), path)
	if err != nil {
		t.Fatalf("open %s: %v", path, err)
	}
	return f
}

func put(f rclonefs.Fs, remote, content string) error {
	info := object.NewStaticObjectInfo(remote, time.Now(), int64(len(content)), true, nil, nil)
	_, err := f.Put(context.Background(), bytes.NewReader([]byte(content)), info)
	return err
}

func TestNoWayToALocalFolderWritesTheConfiguration(t *testing.T) {
	dir := filepath.ToSlash(ownDir(t))
	top := filepath.ToSlash(filepath.Dir(dir))
	for name, side := range map[string]struct{ path, remote string }{
		"plain":            {dir, "arrowloop.json"},
		"above":            {top, "config/arrowloop.json"},
		"inline":           {":local:" + dir, "arrowloop.json"},
		"alias":            {":alias,remote=" + quoted(dir) + ":", "arrowloop.json"},
		"combine":          {":combine,upstreams=" + quoted("a="+dir) + ":", "a/arrowloop.json"},
		"union":            {":union,create_policy=all,upstreams=" + quoted(dir+" "+top+"/data") + ":", "arrowloop.json"},
		"chunker":          {":chunker,remote=" + quoted(dir) + ":", "arrowloop.json"},
		"crypt":            {":crypt,remote=" + quoted(dir) + ",password=GTWxB1Di4Dcz_OX3pQ8R8rhXlGyVXjTMpA,filename_encryption=off,suffix=none,no_data_encryption:", "arrowloop.json"},
		"link":             {":local,links:" + dir, "arrowloop.json.rclonelink"},
		"another encoding": {":local,encoding=None:" + top, "data/．．/config/arrowloop.json"},
	} {
		t.Run(name, func(t *testing.T) {
			err := put(openFs(t, side.path), side.remote, "planted")
			if body, rerr := os.ReadFile(filepath.Join(dir, "arrowloop.json")); rerr != nil || string(body) != written {
				t.Errorf("the configuration holds %q (%v)", body, rerr)
			}
			if err == nil {
				t.Error("the write was taken")
			}
		})
	}
}

func TestTheConfigurationIsReadButNotChanged(t *testing.T) {
	ctx := context.Background()
	dir := ownDir(t)
	f := openFs(t, dir)
	data := openFs(t, filepath.Join(filepath.Dir(dir), "data"))
	entries, err := f.List(ctx, "")
	if err != nil || len(entries) != 1 {
		t.Fatalf("the folder lists %v (%v)", entries, err)
	}
	listed := entries[0].(rclonefs.Object)
	found, err := f.NewObject(ctx, "arrowloop.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := operations.CopyFile(ctx, data, f, "arrowloop.json", "arrowloop.json"); err != nil {
		t.Errorf("copying the configuration out: %v", err)
	}
	outside, err := data.NewObject(ctx, "arrowloop.json")
	if err != nil {
		t.Fatal(err)
	}
	info := object.NewStaticObjectInfo("arrowloop.json", time.Now(), 1, true, nil, nil)
	for name, change := range map[string]func() error{
		"update":       func() error { return listed.Update(ctx, bytes.NewReader([]byte("x")), info) },
		"remove":       func() error { return found.Remove(ctx) },
		"set the time": func() error { return found.SetModTime(ctx, time.Now()) },
		"set metadata": func() error {
			return found.(rclonefs.SetMetadataer).SetMetadata(ctx, rclonefs.Metadata{"mode": "0666"})
		},
		"make a folder": func() error { return f.Mkdir(ctx, "new") },
		"remove folder": func() error { return f.Rmdir(ctx, "") },
		"move in":       func() error { _, err := f.Features().Move(ctx, outside, "arrowloop.json"); return err },
		"move out":      func() error { _, err := data.Features().Move(ctx, found, "taken"); return err },
		"stream":        func() error { _, err := f.Features().PutStream(ctx, io.LimitReader(nil, 0), info); return err },
		"write at":      func() error { _, err := f.Features().OpenWriterAt(ctx, "arrowloop.json", 1); return err },
	} {
		if err := change(); !errors.Is(err, ownfiles.ErrOwn) {
			t.Errorf("%s answered %v", name, err)
		}
	}
	if err := f.Mkdir(ctx, ""); err != nil {
		t.Errorf("making the folder that is there already: %v", err)
	}
	if body, err := os.ReadFile(filepath.Join(dir, "arrowloop.json")); err != nil || string(body) != written {
		t.Errorf("the configuration holds %q (%v)", body, err)
	}
}

func TestAFolderBesideTheConfigurationTakesEveryChange(t *testing.T) {
	ctx := context.Background()
	f := openFs(t, filepath.Join(filepath.Dir(ownDir(t)), "data"))
	if err := put(f, "sub/a", "a"); err != nil {
		t.Fatal(err)
	}
	if err := operations.MoveFile(ctx, f, f, "b", "sub/a"); err != nil {
		t.Fatal(err)
	}
	if err := f.Rmdir(ctx, "sub"); err != nil {
		t.Error(err)
	}
	o, err := f.NewObject(ctx, "b")
	if err != nil {
		t.Fatal(err)
	}
	if err := o.Remove(ctx); err != nil {
		t.Error(err)
	}
}

func TestAKeptLinkLeadsNoChangeOutOfTheJobsFolder(t *testing.T) {
	ctx := context.Background()
	top := t.TempDir()
	side, outside := filepath.Join(top, "side"), filepath.Join(top, "outside")
	for _, d := range []string{side, outside} {
		if err := os.Mkdir(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(outside, "keep"), []byte("own"), 0o644); err != nil {
		t.Fatal(err)
	}
	ctx, ci := rclonefs.AddConfig(ctx)
	ci.Links = true
	f, err := rclonefs.NewFs(ctx, side)
	if err != nil {
		t.Fatal(err)
	}
	if err := put(f, "d"+rclonefs.LinkSuffix, outside); err != nil {
		t.Skipf("this system makes no links: %v", err)
	}
	if err := put(f, "own"+rclonefs.LinkSuffix, filepath.Join(outside, "keep")); err != nil {
		t.Fatal(err)
	}
	if err := put(f, "a", "planted"); err != nil {
		t.Fatal(err)
	}
	a, err := f.NewObject(ctx, "a")
	if err != nil {
		t.Fatal(err)
	}

	_ = put(f, "d/planted", "planted")
	_ = put(f, "own", "planted")
	_ = f.Mkdir(ctx, "d/planted")
	_, _ = f.Features().Move(ctx, a, "d/keep")
	if o, err := f.NewObject(ctx, "d/keep"); err == nil {
		t.Error("a file outside the folder counts as one inside")
		_ = o.Remove(ctx)
	}
	entries, err := os.ReadDir(outside)
	if err != nil || len(entries) != 1 {
		t.Errorf("the folder outside holds %v (%v)", entries, err)
	}
	if body, err := os.ReadFile(filepath.Join(outside, "keep")); err != nil || string(body) != "own" {
		t.Errorf("the file outside holds %q (%v)", body, err)
	}
}

func TestAFolderThatIsALinkTakesNoChange(t *testing.T) {
	ctx := context.Background()
	top := t.TempDir()
	side, outside := filepath.Join(top, "side"), filepath.Join(top, "outside")
	for _, d := range []string{side, outside} {
		if err := os.Mkdir(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.WriteFile(filepath.Join(outside, "keep"), []byte("own"), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"d", "e" + rclonefs.LinkSuffix, ".arrowloop"} {
		linkFolder(t, filepath.Join(side, name), outside)
	}
	f := openFs(t, side)
	if err := put(f, "a", "planted"); err != nil {
		t.Fatal(err)
	}
	a, err := f.NewObject(ctx, "a")
	if err != nil {
		t.Fatal(err)
	}

	for name, change := range map[string]func() error{
		"put":           func() error { return put(f, "d/planted", "planted") },
		"put deeper":    func() error { return put(f, "d/sub/planted", "planted") },
		"put by suffix": func() error { return put(f, "e"+rclonefs.LinkSuffix+"/planted", "planted") },
		"mkdir":         func() error { return f.Mkdir(ctx, "d/planted") },
		"move": func() error {
			_, err := f.Features().Move(ctx, a, "d/keep")
			return err
		},
		"remove": func() error {
			o, err := f.NewObject(ctx, "d/keep")
			if err != nil {
				return err
			}
			return o.Remove(ctx)
		},
	} {
		if err := change(); err == nil {
			t.Errorf("%s went through the link", name)
		}
	}
	entries, err := os.ReadDir(outside)
	if err != nil || len(entries) != 1 {
		t.Errorf("the folder outside holds %v (%v)", entries, err)
	}
	if body, err := os.ReadFile(filepath.Join(outside, "keep")); err != nil || string(body) != "own" {
		t.Errorf("the file outside holds %q (%v)", body, err)
	}

	if err := put(f, ".arrowloop/trash/a", "old"); err != nil {
		t.Errorf("the trash of someone who keeps it on another drive: %v", err)
	}
}

func TestARefusedWriteNamesTheLinkInItsWay(t *testing.T) {
	side, outside := t.TempDir(), t.TempDir()
	link := filepath.Join(side, "a", "d")
	if err := os.Mkdir(filepath.Dir(link), 0o755); err != nil {
		t.Fatal(err)
	}
	linkFolder(t, link, outside)
	from := t.TempDir()
	if err := os.WriteFile(filepath.Join(from, "x"), []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	src, err := openFs(t, from).NewObject(context.Background(), "x")
	if err != nil {
		t.Fatal(err)
	}

	_, err = operations.Copy(context.Background(), openFs(t, side), nil, "a/d/x", src)
	var through *scan.LinkError
	if !errors.As(err, &through) {
		t.Fatalf("the refusal reads %v, which names no link", err)
	}
	got, err := filepath.EvalSymlinks(filepath.Dir(through.Folder))
	want, wantErr := filepath.EvalSymlinks(filepath.Dir(link))
	if err != nil || wantErr != nil || got != want || filepath.Base(through.Folder) != "d" {
		t.Errorf("the refusal names %s, want %s (%v, %v)", through.Folder, link, err, wantErr)
	}
}

func TestALinkIsWrittenThroughWhereLinksAreFollowed(t *testing.T) {
	side, outside := t.TempDir(), t.TempDir()
	linkFolder(t, filepath.Join(side, "d"), outside)
	t.Setenv("RCLONE_COPY_LINKS", "true")
	if err := put(openFs(t, side), "d/a", "a"); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(outside, "a")); err != nil {
		t.Error(err)
	}
}

// linkFolder makes a link to a folder, on Windows a junction, which anyone may
// create there.
func linkFolder(t *testing.T, at, target string) {
	t.Helper()
	if runtime.GOOS != "windows" {
		if err := os.Symlink(target, at); err != nil {
			t.Fatal(err)
		}
		return
	}
	if out, err := exec.Command("cmd", "/c", "mklink", "/J", at, target).CombinedOutput(); err != nil {
		t.Fatalf("make a junction: %v: %s", err, out)
	}
}
