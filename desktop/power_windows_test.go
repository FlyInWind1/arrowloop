//go:build windows

package main

import "testing"

func TestACappedOrPaidConnectionIsMetered(t *testing.T) {
	for cost, want := range map[uint32]bool{
		0:       false, // unknown
		0x1:     false, // unrestricted
		0x2:     true,  // up to a limit
		0x4:     true,  // paid by the byte
		0x10002: true,  // up to a limit, which is used up
		0x40001: false, // unrestricted while roaming
	} {
		if got := metered(cost); got != want {
			t.Errorf("cost %#x is metered: %v, want %v", cost, got, want)
		}
	}
}

func TestWindowsNamesTheCostOfTheConnection(t *testing.T) {
	cost, err := networkCost()
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("cost %#x", cost)
}
