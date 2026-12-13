package shadow

import (
	"context"
	"errors"
	"io"
	"sync"
)

// Broker starts the helper when a run first needs a shadow copy and stops it
// once no run needs one. Starting it is what makes Windows ask for
// administrator rights, so each run asks at most once.
type Broker struct {
	start func(context.Context) (io.ReadWriteCloser, error)

	mu     sync.Mutex
	client *Client
	// runs counts the runs that have asked for a copy and are not over.
	runs int
}

// NewBroker returns a Broker that starts the helper with start, which
// returns ErrDeclined when the person at the computer says no.
func NewBroker(start func(context.Context) (io.ReadWriteCloser, error)) *Broker {
	return &Broker{start: start}
}

// Run returns the Taker for one run.
func (b *Broker) Run() Taker { return &brokerRun{b: b} }

// brokerRun is one run's share of the helper. Every field is guarded by the
// broker's lock.
type brokerRun struct {
	b      *Broker
	joined bool
	// asked is set once this run started a helper or tried to, after which
	// a helper that is gone is not started again for it.
	asked   bool
	refused error
}

func (r *brokerRun) Take(ctx context.Context, volume string) (string, string, error) {
	b := r.b
	b.mu.Lock()
	defer b.mu.Unlock()
	if r.refused != nil {
		return "", "", r.refused
	}
	if !r.joined {
		r.joined = true
		b.runs++
	}
	if b.client == nil {
		if r.asked {
			return "", "", ErrHelperGone
		}
		r.asked = true
		conn, err := b.start(ctx)
		if err != nil {
			if errors.Is(err, ErrDeclined) {
				r.refused = err
			}
			return "", "", err
		}
		b.client = NewClient(conn)
	}
	id, device, err := b.client.Take(ctx, volume)
	if errors.Is(err, ErrHelperGone) {
		b.client.conn.Close()
		b.client = nil
	}
	return id, device, err
}

func (r *brokerRun) Drop(ctx context.Context, id string) error {
	b := r.b
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.client == nil {
		return ErrHelperGone
	}
	err := b.client.Drop(ctx, id)
	if errors.Is(err, ErrHelperGone) {
		b.client.conn.Close()
		b.client = nil
	}
	return err
}

func (r *brokerRun) Done() {
	b := r.b
	b.mu.Lock()
	defer b.mu.Unlock()
	if !r.joined {
		return
	}
	r.joined = false
	b.runs--
	if b.runs == 0 && b.client != nil {
		b.client.Close()
		b.client = nil
	}
}
