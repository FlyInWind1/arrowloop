package shadow

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"net"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// helperWMI stands in for WMI and the drive check in the helper, and records
// what it was asked to take and remove.
type helperWMI struct {
	taken, removed []string
}

func fakeHelperWMI(t *testing.T) *helperWMI {
	t.Helper()
	w := &helperWMI{}
	createWas, removeWas, localWas := create, remove, localDrive
	t.Cleanup(func() { create, remove, localDrive = createWas, removeWas, localWas })
	create = func(_ context.Context, volume string) (string, string, error) {
		w.taken = append(w.taken, volume)
		return "{copy of " + volume + "}", `\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy3`, nil
	}
	remove = func(_ context.Context, id string) error {
		w.removed = append(w.removed, id)
		return nil
	}
	localDrive = func(volume string) bool { return volume == "C:" || volume == "D:" }
	return w
}

// helper serves one connection the way the elevated helper does and returns
// the app's end of it, the ledger, and what Serve returned once it is done.
func helper(t *testing.T, idle time.Duration) (net.Conn, string, <-chan error) {
	t.Helper()
	app, own := net.Pipe()
	ledger := filepath.Join(t.TempDir(), "shadow-copies.json")
	done, finished := make(chan error, 1), make(chan struct{})
	go func() {
		defer close(finished)
		done <- Serve(context.Background(), own, ledger, idle)
	}()
	// Before the fakes are put back, which the helper uses on its way out.
	t.Cleanup(func() {
		app.Close()
		<-finished
	})
	return app, ledger, done
}

func ended(t *testing.T, done <-chan error) error {
	t.Helper()
	select {
	case err := <-done:
		return err
	case <-time.After(5 * time.Second):
		t.Fatal("the helper is still serving")
		return nil
	}
}

func TestTheHelperTakesACopyAndRemovesItWhenAsked(t *testing.T) {
	wmi := fakeHelperWMI(t)
	conn, ledger, done := helper(t, time.Minute)
	c := NewClient(conn)
	ctx := context.Background()

	id, device, err := c.Take(ctx, "C:")
	if err != nil {
		t.Fatal(err)
	}
	if id != "{copy of C:}" || device != `\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy3` {
		t.Errorf("got %q at %q", id, device)
	}
	if listed, _ := readLedger(ledger); len(listed) != 1 || listed[0].ID != id {
		t.Errorf("the ledger lists %v, want the copy just taken", listed)
	}

	if err := c.Drop(ctx, id); err != nil {
		t.Fatal(err)
	}
	if len(wmi.removed) != 1 {
		t.Errorf("removed %v, want the one copy", wmi.removed)
	}
	if listed, _ := readLedger(ledger); len(listed) != 0 {
		t.Errorf("the ledger still lists %v", listed)
	}

	if err := c.Close(); err != nil {
		t.Fatal(err)
	}
	if err := ended(t, done); err != nil {
		t.Errorf("the helper ended with %v after being asked to quit", err)
	}
}

func TestTheHelperGivesTheSameCopyForAVolumeAskedForTwice(t *testing.T) {
	wmi := fakeHelperWMI(t)
	conn, _, _ := helper(t, time.Minute)
	c := NewClient(conn)

	first, _, err := c.Take(context.Background(), "C:")
	if err != nil {
		t.Fatal(err)
	}
	again, _, err := c.Take(context.Background(), "c:")
	if err != nil {
		t.Fatal(err)
	}
	if first != again || len(wmi.taken) != 1 {
		t.Errorf("took %v and answered %q then %q, want one copy", wmi.taken, first, again)
	}
}

func TestTheHelperTakesCopiesOfLocalDrivesAlone(t *testing.T) {
	wmi := fakeHelperWMI(t)
	conn, _, _ := helper(t, time.Minute)
	c := NewClient(conn)

	for _, volume := range []string{
		"Z:",
		`C:\Windows`,
		`C:'; Remove-Item C:\ -Recurse; '`,
		`\\server\share`,
		`\\?\GLOBALROOT\Device\HarddiskVolume1`,
		"CC:",
		"1:",
		"",
	} {
		if _, _, err := c.Take(context.Background(), volume); err == nil {
			t.Errorf("took a copy of %q", volume)
		}
	}
	if len(wmi.taken) != 0 {
		t.Errorf("asked WMI for %v", wmi.taken)
	}
}

func TestTheHelperRemovesOnlyCopiesItTookItself(t *testing.T) {
	wmi := fakeHelperWMI(t)
	conn, _, _ := helper(t, time.Minute)
	c := NewClient(conn)

	if err := c.Drop(context.Background(), "{a restore point}"); err == nil {
		t.Error("removed a copy somebody else took")
	}
	if _, _, err := c.Take(context.Background(), "C:"); err != nil {
		t.Fatal(err)
	}
	if err := c.Drop(context.Background(), `{copy of C:}' OR ID LIKE '%`); err == nil {
		t.Error("removed a copy by a made-up id")
	}
	if len(wmi.removed) != 0 {
		t.Errorf("asked WMI to remove %v", wmi.removed)
	}
}

