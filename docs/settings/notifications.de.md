# Benachrichtigungen

ArrowLoop kann dir per Chat, Push oder E-Mail Bescheid geben, wenn ein Lauf scheitert. Du kannst so viele Kanäle hinzufügen, wie du willst.

## Einen Kanal hinzufügen {#add}

1. Öffne **Einstellungen > Benachrichtigungen** und klick auf **Kanal hinzufügen**.
2. Wähl den Dienst.
3. Füll die Felder aus, siehe die Tabelle unten.
4. Leg unter **Nachricht senden** fest, wann er sich meldet.
5. Klick auf **Speichern** und dann in der Zeile des Kanals auf **Test senden**.

![Die Seite Benachrichtigungen mit drei Kanälen, bei jedem steht, wann er sendet.](../assets/screenshots/notifications.webp)

Schlägt der Test fehl, steht der Grund in der Zeile.

Beispiel: ntfy auf deinem Handy. Denk dir ein Thema aus, das niemand errät, abonnier es in der ntfy-App und gib `https://ntfy.sh/my-arrowloop-7k2q` als **Adresse** ein.

![Das Formular eines ntfy-Kanals mit Schalter, Name, Zeitpunkt des Sendens und Adresse.](../assets/screenshots/notification-form.webp)

## Welcher Kanal was braucht {#channels}

| Kanal | Was du eingibst |
|---|---|
| **Discord**, **Slack** | Die Webhook-Adresse des Kanals. Du erstellst sie in Discord oder Slack, und was dorthin geht, erscheint im Kanal. |
| **ntfy** | Die Adresse des Themas. Ein Token nur, wenn das Thema eines verlangt. |
| **Gotify** | Die Adresse deines Servers und ein App-Token. |
| **Matrix** | Den Heimserver, den Raum und ein Zugangstoken. Das Konto muss im Raum sein. |
| **Apprise** | Die Adresse eines Apprise-API-Servers, den du betreibst. |
| **Shoutrrr** | Eine Adresse je Dienst, zum Beispiel `telegram://token@telegram?chats=@channel`. Damit erreichst du Telegram, Pushover, Teams und über zwanzig weitere, ohne einen Server. Wie die Adresse für einen Dienst aussieht, steht in der [Dokumentation von Shoutrrr](https://shoutrrr.nickfedor.com/). |
| **Healthchecks.io** | Die Adresse eines Checks. Siehe unten. |
| **E-Mail** | Mailserver, Port, Verschlüsselung, Anmeldung, Absender und Empfänger. |
| **Webhook** | Eine beliebige Adresse mit der Methode, den Headern und dem Inhalt, die du festlegst. |

Die eigenen Benachrichtigungen von Unraid fehlen in der Liste, weil ein Container sie nicht senden kann. ntfy, Shoutrrr oder Apprise erreichen dasselbe Handy.

## Was wann gemeldet wird {#when}

| **Nachricht senden** | Du erfährst von |
|---|---|
| **Nie** | Nichts. Der Kanal behält seine Einstellungen. |
| **Wenn ein Lauf scheitert** | Gescheiterten Läufen und Aufträgen, die eine [Bremse](../safety.md#brakes) zur Sicherheit angehalten hat, etwa weil zu viel gelöscht würde. |
| **Nach jedem Lauf** | Jedem Lauf, ob gut oder schlecht. |

Zwei Schalter in der Karte **Anomalien** unter **Einstellungen > Sicherheitsnetz** ändern das für alle Kanäle:

- **Angehaltenen Auftrag melden** ist an. Schaltest du es aus, siehst du einen angehaltenen Auftrag nur in ArrowLoop.
- **Auch Hinweise melden** ist aus. Schalte es ein, um von Aufträgen zu erfahren, die immer wieder scheitern, überfällig sind oder etwas Ungewöhnliches getan haben.

Findet die [monatliche Prüfung](../safety.md#monthly-check) beschädigte Dateien, wird das immer gemeldet, auf jedem Kanal, der nicht auf **Nie** steht.

## Merken, wenn gar nichts läuft {#healthchecks}

Ist der Server aus, kann er keine Nachricht senden. Der Dienst Healthchecks.io merkt es trotzdem. Er erwartet zu jedem Lauf ein kurzes Lebenszeichen, einen Ping, und warnt dich, wenn es ausbleibt.

1. Leg dort eine Überwachung an, einen Check. Gib ihm den Zeitplan deines Auftrags, bei mehreren den des Auftrags, der am häufigsten läuft.
2. Füg den Kanal **Healthchecks.io** hinzu und gib die Ping-Adresse unter **Check für jeden Auftrag** ein. Unter **Nachricht senden** passt alles außer **Nie**, denn der Ping geht bei jedem Lauf hinaus.
3. Soll ein Auftrag einen eigenen Check haben, wähl unter **Ein eigener Check** den Auftrag und gib die Adresse seines Checks ein.

Ein angehaltener Auftrag zählt als gescheitert.

## Einen Kanal pausieren oder entfernen {#pause}

Klick auf **Bearbeiten** und schalte **Hierhin senden** aus. Der Kanal bleibt, sendet aber nichts. **Entfernen** löscht ihn.

Die Handy-App nutzt diese Kanäle nicht. Sie meldet ihre Läufe als Benachrichtigungen von Android.

Nur wenn du Aufträge [als Datei](../reference/job-file.md) schreibst: `"notify": {"channels": [...]}`
