package web_test

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/fortress"

	"github.com/junkerderprovinz/arrowloop/internal/autobackup"
	"github.com/junkerderprovinz/arrowloop/internal/web"
)

type waitingView struct {
	Waiting *struct {
		App    string    `json:"app"`
		Device string    `json:"device"`
		At     time.Time `json:"at"`
	} `json:"waiting"`
}

// lockWith gives the engine of h the key made of b and a password.
func lockWith(t *testing.T, h *harness, b byte, password string) {
	t.Helper()
	h.runner.SetBackupLock(autobackup.OpenLock(h.dir, bytes.Repeat([]byte{b}, 32)))
	if password == "" {
		return
	}
	if err := h.runner.LockBackups("owner", password); err != nil {
		t.Fatal(err)
	}
}

func TestABackupFromAnotherInstallWaitsForItsPasswordOnThePage(t *testing.T) {
	made := engineFor(t, `{"jobs":[{"name":"pictures","left":"%[1]s/left","right":"%[1]s/right","state":"state/pictures.db"}]}`)
	lockWith(t, made, 1, "open sesame")
	h := newHarness(t)
	lockWith(t, h, 2, "")

	port := freeUDPPort(t)
	from := &web.Server{History: made.history, Runner: made.runner}
	to := &web.Server{History: h.history, Runner: h.runner}
	_, madeID := openFortress(t, "", onTheNetwork(t, port), "arrowloop", "Old tower", func(c *fortress.Config) { c.Export = from.FortressExport })
	engine, engineID := openFortress(t, "", onTheNetwork(t, port), "arrowloop", "Tower", func(c *fortress.Config) { c.Import = to.FortressImport })
	vault, vaultID := openFortress(t, "", onTheNetwork(t, port), "bombvault", "Tower vault", func(c *fortress.Config) {
		c.Uses = []string{fortress.ExportAction, fortress.ImportAction}
	})
	knows(t, vault, madeID, "arrowloop")
	knows(t, vault, engineID, "arrowloop")
	knows(t, engine, vaultID, "bombvault")
	if err := engine.SetPermission("bombvault", "arrowloop", fortress.ImportAction, true); err != nil {
		t.Fatal(err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	backup, err := vault.Export(ctx, madeID)
	if err != nil {
		t.Fatal(err)
	}
	raw, err := io.ReadAll(backup)
	backup.Close()
	if err != nil || bytes.Contains(raw, []byte("pictures")) {
		t.Fatalf("the vault keeps the names of the jobs in the clear, %v", err)
	}

	var before waitingView
	if h.get(t, "/api/config/waiting", &before); before.Waiting != nil {
		t.Fatalf("%+v waits before any backup came", before.Waiting)
	}
	if err := vault.Import(ctx, engineID, bytes.NewReader(raw), int64(len(raw))); refusal(err) != "key_missing" {
		t.Fatalf("handing it back answers %v, want key_missing", err)
	}
	var view waitingView
	if h.get(t, "/api/config/waiting", &view); view.Waiting == nil || view.Waiting.App != "bombvault" || view.Waiting.Device != "Tower vault" || view.Waiting.At.IsZero() {
		t.Fatalf("the page hears of %+v", view.Waiting)
	}

	for password, code := range map[string]string{"": "backup-locked", "wrong": "backup-password"} {
		resp := h.post(t, "/api/config/waiting", asJSON(t, map[string]string{"password": password}))
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusBadRequest || codeOf(t, string(body)) != code {
			t.Errorf("the password %q = %d %s, want %s", password, resp.StatusCode, body, code)
		}
	}
	if _, ok := h.runner.Config().Find("photos"); !ok {
		t.Error("a wrong password replaced the jobs")
	}
	resp := h.post(t, "/api/config/waiting", asJSON(t, map[string]string{"password": "open sesame"}))
	resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		t.Fatalf("the right password = %d", resp.StatusCode)
	}
	if _, ok := h.runner.Config().Find("pictures"); !ok {
		t.Errorf("after the password the jobs are %v", h.runner.Config().Jobs)
	}
	var after waitingView
	if h.get(t, "/api/config/waiting", &after); after.Waiting != nil {
		t.Errorf("%+v still waits after it went back", after.Waiting)
	}
	resp = h.post(t, "/api/config/waiting", `{"password":"open sesame"}`)
	resp.Body.Close()
	if resp.StatusCode != http.StatusNotFound {
		t.Errorf("a password for nothing = %d, want 404", resp.StatusCode)
	}
}
