// Package logring keeps the newest log output in memory, so the bug report
// can carry it. The engine writes its log to stdout, which a container's
// owner reads with docker logs and the desktop app shows nowhere at all.
//
// The ring holds what this process wrote. After a restart it starts empty.
package logring

import (
	"io"
	"sync"
)

// Ring keeps the last bytes written to it. Use New to make one.
type Ring struct {
	mu   sync.Mutex
	buf  []byte
	pos  int
	full bool
}

// New returns a ring that keeps at most size bytes. A ring of no size takes
// every write and keeps nothing.
func New(size int) *Ring {
	return &Ring{buf: make([]byte, max(size, 0))}
}

// Write keeps p, dropping the oldest bytes once the ring is full. It never
// fails, since every log line of the process passes through it.
func (r *Ring) Write(p []byte) (int, error) {
	n, size := len(p), len(r.buf)
	if size == 0 {
		return n, nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	// Of a write larger than the ring the end is kept, which for a stack
	// trace names what failed.
	if n >= size {
		copy(r.buf, p[n-size:])
		r.pos, r.full = 0, true
		return n, nil
	}
	if written := copy(r.buf[r.pos:], p); written < n {
		copy(r.buf, p[written:])
		r.full = true
	}
	r.pos = (r.pos + n) % size
	if r.pos == 0 {
		r.full = true
	}
	return n, nil
}

// Tee writes to the ring and to w. The ring comes first: MultiWriter stops at
// the first error, and a windowed program on Windows has no stderr to write to.
func (r *Ring) Tee(w io.Writer) io.Writer {
	return io.MultiWriter(r, w)
}

// String is what the ring holds, oldest first.
func (r *Ring) String() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	if !r.full {
		return string(r.buf[:r.pos])
	}
	return string(r.buf[r.pos:]) + string(r.buf[:r.pos])
}

// Default is the ring of the process, which the engine's log goes through
// and the bug report reads. 1 MiB holds about ten thousand lines.
var Default = New(1 << 20)
