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
| **Discord**, **Slack** | Die Webhook-Adresse des Kanals. |
| **ntfy** | Die Adresse des Themas. Ein Token nur, wenn das Thema eines verlangt. |
| **Gotify** | Die Adresse deines Servers und ein App-Token. |
| **Matrix** | Den Heimserver, den Raum und ein Zugangstoken. Das Konto muss im Raum sein. |
| **Apprise** | Die Adresse eines Apprise-API-Servers, den du betreibst. |
| **Shoutrrr** | Eine Adresse je Dienst, zum Beispiel `telegram://token@telegram?chats=@channel`. Damit erreichst du Telegram, Pushover, Teams und über zwanzig weitere, ohne einen Server. |
| **Healthchecks.io** | Die Adresse eines Checks. Siehe unten. |
| **E-Mail** | Mailserver, Port, Verschlüsselung, Anmeldung, Absender und Empfänger. |
| **Webhook** | Eine beliebige Adresse mit der Methode, den Headern und dem Inhalt, die du festlegst. |

Die eigenen Benachrichtigungen von Unraid fehlen in der Liste, weil ein Container sie nicht senden kann. ntfy, Shoutrrr oder Apprise erreichen dasselbe Handy.

## Was wann gemeldet wird {#when}

| **Nachricht senden** | Du erfährst von |
|---|---|
| **Nie** | Nichts. Der Kanal behält seine Einstellungen. |
| **Wenn ein Lauf scheitert** | Gescheiterten Läufen und Aufträgen, die eine [Bremse](../safety.md#brakes) anhält. |
| **Nach jedem Lauf** | Jedem Lauf, ob gut oder schlecht. |

Zwei Schalter in der Karte **Anomalien** unter **Einstellungen > Sicherheitsnetz** ändern das für alle Kanäle:

- **Angehaltenen Auftrag melden** ist an. Schaltest du es aus, siehst du einen angehaltenen Auftrag nur in ArrowLoop.
- **Auch Hinweise melden** ist aus. Schalte es ein, um von Aufträgen zu erfahren, die immer wieder scheitern, überfällig sind oder etwas Ungewöhnliches getan haben.

## Merken, wenn gar nichts läuft {#healthchecks}

Ist der Server aus, kann er keine Nachricht senden. Ein Check bei Healthchecks.io merkt es, weil der Ping ausbleibt, auf den er wartet.

1. Leg dort einen Check mit demselben Zeitplan wie dein Auftrag an.
2. Füg den Kanal **Healthchecks.io** hinzu und gib die Ping-Adresse unter **Check für jeden Auftrag** ein.
3. Soll ein Auftrag einen eigenen Check haben, wähl ihn unter **Ein eigener Check** und gib eine andere Adresse ein.

Ein angehaltener Auftrag zählt als gescheitert. Benennst du einen Auftrag um, trag seinen eigenen Check noch einmal ein.

## Einen Kanal pausieren oder entfernen {#pause}

Klick auf **Bearbeiten** und schalte **Hierhin senden** aus. Der Kanal bleibt, sendet aber nichts. **Entfernen** löscht ihn.

Die Handy-App nutzt diese Kanäle nicht. Sie meldet ihre Läufe als Benachrichtigungen von Android.

In der Auftragsdatei: `"notify": {"channels": [...]}`. Siehe [Auftragsdatei](../reference/job-file.md).