// Only ArrowLoop's own app talks to the helper, so anything else means the
// other end is not that app, and the helper stops serving it.
func TestTheHelperHangsUpOnARequestItDoesNotKnow(t *testing.T) {
	for name, line := range map[string]string{
		"another kind":  `{"op":"read","path":"C:\\Windows\\System32\\config\\SAM"}`,
		"an extra key":  `{"op":"take","volume":"C:","context":"Backup"}`,
		"broken json":   `{"op":"take",`,
		"an overlength": `{"op":"take","volume":"` + strings.Repeat("C", 1<<20) + `"}`,
	} {
		t.Run(name, func(t *testing.T) {
			wmi := fakeHelperWMI(t)
			conn, ledger, done := helper(t, time.Minute)
			c := NewClient(conn)
			if _, _, err := c.Take(context.Background(), "D:"); err != nil {
				t.Fatal(err)
			}

			go io.WriteString(conn, line+"\n")
			if err := ended(t, done); err == nil {
				t.Error("the helper ended as if asked to quit")
			}
			if len(wmi.removed) != 1 || wmi.removed[0] != "{copy of D:}" {
				t.Errorf("removed %v on the way out, want the copy it took", wmi.removed)
			}
			if listed, _ := readLedger(ledger); len(listed) != 0 {
				t.Errorf("the ledger still lists %v", listed)
			}
		})
	}
}

func TestTheHelperRemovesItsCopiesWhenTheAppGoesAway(t *testing.T) {
	wmi := fakeHelperWMI(t)
	conn, ledger, done := helper(t, time.Minute)
	if _, _, err := NewClient(conn).Take(context.Background(), "C:"); err != nil {
		t.Fatal(err)
	}

	conn.Close()
	ended(t, done)
	if len(wmi.removed) != 1 {
		t.Errorf("removed %v, want the copy the app left", wmi.removed)
	}
	if listed, _ := readLedger(ledger); len(listed) != 0 {
		t.Errorf("the ledger still lists %v", listed)
	}
}

func TestTheHelperLeavesWhenItHoldsNothingAndNobodyAsks(t *testing.T) {
	fakeHelperWMI(t)
	_, _, done := helper(t, 20*time.Millisecond)
	ended(t, done)
}

// A run can go on for hours after its copy was taken, with nothing to ask.
func TestTheHelperWaitsForARunThatHoldsACopy(t *testing.T) {
	fakeHelperWMI(t)
	conn, _, done := helper(t, 20*time.Millisecond)
	c := NewClient(conn)
	id, _, err := c.Take(context.Background(), "C:")
	if err != nil {
		t.Fatal(err)
	}

	time.Sleep(100 * time.Millisecond)
	select {
	case err := <-done:
		t.Fatalf("the helper left while the run held a copy: %v", err)
	default:
	}
	if err := c.Drop(context.Background(), id); err != nil {
		t.Fatal(err)
	}
}

func TestAClientTellsAHelperThatIsGoneFromARefusal(t *testing.T) {
	app, own := net.Pipe()
	go func() {
		bufio.NewReader(own).ReadString('\n')
		own.Close()
	}()
	_, _, err := NewClient(app).Take(context.Background(), "C:")
	if !errors.Is(err, ErrHelperGone) {
		t.Errorf("got %v, want ErrHelperGone", err)
	}
}

// Another account could open a pipe of the same name before the helper does.
// Whatever it answers, the app reads nothing but a shadow copy.
func TestAClientReadsFromNothingButAShadowCopy(t *testing.T) {
	for _, device := range []string{
		`C:\Users\someone\planted`,
		`\\?\GLOBALROOT\Device\HarddiskVolume3`,
		`\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy3\..\..\HarddiskVolume3`,
		`\\attacker\share`,
	} {
		app, own := net.Pipe()
		go func() {
			bufio.NewReader(own).ReadString('\n')
			fmt.Fprintf(own, "{\"id\":\"{x}\",\"device\":%q}\n", device)
		}()
		if _, _, err := NewClient(app).Take(context.Background(), "C:"); err == nil {
			t.Errorf("took %s for a shadow copy", device)
		}
		app.Close()
		own.Close()
	}
}

func TestAClientStopsReadingAnEndlessAnswer(t *testing.T) {
	app, own := net.Pipe()
	defer own.Close()
	go func() {
		bufio.NewReader(own).ReadString('\n')
		endless := strings.Repeat("x", 1<<12)
		for {
			if _, err := io.WriteString(own, endless); err != nil {
				return
			}
		}
	}()
	got := make(chan error, 1)
	go func() {
		_, _, err := NewClient(app).Take(context.Background(), "C:")
		got <- err
	}()
	select {
	case err := <-got:
		if !errors.Is(err, ErrHelperGone) {
			t.Errorf("got %v, want ErrHelperGone", err)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("the client is still reading")
	}
	app.Close()
}

func TestTheHelpersAnswerFitsWhatTheClientReads(t *testing.T) {
	fakeHelperWMI(t)
	create = func(context.Context, string) (string, string, error) {
		return "", "", errors.New(strings.Repeat("<WMI said no> ", 2000))
	}
	conn, _, _ := helper(t, time.Minute)
	fmt.Fprintln(conn, `{"op":"take","volume":"C:"}`)
	line, err := bufio.NewReader(conn).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	if len(line) > maxAnswer {
		t.Errorf("the answer is %d bytes, more than the %d a client reads", len(line), maxAnswer)
	}
	if !strings.Contains(line, "WMI said no") {
		t.Errorf("the answer %q lost the reason", line[:80])
	}
}
