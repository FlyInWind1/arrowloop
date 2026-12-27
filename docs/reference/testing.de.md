# Wie getestet wird

Jede Änderung an ArrowLoop durchläuft automatische Tests unter Linux, Windows und macOS.

| Was getestet wird | Wie |
|---|---|
| Beide Seiten sind am Ende gleich | Acht Runden lang werden auf zwei Seiten zufällig Dateien angelegt, bearbeitet, umbenannt und gelöscht. Nach jedem Abgleich müssen beide Seiten dieselben Dateien mit demselben Inhalt haben. |
| Nichts verschwindet stillschweigend | Ein neues Ausschlussmuster darf nichts löschen, eine zurückgestellte Datei muss ihren Eintrag behalten, und zwei Namen, die sich nur in der Groß- und Kleinschreibung unterscheiden, müssen abgelehnt werden. |
| Eine Unterbrechung verliert nichts | Ein Lauf wird nach jedem Schritt beim Lösen eines Konflikts abgebrochen. Ein weiterer Lauf muss alles in Ordnung bringen und beide Fassungen behalten. |
| Server und Clouds | Ein Auftrag kopiert, bearbeitet, benennt um und löscht auf einem S3-Server und einem SFTP-Server, die die Tests selbst starten. |
| Die Sicherheitsbremsen | Ein Test schlägt fehl, sobald ein Schutz entfernt wird, etwa der gegen eine leere Seite. |

Die S3- und SFTP-Server stehen stellvertretend für echte, ein Anbieter kann sich also trotzdem anders verhalten. Sieh dir vor dem ersten Lauf mit einem neuen Ziel die [Vorschau](../jobs/preview.md) an.

Um die Tests selbst auszuführen, hol dir den [Quellcode](https://github.com/junkerderprovinz/arrowloop) und starte:

```bash
go test ./...
```
