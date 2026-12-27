package main

import (
	"maps"
	"testing"
)

func TestWebKitDrawsThroughSharedMemoryOnNVIDIA(t *testing.T) {
	got := rendererFor(true, 44)
	want := map[string]string{"WEBKIT_DISABLE_DMABUF_RENDERER": "0", "WEBKIT_DMABUF_RENDERER_FORCE_SHM": "1"}
	if !maps.Equal(got, want) {
		t.Errorf("WebKit 2.44 on NVIDIA gets %v, want %v", got, want)
	}
}

func TestAnOlderWebKitDrawsWithoutItsRendererOnNVIDIA(t *testing.T) {
	got := rendererFor(true, 42)
	want := map[string]string{"WEBKIT_DISABLE_DMABUF_RENDERER": "1"}
	if !maps.Equal(got, want) {
		t.Errorf("WebKit 2.42 on NVIDIA gets %v, want %v", got, want)
	}
}

func TestWebKitIsLeftAloneOnOtherCards(t *testing.T) {
	if got := rendererFor(false, 50); len(got) != 0 {
		t.Errorf("WebKit gets %v without an NVIDIA card", got)
	}
}
