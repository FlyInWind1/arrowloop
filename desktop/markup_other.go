//go:build !linux

package main

func notificationText(said string) string { return said }

func tooltipText(said string) string { return said }
