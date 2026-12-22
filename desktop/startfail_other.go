//go:build !windows

package main

// showError leaves the error to the log and stderr, which a start from a
// terminal shows.
func showError(string) {}
