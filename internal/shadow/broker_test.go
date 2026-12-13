package shadow

import (
	"context"
	"errors"
	"io"
	"net"
	"path/filepath"
	"sync"
	"testing"
	"time"
)

// prompt stands in for starting the helper, which on a real desk means the
// Windows prompt for administrator rights.
type prompt struct {
	mu      sync.Mutex
	asked   int
	decline bool
	// helpers holds what each started helper's Serve returned.
	helpers []chan error
	// hangUp ends the helper started last from its side.
	hangUp func()
}

func (p *prompt) start(t *testing.T) func(context.Context) (io.ReadWriteCloser, error) {
	return func(context.Context) (io.ReadWriteCloser, error) {
		p.mu.Lock()
		defer p.mu.Unlock()
		p.asked++
		if p.decline {
			return nil, ErrDeclined
		}
		app, own := net.Pipe()
		done := make(chan error, 1)
		p.helpers = append(p.helpers, done)
		p.hangUp = func() { own.Close() }
		ledger := filepath.Join(t.TempDir(), "shadow-copies.json")
		finished := make(chan struct{})
		go func() {
			defer close(finished)
			done <- Serve(context.Background(), own, ledger, time.Minute)
		}()
		t.Cleanup(func() {
			app.Close()
			<-finished
		})
		return app, nil
	}
}

func (p *prompt) times() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.asked
}

func TestARunAsksForTheRightsOnceForAllItsVolumes(t *testing.T) {
	fakeHelperWMI(t)
	p := &prompt{}
	s := Through(NewBroker(p.start(t)).Run())
	ctx := context.Background()

	for _, dir := range []string{`C:\Users\me`, `D:\Photos`, `C:\Projects`} {
		if _, err := s.Root(ctx, dir); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Close(ctx); err != nil {
		t.Fatal(err)
	}
	if p.times() != 1 {
		t.Errorf("asked %d times, want once", p.times())
	}
}

func TestADeclinedRunIsNotAskedAgain(t *testing.T) {
	fakeHelperWMI(t)
	p := &prompt{decline: true}
	s := Through(NewBroker(p.start(t)).Run())

	for _, dir := range []string{`C:\Users\me`, `D:\Photos`} {
		if _, err := s.Root(context.Background(), dir); !errors.Is(err, ErrDeclined) {
			t.Errorf("%s: got %v, want ErrDeclined", dir, err)
		}
	}
	if p.times() != 1 {
		t.Errorf("asked %d times in one run, want once", p.times())
	}
}

func TestTheNextRunAsksAgainAfterADecline(t *testing.T) {
	fakeHelperWMI(t)
	p := &prompt{decline: true}
	b := NewBroker(p.start(t))
	ctx := context.Background()

	first := Through(b.Run())
	first.Root(ctx, `C:\Users\me`)
	first.Close(ctx)
	next := Through(b.Run())
	next.Root(ctx, `C:\Users\me`)
	if p.times() != 2 {
		t.Errorf("asked %d times over two runs, want once each", p.times())
	}
}

func TestRunsGoingAtOnceShareOneHelper(t *testing.T) {
	fakeHelperWMI(t)
	p := &prompt{}
	b := NewBroker(p.start(t))
	ctx := context.Background()

	one, two := Through(b.Run()), Through(b.Run())
	if _, err := one.Root(ctx, `C:\Users\me`); err != nil {
		t.Fatal(err)
	}
	if _, err := two.Root(ctx, `D:\Photos`); err != nil {
		t.Fatal(err)
	}
	if err := one.Close(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case <-p.helpers[0]:
		t.Fatal("the helper quit while another run still held a copy")
	default:
	}
	if err := two.Close(ctx); err != nil {
		t.Fatal(err)
	}
	select {
	case <-p.helpers[0]:
	case <-time.After(5 * time.Second):
		t.Error("the helper still runs after the last run was over")
	}
	if p.times() != 1 {
		t.Errorf("asked %d times, want once", p.times())
	}
}

func TestARunThatFindsNothingHeldOpenNeverAsks(t *testing.T) {
	p := &prompt{}
	if err := Through(NewBroker(p.start(t)).Run()).Close(context.Background()); err != nil {
		t.Fatal(err)
	}
	if p.times() != 0 {
		t.Errorf("asked %d times, want never", p.times())
	}
}

// The helper removes what it holds when it ends, so there is nothing a
// second prompt could still remove.
func TestRemovingACopyAfterTheHelperEndedNeverAsks(t *testing.T) {
	fakeHelperWMI(t)
	p := &prompt{}
	s := Through(NewBroker(p.start(t)).Run())
	if _, err := s.Root(context.Background(), `C:\Users\me`); err != nil {
		t.Fatal(err)
	}

	p.hangUp()
	<-p.helpers[0]
	s.Close(context.Background())
	if p.times() != 1 {
		t.Errorf("asked %d times, want once", p.times())
	}
}

func TestARunWhoseHelperEndedIsNotAskedAgain(t *testing.T) {
	fakeHelperWMI(t)
	p := &prompt{}
	s := Through(NewBroker(p.start(t)).Run())
	if _, err := s.Root(context.Background(), `C:\Users\me`); err != nil {
		t.Fatal(err)
	}

	p.hangUp()
	<-p.helpers[0]
	if _, err := s.Root(context.Background(), `D:\Photos`); err == nil {
		t.Error("got a copy from a helper that has ended")
	}
	if p.times() != 1 {
		t.Errorf("asked %d times in one run, want once", p.times())
	}
}
