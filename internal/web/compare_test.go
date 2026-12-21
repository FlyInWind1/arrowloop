package web_test

import (
	"bytes"
	"context"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

type comparison struct {
	Left, Right comparedSide
}

type comparedSide struct {
	Path     string
	Size     int64
	Mod      string
	Kind     string
	Text     *string
	Picture  string
	TooLarge bool
	Limit    int64
}

// setAside leaves name as an open conflict, the left side holding left and the
// right side right, both changed since a first run carried an older version
// across.
func setAside(t *testing.T, h *harness, name, left, right string) string {
	t.Helper()
	ctx := context.Background()
	stamp := func(dir string, when time.Time) {
		if err := os.Chtimes(filepath.Join(dir, name), when, when); err != nil {
			t.Fatalf("stamp: %v", err)
		}
	}
	write(t, h.left, name, "first")
	stamp(h.left, time.Now().Add(-2*time.Hour))
	if _, err := h.runner.Run(ctx, "photos"); err != nil {
		t.Fatalf("first run: %v", err)
	}
	write(t, h.left, name, left)
	stamp(h.left, time.Now().Add(-time.Hour))
	write(t, h.right, name, right)
	if _, err := h.runner.Run(ctx, "photos"); err != nil {
		t.Fatalf("second run: %v", err)
	}
	var list conflictList
	h.get(t, "/api/conflicts", &list)
	if len(list.Conflicts) != 1 {
		t.Fatalf("expected one conflict, got %+v", list)
	}
	return list.Conflicts[0].Copy
}

func compareAddress(job, copy string) string {
	return "/api/jobs/" + url.PathEscape(job) + "/conflicts/compare?copy=" + url.QueryEscape(copy)
}

func picture(t *testing.T, shade uint8) string {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 4, 3))
	for x := range 4 {
		for y := range 3 {
			img.Set(x, y, color.RGBA{shade, 90, 200, 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatalf("encode: %v", err)
	}
	return buf.String()
}

func TestComparingATextConflictGivesBothTexts(t *testing.T) {
	h := newHarness(t)
	copy := setAside(t, h, "notes.txt", "milk\neggs\n", "milk\nbread\neggs\n")

	var got comparison
	h.get(t, compareAddress("photos", copy), &got)
	for side, want := range map[string]struct {
		c    comparedSide
		text string
	}{"left": {got.Left, "milk\neggs\n"}, "right": {got.Right, "milk\nbread\neggs\n"}} {
		if want.c.Kind != "text" || want.c.Text == nil || *want.c.Text != want.text {
			t.Errorf("the %s side reads %+v, want the text %q", side, want.c, want.text)
		}
		if want.c.Size != int64(len(want.text)) || want.c.Mod == "" || want.c.Path == "" {
			t.Errorf("the %s side lacks its details: %+v", side, want.c)
		}
	}
	if got.Left.Path != copy && got.Right.Path != copy {
		t.Errorf("neither side names the set-aside copy %q: %+v", copy, got)
	}
}

func TestComparingAPictureConflictGivesBothPictures(t *testing.T) {
	h := newHarness(t)
	copy := setAside(t, h, "market.png", picture(t, 10), picture(t, 240))

	var got comparison
	h.get(t, compareAddress("photos", copy), &got)
	for _, s := range []comparedSide{got.Left, got.Right} {
		if s.Kind != "picture" || !strings.HasPrefix(s.Picture, "data:image/png;base64,") || s.Text != nil {
			t.Errorf("a side reads %+v, want a PNG picture", s)
		}
	}
	if got.Left.Picture == got.Right.Picture {
		t.Error("both sides carry the same picture")
	}
}

func TestComparingABinaryConflictGivesOnlyTheDetails(t *testing.T) {
	h := newHarness(t)
	copy := setAside(t, h, "bill.pdf", "%PDF-1.7\n\x00\x01\x02 left", "%PDF-1.7\n\x00\x01\x02 the right one")

	var got comparison
	h.get(t, compareAddress("photos", copy), &got)
	for _, s := range []comparedSide{got.Left, got.Right} {
		if s.Kind != "other" || s.Text != nil || s.Picture != "" || s.TooLarge {
			t.Errorf("a side reads %+v, want details without content", s)
		}
		if s.Size == 0 || s.Mod == "" || !strings.HasSuffix(s.Path, ".pdf") {
			t.Errorf("a side lacks its details: %+v", s)
		}
	}
}

func TestATextAboveTheLimitIsNotSent(t *testing.T) {
	h := newHarness(t)
	big := strings.Repeat("a line of a long log\n", (2<<20)/20)
	copy := setAside(t, h, "station.csv", "short\n", big)

	var got comparison
	h.get(t, compareAddress("photos", copy), &got)
	if !got.Right.TooLarge || got.Right.Text != nil || got.Right.Limit <= 0 || got.Right.Size != int64(len(big)) {
		t.Errorf("the large side reads %+v, want it marked too large with its limit and no text", got.Right)
	}
	if got.Right.Limit >= int64(len(big)) {
		t.Errorf("the limit %d does not sit under the size %d", got.Right.Limit, len(big))
	}
	if got.Left.TooLarge || got.Left.Text == nil || *got.Left.Text != "short\n" {
		t.Errorf("the small side reads %+v", got.Left)
	}
}

func TestComparingAnUnknownConflictIsNotFound(t *testing.T) {
	h := newHarness(t)
	setAside(t, h, "notes.txt", "left", "right edit")
	for _, address := range []string{
		compareAddress("photos", "notes.conflict-left-20260101-000000.txt"),
		compareAddress("nobody", "notes.conflict-left-20260101-000000.txt"),
	} {
		resp, err := h.srv.Client().Get(h.srv.URL + address)
		if err != nil {
			t.Fatalf("GET %s: %v", address, err)
		}
		var body struct{ Error string }
		_ = json.NewDecoder(resp.Body).Decode(&body)
		resp.Body.Close()
		if resp.StatusCode != http.StatusNotFound || strings.Contains(body.Error, "no such address") {
			t.Errorf("%s answered %s %q, want the conflict or job not found", address, resp.Status, body.Error)
		}
	}
}

func TestComparingReadsNothingOutsideTheJob(t *testing.T) {
	h := newHarness(t)
	setAside(t, h, "notes.txt", "left", "right edit")
	secret := "the sandbox's own file"
	write(t, h.dir, "secret.txt", secret)
	for _, copy := range []string{"", "../secret.txt", "../left/notes.txt", "/etc/passwd", filepath.ToSlash(filepath.Join(h.dir, "secret.txt")), "a/../../secret.txt"} {
		resp, err := h.srv.Client().Get(h.srv.URL + compareAddress("photos", copy))
		if err != nil {
			t.Fatalf("GET %q: %v", copy, err)
		}
		body, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		refused := resp.StatusCode == http.StatusBadRequest || resp.StatusCode == http.StatusNotFound
		if !refused || strings.Contains(string(body), secret) {
			t.Errorf("%q answered %s %s, want it refused", copy, resp.Status, body)
		}
	}
}
