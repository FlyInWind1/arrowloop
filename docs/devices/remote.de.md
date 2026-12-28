# Andere Geräte von hier aus

Nach dem [Koppeln](pairing.md) siehst du die Aufträge deiner anderen Geräte, startest sie und öffnest ihre ganze Oberfläche.

## Aufträge eines anderen Geräts sehen und starten {#jobs}

1. Öffne **Einstellungen > Instanzen**. Jedes gekoppelte Gerät hat eine Karte. Darauf steht, wie viele Aufträge es hat, wie viele davon laufen und wann der nächste startet.
2. Klapp auf einer Karte **Aufträge** auf.
3. Klick bei einem Auftrag auf **Jetzt ausführen**. Solange er läuft, heißt derselbe Knopf **Lauf abbrechen**.

![Die Seite Instanzen: zuerst dieses Gerät, dann der gekoppelte Laptop mit seinem Zustand und seinen Aufträgen.](../assets/screenshots/instances.webp)

Hat das andere Gerät ein Passwort, braucht deines auch eins. [Setz es](../settings/security.md#password) auf deinem Gerät, es darf ein anderes sein. Bis dahin siehst und startest du die Aufträge des anderen Geräts nicht.

Beispiel: Du bist mit dem Laptop unterwegs und startest `Photos` auf dem Server zu Hause.

Soll die Seite in der Seitenleiste stehen, schalte in der Karte **Seitenleiste** unter **Einstellungen > Aussehen** den Schalter **Instanzen** ein.

## Das ganze Gerät öffnen {#open}

Klick auf der Karte auf **Öffnen**. Ein Fenster zeigt die Oberfläche des Geräts, als säßest du davor, mit Vorschau, Papierkorb und Einstellungen. Das Passwort, den Sicherungsordner und die erlaubten Hostnamen änderst du nur am Gerät selbst.

Auch dafür braucht dein Gerät ein Passwort, wenn das andere eins hat.

## Einen Auftrag auf einem anderen Gerät bearbeiten {#edit}

Im Browser und in der Desktop-App kannst du einen Auftrag bearbeiten, ohne das Gerät zu öffnen:

1. Klick auf der Karte auf den Namen des Auftrags. Auf seiner Seite steht, zu welchem Gerät er gehört, zum Beispiel „Auf Laptop“.
2. Klick auf **Mehr > Bearbeiten**, ändere ihn und klick auf **Speichern**. **Pausieren** steht im selben Menü.

![Die Seite eines Auftrags auf einem anderen Gerät mit seinen letzten Läufen und dem Namen des Geräts, zu dem er gehört.](../assets/screenshots/remote-job.webp)

Hier wählst du aus den Zielen des Geräts, den [Datenträgern](../storage/drives.md), die dort angemeldet sind, und den Ordnern, die seine Aufträge schon nutzen. Für jeden anderen Ordner, einen neuen Auftrag, die Vorschau oder den Papierkorb nimmst du **Öffnen**.

Startet ein Auftrag Befehle vor oder nach einem Lauf, kannst du seinen Namen und seine Seiten nur auf dem Gerät selbst ändern.

## Wenn ein Gerät nicht antwortet {#away}

| Dort steht | Was du tun kannst |
|---|---|
| **Nicht erreichbar** | Schalte es ein und prüf seine Verbindung. |
| **Braucht ein Passwort** | Das andere Gerät hat ein Passwort, deines nicht. Klick auf der Karte auf **Passwort setzen**. Hat deines schon eins, aktualisier ArrowLoop auf deinem Gerät. |
| **Wartet auf Freigabe** | Klick auf beiden Geräten unter **Einstellungen > Kopplung** auf **Freigeben**. Das ist nur nötig, wenn eines davon eine ältere Version hat. |
| „Auf dieser Instanz läuft ein älteres ArrowLoop“, nachdem du auf **Öffnen** geklickt hast | Freigeben musst du hier nichts. Aktualisier das andere Gerät, siehe [Updates](../installing.md#updates). |
