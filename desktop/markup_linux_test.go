package main

import (
	"testing"

	"github.com/junkerderprovinz/arrowloop/internal/daemon"
	"github.com/junkerderprovinz/arrowloop/internal/history"
)

func TestATooltipShowsAStoragesMarkupAsText(t *testing.T) {
	l := newTrayLive(nil)
	said := `403: <a href="https://files.example">sign in</a> & retry`
	l.follow(daemon.Event{Job: "photos", Phase: "finished", Run: &history.Run{Err: said}, Error: said})
	want := `ArrowLoop - photos: 403: &lt;a href="https://files.example"&gt;sign in&lt;/a&gt; &amp; retry`
	if got := tooltipText(l.tooltip()); got != want {
		t.Errorf("the tooltip is %q, want %q", got, want)
	}
	if got := tooltipText("ArrowLoop - photos & music"); got != "ArrowLoop - photos & music" {
		t.Errorf("a name without a tag became %q", got)
	}
}

func TestANotificationShowsMarkupAsTextWhereNobodySaysOtherwise(t *testing.T) {
	t.Setenv("DBUS_SESSION_BUS_ADDRESS", "unix:path=/nonexistent")
	if got, want := notificationText(`"<b>photos</b>" is held`), `"&lt;b&gt;photos&lt;/b&gt;" is held`; got != want {
		t.Errorf("the notification reads %q, want %q", got, want)
	}
}
