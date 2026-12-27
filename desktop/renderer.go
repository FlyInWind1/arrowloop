package main

const (
	noDMABuf     = "WEBKIT_DISABLE_DMABUF_RENDERER"
	sharedMemory = "WEBKIT_DMABUF_RENDERER_FORCE_SHM"
)

// rendererFor returns the variables WebKitGTK 2.<minor> needs to draw on this
// card. NVIDIA's driver cannot import DMA-BUF frames, and with the renderer off
// WebKit draws on one CPU thread. From 2.44 on it can use shared memory instead.
func rendererFor(nvidia bool, minor int) map[string]string {
	switch {
	case !nvidia:
		return nil
	case minor < 44:
		return map[string]string{noDMABuf: "1"}
	default:
		return map[string]string{noDMABuf: "0", sharedMemory: "1"}
	}
}
