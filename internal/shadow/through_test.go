package shadow

import (
	"context"
	"testing"
)

// fakeTaker stands in for a helper process with the rights to take copies.
type fakeTaker struct {
	taken, dropped []string
	done           int
}

func (f *fakeTaker) Take(_ context.Context, volume string) (string, string, error) {
	f.taken = append(f.taken, volume)
	return "{copy of " + volume + "}", `\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy7`, nil
}

func (f *fakeTaker) Drop(_ context.Context, id string) error {
	f.dropped = append(f.dropped, id)
	return nil
}

func (f *fakeTaker) Done() { f.done++ }

func TestACopyTakenThroughAnotherProcessIsReadAndRemovedThroughIt(t *testing.T) {
	taker := &fakeTaker{}
	s := Through(taker)

	root, err := s.Root(context.Background(), `C:\Users\me`)
	if err != nil {
		t.Fatal(err)
	}
	if want := `\\?\GLOBALROOT\Device\HarddiskVolumeShadowCopy7\Users\me`; root != want {
		t.Errorf("root is %q, want %q", root, want)
	}
	if _, err := s.Root(context.Background(), `C:\Projects`); err != nil {
		t.Fatal(err)
	}
	if len(taker.taken) != 1 {
		t.Errorf("asked for %v, want one copy for the one volume", taker.taken)
	}

	if err := s.Close(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(taker.dropped) != 1 || taker.dropped[0] != "{copy of C:}" {
		t.Errorf("removed %v, want the copy of C:", taker.dropped)
	}
	if taker.done != 1 {
		t.Errorf("the taker heard the run was over %d times, want once", taker.done)
	}
}
