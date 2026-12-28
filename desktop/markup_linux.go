package main

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/godbus/dbus/v5"
)

const notificationServer = "org.freedesktop.Notifications"

// notificationText is said as the notification server shows it unchanged.
// Without an answer the server counts as one that reads markup.
func notificationText(said string) string {
	var can []string
	if conn, err := dbus.SessionBus(); err == nil {
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		err := conn.Object(notificationServer, "/org/freedesktop/Notifications").
			CallWithContext(ctx, notificationServer+".GetCapabilities", 0).Store(&can)
		if err == nil && !slices.Contains(can, "body-markup") {
			return said
		}
	}
	return escapeMarkup(said)
}

// tooltipText is said as the panel shows it unchanged. A panel may guess from
// a tag or an escaped one whether to read markup, and would show the & of a
// text without either as an entity.
func tooltipText(said string) string {
	if !strings.Contains(said, "<") {
		return said
	}
	return escapeMarkup(said)
}

// escapeMarkup has a desktop that reads markup show s as it is written. A job
// name or the answer of a storage could carry a link or a picture otherwise.
// Escaping quotes too would show them as entities on GNOME.
func escapeMarkup(s string) string {
	return strings.NewReplacer("&", "&amp;", "<", "&lt;", ">", "&gt;").Replace(s)
}
