package shares_test

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/junkerderprovinz/parleyport/kit/group"
	"github.com/junkerderprovinz/parleyport/kit/member"

	"github.com/junkerderprovinz/arrowloop/internal/ownfiles"
	"github.com/junkerderprovinz/arrowloop/internal/shares"
)

// fixture is a server with a writable share "docs" and a read-only share
// "photos", called by an approved instance unless a test says otherwise.
type fixture struct {
	srv    *shares.Server
	docs   string
	photos string
	caller *group.Caller
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	f := &fixture{
		docs:   t.TempDir(),
		photos: t.TempDir(),
		caller: &group.Caller{ID: "cellar", Kind: member.KindInstance},
	}
	f.srv = shares.New(func() []shares.Share {
		return []shares.Share{
			{ID: "docs", Name: "Documents", Path: f.docs, Write: true},
			{ID: "photos", Name: "Photos", Path: f.photos},
		}
	})
	f.srv.CallerOf = func(context.Context) (group.Caller, bool) {
		if f.caller == nil {
			return group.Caller{}, false
		}
		return *f.caller, true
	}
	return f
}

func (f *fixture) call(t *testing.T, method, path string, body any) (int, []byte) {
	t.Helper()
	var in io.Reader = http.NoBody
	if body != nil {
		raw, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		in = bytes.NewReader(raw)
	}
	rec := httptest.NewRecorder()
	f.srv.Handler().ServeHTTP(rec, httptest.NewRequest(method, path, in))
	return rec.Code, rec.Body.Bytes()
}

func (f *fixture) list(t *testing.T, share, dir string) []shares.Entry {
	t.Helper()
	status, body := f.call(t, http.MethodGet, shares.CallPath+"list?"+url.Values{"share": {share}, "path": {dir}}.Encode(), nil)
	if status != http.StatusOK {
		t.Fatalf("list %s:%s = %d %s", share, dir, status, body)
	}
	var entries []shares.Entry
	if err := json.Unmarshal(body, &entries); err != nil {
		t.Fatal(err)
	}
	return entries
}

func (f *fixture) stream(t *testing.T, path string) (int, []byte) {
	t.Helper()
	rec := httptest.NewRecorder()
	f.srv.Stream().ServeHTTP(rec, httptest.NewRequest(http.MethodGet, path, http.NoBody))
	if rec.Code == http.StatusOK && rec.Header().Get("Content-Length") != strconv.Itoa(rec.Body.Len()) {
		t.Errorf("stream %s sent %d bytes under a Content-Length of %q", path, rec.Body.Len(), rec.Header().Get("Content-Length"))
	}
	return rec.Code, rec.Body.Bytes()
}

func (f *fixture) upload(t *testing.T, path string, body io.Reader, n int64) (int, []byte) {
	t.Helper()
	req := httptest.NewRequest(http.MethodPost, path, body)
	req.ContentLength = n
	rec := httptest.NewRecorder()
	f.srv.Upload().ServeHTTP(rec, req)
	return rec.Code, rec.Body.Bytes()
}

