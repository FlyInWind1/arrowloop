package apply

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/member"
	rclonefs "github.com/rclone/rclone/fs"
	"github.com/rclone/rclone/fs/accounting"
	"github.com/rclone/rclone/fs/config"
	"github.com/rclone/rclone/fs/object"

	"github.com/junkerderprovinz/arrowloop/internal/peerfs"
	"github.com/junkerderprovinz/arrowloop/internal/shares"
)

// sharing hands every call, stream and upload straight to a share server, as
// the group does for a member that answers at once.
type sharing struct{ srv *shares.Server }

func (p sharing) serve(ctx context.Context, h http.Handler, method, path string, body io.Reader, n int64) *httptest.ResponseRecorder {
	req := httptest.NewRequestWithContext(ctx, method, path, body)
	req.ContentLength = n
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func (p sharing) Call(ctx context.Context, _, method, path string, body []byte) (int, []byte, error) {
	rec := p.serve(ctx, p.srv.Handler(), method, path, bytes.NewReader(body), int64(len(body)))
	return rec.Code, rec.Body.Bytes(), nil
}

func (p sharing) Stream(ctx context.Context, _, path string) (int, io.ReadCloser, error) {
	rec := p.serve(ctx, p.srv.Stream(), http.MethodGet, path, http.NoBody, 0)
	return rec.Code, io.NopCloser(rec.Body), nil
}

func (p sharing) Upload(ctx context.Context, _, path string, body io.Reader, n int64) (int, []byte, error) {
	rec := p.serve(ctx, p.srv.Upload(), http.MethodPost, path, body, n)
	return rec.Code, rec.Body.Bytes(), nil
}

func TestAnUploadWaitingForItsTurnAtAPairedDeviceIsNotGivenUp(t *testing.T) {
	quickly(t)
	stallAfter = time.Second
	srv := shares.New(func() []shares.Share { return []shares.Share{{ID: "docs", Path: t.TempDir(), Write: true}} })
	srv.CallerOf = func(context.Context) (group.Caller, bool) {
		return group.Caller{ID: "attic", Kind: member.KindInstance}, true
	}
	peerfs.Use(func() peerfs.Peer { return sharing{srv} })
	t.Cleanup(func() { peerfs.Use(nil) })
	config.FileSetValue("busy-phone", "type", peerfs.Name)
	config.FileSetValue("busy-phone", "member", "busy-phone")
	config.FileSetValue("busy-phone", "share", "docs")
	t.Cleanup(func() { config.LoadedData().DeleteSection("busy-phone") })

	ctx := accounting.WithStatsGroup(context.Background(), t.Name())
	dst, err := rclonefs.NewFs(ctx, "busy-phone:")
	if err != nil {
		t.Fatal(err)
	}
	// Two big files on their way take both of the member's upload slots for
	// longer than a stall.
	release := make(chan struct{})
	busy := make(chan error, 2)
	for _, name := range []string{"film-1.mkv", "film-2.mkv"} {
		r, w := io.Pipe()
		go func() {
			<-release
			_, _ = w.Write([]byte("frames"))
			_ = w.Close()
		}()
		go func() {
			_, err := dst.Put(ctx, r, object.NewStaticObjectInfo(name, time.Now(), 6, true, nil, nil))
			busy <- err
		}()
	}
	time.Sleep(100 * time.Millisecond)
	time.AfterFunc(3*stallAfter, func() { close(release) })

	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "note.txt"), []byte("hello"), 0o644); err != nil {
		t.Fatal(err)
	}
	src, err := rclonefs.NewFs(ctx, dir)
	if err != nil {
		t.Fatal(err)
	}
	err = copyFile(ctx, dst, src, "note.txt", "note.txt")
	if errors.As(err, new(*stalledError)) {
		t.Errorf("a file that waited for its turn was given up as a dead connection: %v", err)
	} else if err != nil {
		t.Errorf("copy: %v", err)
	}
	for range 2 {
		if err := <-busy; err != nil {
			t.Errorf("a file on its way: %v", err)
		}
	}
}
