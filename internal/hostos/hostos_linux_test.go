package hostos

import (
	"os"
	"path/filepath"
	"testing"
)

func TestAndroidVersionIsNotLookedUpOnPath(t *testing.T) {
	dir := t.TempDir()
	fake := filepath.Join(dir, "getprop")
	if err := os.WriteFile(fake, []byte("#!/bin/sh\necho 99\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir)
	if got := local(); got == "Android 99" {
		t.Errorf("local = %q, found getprop on PATH", got)
	}
}