func write(t *testing.T, dir, name, content string) {
	t.Helper()
	p := filepath.Join(dir, filepath.FromSlash(name))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func names(entries []shares.Entry) string {
	var out []string
	for _, e := range entries {
		n := e.Name
		if e.Dir {
			n += "/"
		}
		out = append(out, n)
	}
	return strings.Join(out, " ")
}

func TestOnlyAnApprovedInstanceIsServed(t *testing.T) {
	f := newFixture(t)
	write(t, f.docs, "a.txt", "hello")
	for _, caller := range []*group.Caller{nil, {ID: "phone", Kind: member.KindMobile}} {
		f.caller = caller
		if status, _ := f.call(t, http.MethodGet, shares.CallPath+"shares", nil); status != http.StatusForbidden {
			t.Errorf("the share list for %+v = %d, want 403", caller, status)
		}
		if status, _ := f.stream(t, shares.FilesPath+"docs/a.txt"); status != http.StatusForbidden {
			t.Errorf("a stream for %+v = %d, want 403", caller, status)
		}
		if status, _ := f.upload(t, shares.FilesPath+"docs/b.txt", strings.NewReader("x"), 1); status != http.StatusForbidden {
			t.Errorf("an upload from %+v = %d, want 403", caller, status)
		}
	}
	if _, err := os.Stat(filepath.Join(f.docs, "b.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Error("an upload from a caller that was turned away was kept")
	}
}

func TestTheShareListLeavesOutWhereTheSharesLive(t *testing.T) {
	f := newFixture(t)
	status, body := f.call(t, http.MethodGet, shares.CallPath+"shares", nil)
	if status != http.StatusOK {
		t.Fatalf("shares = %d %s", status, body)
	}
	if bytes.Contains(body, []byte(filepath.Base(f.docs))) {
		t.Errorf("the share list %s gives away a folder on disk", body)
	}
	var got []shares.Shared
	if err := json.Unmarshal(body, &got); err != nil {
		t.Fatal(err)
	}
	want := []shares.Shared{{ID: "docs", Name: "Documents", Write: true}, {ID: "photos", Name: "Photos"}}
	if len(got) != len(want) || got[0] != want[0] || got[1] != want[1] {
		t.Errorf("shares = %+v, want %+v", got, want)
	}
}

func TestAListingShowsFilesAndFoldersWithSizeAndTime(t *testing.T) {
	f := newFixture(t)
	write(t, f.docs, "letters/to-anna.txt", "dear anna")
	write(t, f.docs, "notes.txt", "milk")
	when := time.Date(2026, 3, 1, 12, 0, 0, 0, time.UTC)
	if err := os.Chtimes(filepath.Join(f.docs, "notes.txt"), when, when); err != nil {
		t.Fatal(err)
	}

	entries := f.list(t, "docs", "")
	if got := names(entries); got != "letters/ notes.txt" {
		t.Fatalf("the share's top = %q, want a folder and a file", got)
	}
	if e := entries[1]; e.Size != 4 || !time.Unix(0, e.ModTime).Equal(when) {
		t.Errorf("notes.txt = %+v, want 4 bytes from %v", e, when)
	}
	if got := names(f.list(t, "docs", "letters")); got != "to-anna.txt" {
		t.Errorf("letters = %q", got)
	}

	status, body := f.call(t, http.MethodGet, shares.CallPath+"stat?share=docs&path=letters/to-anna.txt", nil)
	var e shares.Entry
	if status != http.StatusOK || json.Unmarshal(body, &e) != nil || e.Name != "to-anna.txt" || e.Size != 9 || e.Dir {
		t.Errorf("stat = %d %s", status, body)
	}
	if status, _ := f.call(t, http.MethodGet, shares.CallPath+"stat?share=docs&path=gone.txt", nil); status != http.StatusNotFound {
		t.Errorf("stat of a missing file = %d, want 404", status)
	}
	if status, _ := f.call(t, http.MethodGet, shares.CallPath+"list?share=docs&path=gone", nil); status != http.StatusNotFound {
		t.Errorf("list of a missing folder = %d, want 404", status)
	}
	if status, _ := f.call(t, http.MethodGet, shares.CallPath+"list?share=attic&path=", nil); status != http.StatusNotFound {
		t.Errorf("list of an unknown share = %d, want 404", status)
	}
}

func TestAPathCannotLeaveItsShare(t *testing.T) {
	f := newFixture(t)
	outside := t.TempDir()
	write(t, outside, "secret.txt", "the key under the mat")
	rel, err := filepath.Rel(f.docs, outside)
	if err != nil {
		t.Fatal(err)
	}
	up := filepath.ToSlash(rel) + "/secret.txt"

	if status, body := f.stream(t, shares.FilesPath+"docs/"+up); status == http.StatusOK {
		t.Errorf("a stream of %s answered %s", up, body)
	}
	if status, body := f.call(t, http.MethodGet, shares.CallPath+"stat?"+url.Values{"share": {"docs"}, "path": {up}}.Encode(), nil); status == http.StatusOK {
		t.Errorf("stat of %s answered %s", up, body)
	}
	if status, _ := f.call(t, http.MethodPost, shares.CallPath+"delete", map[string]string{"share": "docs", "path": up}); status == http.StatusNoContent {
		t.Errorf("delete of %s succeeded", up)
	}
	if _, err := os.Stat(filepath.Join(outside, "secret.txt")); err != nil {
		t.Errorf("the file outside the share: %v", err)
	}

	if err := os.Symlink(outside, filepath.Join(f.docs, "door")); err != nil {
		t.Skipf("this system makes no links here: %v", err)
	}
	if got := names(f.list(t, "docs", "")); got != "" {
		t.Errorf("the listing shows %q, want the link left out", got)
	}
	if status, body := f.stream(t, shares.FilesPath+"docs/door/secret.txt"); status == http.StatusOK {
		t.Errorf("a stream through a link out of the share answered %s", body)
	}
	if status, _ := f.upload(t, shares.FilesPath+"docs/door/planted.txt", strings.NewReader("x"), 1); status == http.StatusOK {
		t.Error("an upload through a link out of the share was taken")
	}
	if _, err := os.Stat(filepath.Join(outside, "planted.txt")); !errors.Is(err, os.ErrNotExist) {
		t.Error("an upload landed outside the share")
	}
}

func TestAReadOnlyShareRefusesEveryWrite(t *testing.T) {
	f := newFixture(t)
	write(t, f.photos, "beach/1.jpg", "sand")
	write(t, f.photos, "empty/.keep", "")
	if err := os.Remove(filepath.Join(f.photos, "empty", ".keep")); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		call string
		body map[string]any
	}{
		{"mkdir", map[string]any{"share": "photos", "path": "new"}},
		{"rmdir", map[string]any{"share": "photos", "path": "empty"}},
		{"delete", map[string]any{"share": "photos", "path": "beach/1.jpg"}},
		{"mtime", map[string]any{"share": "photos", "path": "beach/1.jpg", "mtime": 1}},
		{"move", map[string]any{"share": "photos", "from": "beach/1.jpg", "to": "beach/2.jpg"}},
	} {
		if status, body := f.call(t, http.MethodPost, shares.CallPath+c.call, c.body); status != http.StatusForbidden {
			t.Errorf("%s on a read-only share = %d %s, want 403", c.call, status, body)
		}
	}
	if status, _ := f.upload(t, shares.FilesPath+"photos/beach/1.jpg", strings.NewReader("mud"), 3); status != http.StatusForbidden {
		t.Errorf("an upload to a read-only share = %d, want 403", status)
	}
	if got := names(f.list(t, "photos", "")); got != "beach/ empty/" {
		t.Errorf("the read-only share holds %q after the refused writes", got)
	}
	if raw, _ := os.ReadFile(filepath.Join(f.photos, "beach", "1.jpg")); string(raw) != "sand" {
		t.Errorf("1.jpg holds %q", raw)
	}
}

func TestAShareAboveTheConfigurationLetsNobodyChangeIt(t *testing.T) {
	f := newFixture(t)
	write(t, f.docs, "apps/arrowloop/arrowloop.json", "own")
	write(t, f.docs, "notes.txt", "x")
	if err := ownfiles.Keep(filepath.Join(f.docs, "apps", "arrowloop", "arrowloop.json")); err != nil {
		t.Fatal(err)
	}
	own := "apps/arrowloop/arrowloop.json"
	for _, c := range []struct {
		call string
		body map[string]any
	}{
		{"mkdir", map[string]any{"share": "docs", "path": "apps/arrowloop/new"}},
		{"delete", map[string]any{"share": "docs", "path": own}},
		{"mtime", map[string]any{"share": "docs", "path": own, "mtime": 1}},
		{"move", map[string]any{"share": "docs", "from": "notes.txt", "to": own}},
		{"move", map[string]any{"share": "docs", "from": own, "to": "taken"}},
		{"move", map[string]any{"share": "docs", "from": "apps", "to": "elsewhere"}},
	} {
		if status, body := f.call(t, http.MethodPost, shares.CallPath+c.call, c.body); status != http.StatusForbidden {
			t.Errorf("%s %v = %d %s, want 403", c.call, c.body, status, body)
		}
	}
	if status, _ := f.upload(t, shares.FilesPath+"docs/"+own, strings.NewReader("planted"), 7); status != http.StatusForbidden {
		t.Errorf("an upload over the configuration = %d, want 403", status)
	}
	if raw, err := os.ReadFile(filepath.Join(f.docs, filepath.FromSlash(own))); string(raw) != "own" {
		t.Errorf("the configuration holds %q (%v)", raw, err)
	}
	if status, _ := f.upload(t, shares.FilesPath+"docs/apps/other.txt", strings.NewReader("x"), 1); status != http.StatusOK {
		t.Errorf("an upload beside the configuration folder = %d", status)
	}
}

func TestAShareAboveTheConfigurationHandsNothingOfItOut(t *testing.T) {
	f := newFixture(t)
	write(t, f.docs, "apps/arrowloop/arrowloop.json", "own")
	write(t, f.docs, "apps/arrowloop/keys/history.db", "own")
	write(t, f.docs, "apps/other/notes.txt", "x")
	if err := ownfiles.Keep(filepath.Join(f.docs, "apps", "arrowloop", "arrowloop.json")); err != nil {
		t.Fatal(err)
	}

	if got := names(f.list(t, "docs", "apps")); got != "other/" {
		t.Errorf("the folder above the configuration lists %q", got)
	}
	for _, path := range []string{"apps/arrowloop", "apps/arrowloop/arrowloop.json", "apps/arrowloop/keys/history.db"} {
		q := "?" + url.Values{"share": {"docs"}, "path": {path}}.Encode()
		for _, call := range []string{"list", "stat"} {
			if status, body := f.call(t, http.MethodGet, shares.CallPath+call+q, nil); status != http.StatusNotFound {
				t.Errorf("%s %s = %d %s, want 404", call, path, status, body)
			}
		}
		if status, body := f.stream(t, shares.FilesPath+"docs/"+path); status != http.StatusNotFound {
			t.Errorf("reading %s = %d %s, want 404", path, status, body)
		}
	}
	if status, body := f.stream(t, shares.FilesPath+"docs/apps/other/notes.txt"); status != http.StatusOK || string(body) != "x" {
		t.Errorf("reading a file beside the configuration folder = %d %s", status, body)
	}
}

func TestAStreamStartsAtTheOffsetAsked(t *testing.T) {
	f := newFixture(t)
	write(t, f.docs, "a.txt", "0123456789")
	for _, c := range []struct {
		query  string
		status int
		want   string
	}{
		{"", http.StatusOK, "0123456789"},
		{"?offset=4", http.StatusOK, "456789"},
		{"?offset=10", http.StatusOK, ""},
		{"?offset=11", http.StatusRequestedRangeNotSatisfiable, ""},
		{"?offset=-1", http.StatusBadRequest, ""},
	} {
		status, body := f.stream(t, shares.FilesPath+"docs/a.txt"+c.query)
		if status != c.status || status == http.StatusOK && string(body) != c.want {
			t.Errorf("stream%s = %d %q, want %d %q", c.query, status, body, c.status, c.want)
		}
	}
	if status, _ := f.stream(t, shares.FilesPath+"docs/"); status == http.StatusOK {
		t.Error("a stream of the share's folder answered 200")
	}
	if status, _ := f.stream(t, shares.FilesPath+"docs/missing.txt"); status != http.StatusNotFound {
		t.Errorf("a stream of a missing file = %d, want 404", status)
	}
}

// breaking reads what it holds and then fails, as an upload that broke off
// on the way does.
type breaking struct{ r io.Reader }

func (b breaking) Read(p []byte) (int, error) {
	n, err := b.r.Read(p)
	if errors.Is(err, io.EOF) {
		return n, group.ErrStreamBroken
	}
	return n, err
}

func TestAnUploadIsKeptOnlyOnceItArrivedWhole(t *testing.T) {
	f := newFixture(t)
	write(t, f.docs, "report.txt", "old")

	if status, _ := f.upload(t, shares.FilesPath+"docs/report.txt", breaking{strings.NewReader("new and")}, 20); status == http.StatusOK {
		t.Error("a broken upload was answered 200")
	}
	if raw, _ := os.ReadFile(filepath.Join(f.docs, "report.txt")); string(raw) != "old" {
		t.Errorf("after a broken upload the file holds %q, want the old content", raw)
	}
	if left, _ := os.ReadDir(f.docs); len(left) != 1 {
		t.Errorf("a broken upload left %d entries behind", len(left))
	}

	when := time.Date(2025, 12, 24, 18, 30, 0, 123_000_000, time.UTC)
	status, body := f.upload(t, shares.FilesPath+"docs/2026/q1/report.txt?mtime="+strconv.FormatInt(when.UnixNano(), 10), strings.NewReader("new"), 3)
	if status != http.StatusOK {
		t.Fatalf("upload = %d %s", status, body)
	}
	var e shares.Entry
	if err := json.Unmarshal(body, &e); err != nil || e.Name != "report.txt" || e.Size != 3 || !time.Unix(0, e.ModTime).Equal(when) {
		t.Errorf("the upload answered %s, want the file with its time", body)
	}
	info, err := os.Stat(filepath.Join(f.docs, "2026", "q1", "report.txt"))
	if err != nil || !info.ModTime().Equal(when) {
		t.Errorf("the uploaded file: %v, %v, want it from %v", info, err, when)
	}
	if got := names(f.list(t, "docs", "2026/q1")); got != "report.txt" {
		t.Errorf("the folder holds %q", got)
	}
}

func TestAnUploadIsHiddenUntilItIsWhole(t *testing.T) {
	f := newFixture(t)
	pr, pw := io.Pipe()
	done := make(chan int)
	go func() {
		status, _ := f.upload(t, shares.FilesPath+"docs/big.bin", pr, 6)
		done <- status
	}()
	if _, err := pw.Write([]byte("abc")); err != nil {
		t.Fatal(err)
	}
	if got := names(f.list(t, "docs", "")); got != "" {
		t.Errorf("halfway through an upload the share shows %q", got)
	}
	if _, err := pw.Write([]byte("def")); err != nil {
		t.Fatal(err)
	}
	_ = pw.Close()
	if status := <-done; status != http.StatusOK {
		t.Fatalf("upload = %d", status)
	}
	if got := names(f.list(t, "docs", "")); got != "big.bin" {
		t.Errorf("after the upload the share shows %q", got)
	}
}

func TestFoldersAreMadeAndRemoved(t *testing.T) {
	f := newFixture(t)
	post := func(call string, body map[string]any) int {
		status, _ := f.call(t, http.MethodPost, shares.CallPath+call, body)
		return status
	}
	if s := post("mkdir", map[string]any{"share": "docs", "path": "a/b/c"}); s != http.StatusNoContent {
		t.Fatalf("mkdir = %d", s)
	}
	if s := post("mkdir", map[string]any{"share": "docs", "path": "a/b/c"}); s != http.StatusNoContent {
		t.Errorf("mkdir of a folder that is there = %d, want 204", s)
	}
	if s := post("rmdir", map[string]any{"share": "docs", "path": "a"}); s != http.StatusConflict {
		t.Errorf("rmdir of a folder with something in it = %d, want 409", s)
	}
	if s := post("rmdir", map[string]any{"share": "docs", "path": "a/b/c"}); s != http.StatusNoContent {
		t.Errorf("rmdir of an empty folder = %d", s)
	}
	if s := post("rmdir", map[string]any{"share": "docs", "path": "a/b/c"}); s != http.StatusNotFound {
		t.Errorf("rmdir of a folder that is gone = %d, want 404", s)
	}
	write(t, f.docs, "a/file.txt", "x")
	if s := post("delete", map[string]any{"share": "docs", "path": "a/b"}); s != http.StatusConflict {
		t.Errorf("delete of a folder = %d, want 409", s)
	}
	if s := post("delete", map[string]any{"share": "docs", "path": "a/file.txt"}); s != http.StatusNoContent {
		t.Errorf("delete of a file = %d", s)
	}
	if s := post("delete", map[string]any{"share": "docs", "path": "a/file.txt"}); s != http.StatusNotFound {
		t.Errorf("delete of a file that is gone = %d, want 404", s)
	}
	if s := post("rmdir", map[string]any{"share": "docs", "path": ""}); s != http.StatusForbidden {
		t.Errorf("rmdir of the share itself = %d, want 403", s)
	}
}

func TestAFileIsMovedAndGivenATime(t *testing.T) {
	f := newFixture(t)
	write(t, f.docs, "inbox/scan.pdf", "pdf")
	status, body := f.call(t, http.MethodPost, shares.CallPath+"move", map[string]any{"share": "docs", "from": "inbox/scan.pdf", "to": "archive/2026/scan.pdf"})
	if status != http.StatusOK {
		t.Fatalf("move = %d %s", status, body)
	}
	var e shares.Entry
	if err := json.Unmarshal(body, &e); err != nil || e.Name != "scan.pdf" || e.Size != 3 {
		t.Errorf("move answered %s", body)
	}
	if got := names(f.list(t, "docs", "inbox")); got != "" {
		t.Errorf("inbox still holds %q", got)
	}

	when := time.Date(2024, 2, 29, 8, 0, 0, 0, time.UTC)
	status, body = f.call(t, http.MethodPost, shares.CallPath+"mtime", map[string]any{"share": "docs", "path": "archive/2026/scan.pdf", "mtime": when.UnixNano()})
	if status != http.StatusOK || json.Unmarshal(body, &e) != nil || !time.Unix(0, e.ModTime).Equal(when) {
		t.Fatalf("mtime = %d %s, want the file with its new time", status, body)
	}
	info, err := os.Stat(filepath.Join(f.docs, "archive", "2026", "scan.pdf"))
	if err != nil || !info.ModTime().Equal(when) {
		t.Errorf("the moved file: %v, %v, want it from %v", info, err, when)
	}
}

func TestANameThisSystemCannotStoreComesBackAsItWasSent(t *testing.T) {
	f := newFixture(t)
	name := `what? "now" <a|b>: *.txt`
	status, body := f.upload(t, shares.FilesPath+"docs/"+url.PathEscape(name), strings.NewReader("ok"), 2)
	if status != http.StatusOK {
		t.Fatalf("upload of %q = %d %s", name, status, body)
	}
	if got := f.list(t, "docs", ""); len(got) != 1 || got[0].Name != name {
		t.Errorf("the listing = %+v, want %q", got, name)
	}
	if status, body := f.stream(t, shares.FilesPath+"docs/"+url.PathEscape(name)); status != http.StatusOK || string(body) != "ok" {
		t.Errorf("stream of %q = %d %q", name, status, body)
	}
}

func TestShareSettingsAreChecked(t *testing.T) {
	abs := t.TempDir()
	for _, c := range []struct {
		list []shares.Share
		ok   bool
	}{
		{nil, true},
		{[]shares.Share{{ID: "docs", Path: abs}, {ID: "photos", Path: abs, Write: true}}, true},
		{[]shares.Share{{ID: "", Path: abs}}, false},
		{[]shares.Share{{ID: "a/b", Path: abs}}, false},
		{[]shares.Share{{ID: "..", Path: abs}}, false},
		{[]shares.Share{{ID: "docs", Path: "relative/folder"}}, false},
		{[]shares.Share{{ID: "docs", Path: abs}, {ID: "docs", Path: abs}}, false},
	} {
		if err := shares.Check(c.list); (err == nil) != c.ok {
			t.Errorf("Check(%+v) = %v, want ok=%v", c.list, err, c.ok)
		}
	}
}
