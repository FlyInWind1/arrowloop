package daemon

import (
	"archive/tar"
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/history"
	"github.com/junkerderprovinz/arrowloop/internal/job"
	"github.com/junkerderprovinz/arrowloop/internal/sealed"
)

func TestAnImportWaitsUntilNoJobRuns(t *testing.T) {
	dir := t.TempDir()
	for _, d := range []string{"left", "right"} {
		if err := os.Mkdir(filepath.Join(dir, d), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	path := filepath.Join(dir, "arrowloop.json")
	doc := `{"jobs":[{"name":"photos","left":"` + filepath.ToSlash(filepath.Join(dir, "left")) + `","right":"` + filepath.ToSlash(filepath.Join(dir, "right")) + `","state":"state/photos.db"}]}`
	if err := os.WriteFile(path, []byte(doc), 0o644); err != nil {
		t.Fatal(err)
	}
	cfg, err := job.Load(path)
	if err != nil {
		t.Fatal(err)
	}
	hist, err := history.Open(context.Background(), filepath.Join(dir, "history.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer hist.Close()
	r := New(cfg, hist, nil)
	backup, n, err := r.Export(context.Background(), "the vault")
	if err != nil {
		t.Fatal(err)
	}
	raw, _ := io.ReadAll(backup)
	backup.Close()

	photos := cfg.Jobs[0].Key()
	if !r.claim(photos, func(error) {}) {
		t.Fatal("photos was already claimed")
	}
	if err := r.Import(context.Background(), bytes.NewReader(raw), n, Sender{App: "the vault"}); !errors.Is(err, ErrBusy) {
		t.Fatalf("an import while photos runs: %v, want ErrBusy", err)
	}
	r.release(photos)
	if err := r.Import(context.Background(), bytes.NewReader(raw), n, Sender{App: "the vault"}); err != nil {
		t.Fatalf("an import once photos is done: %v", err)
	}
	r.mu.Lock()
	held := len(r.inflight)
	r.mu.Unlock()
	if held != 0 {
		t.Errorf("the import kept %d jobs claimed", held)
	}
	if entries, _ := os.ReadDir(dir); strings.Contains(listNames(entries), ".export-") {
		t.Errorf("the import left its stage: %s", listNames(entries))
	}
}

func listNames(entries []os.DirEntry) string {
	var b strings.Builder
	for _, e := range entries {
		b.WriteString(e.Name() + " ")
	}
	return b.String()
}

func TestAReceivedBackupLiesSealedInASealedFolder(t *testing.T) {
	sealed.Use(bytes.Repeat([]byte{7}, 32), true)
	t.Cleanup(func() { sealed.Use(nil, false) })
	var backup bytes.Buffer
	tw := tar.NewWriter(&backup)
	body := []byte(`{"jobs":[{"name":"surprise"}]}`)
	if err := tw.WriteHeader(&tar.Header{Name: "arrowloop.json", Mode: 0o600, Size: int64(len(body))}); err != nil {
		t.Fatal(err)
	}
	tw.Write(body)
	tw.Close()

	stage := t.TempDir()
	if err := receive(bytes.NewReader(backup.Bytes()), int64(backup.Len()), filepath.Join(stage, "backup.tar")); err != nil {
		t.Fatal(err)
	}
	files, _, err := new(Runner).unpack(bytes.NewReader(backup.Bytes()), stage)
	if err != nil {
		t.Fatal(err)
	}
	if got, err := sealed.ReadFile(files["arrowloop.json"]); err != nil || !bytes.Equal(got, body) {
		t.Errorf("the configuration reads back as %q, %v", got, err)
	}
	for _, path := range []string{files["arrowloop.json"], filepath.Join(stage, "backup.tar")} {
		if raw, _ := os.ReadFile(path); bytes.Contains(raw, []byte("surprise")) {
			t.Errorf("%s is in the clear", filepath.Base(path))
		}
	}
}
