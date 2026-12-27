# Die Auftragsliste

Die Seite **Aufträge** zeigt jeden Auftrag, wie sein letzter Lauf ausging und wann er wieder läuft.

![Die Seite Aufträge: fünf Aufträge als Karten, jede mit ihren beiden Seiten, dem Zeitplan, dem Status, Balken für die letzten zehn Läufe und Jetzt ausführen.](../assets/screenshots/jobs.webp)

## Sehen, wie es einem Auftrag geht {#status}

Jede Karte zeigt einen Status. Klick auf **Angehalten**, **Konflikt wartet** oder **Bitte ansehen**, um zu dem zu kommen, was auf dich wartet.

| Status | Was er bedeutet |
|---|---|
| Grüner Punkt und eine Uhrzeit | Der letzte Lauf hat geklappt. |
| **Läuft** | Ein Lauf ist unterwegs. **Wartet, bis er dran ist** heißt, dass ein anderer Auftrag vorgeht. |
| **Angehalten** | Eine Sicherheitsbremse hat den Auftrag gestoppt, bis du [entscheidest](../safety.md#findings). |
| **Fehlgeschlagen** | Der letzte Lauf ist fehlgeschlagen. Der Grund steht auf der Karte. |
| **Konflikt wartet** | Eine Datei hat sich auf beiden Seiten geändert, siehe [Konflikte](conflicts.md). |
| **Bitte ansehen** | Es gibt einen Hinweis zum Auftrag. |
| **Wartet auf Laufwerk** | Ein Laufwerk oder Ordner ist nicht da. Sobald es zurück ist, macht der Auftrag weiter. |
| **Nimmt keine Dateien** | Die [gemeinsamen Listen](files.md#shared-lists), die er einschließt, sind leer. |

## Aufträge starten {#run}

- **Jetzt ausführen** startet einen Auftrag. Solange er läuft, heißt derselbe Knopf **Lauf abbrechen**.
- **Mehr > Alle ausführen** unten rechts startet jeden Auftrag, der nicht pausiert ist.
- **Mehr > Alle Läufe abbrechen** beendet jeden Lauf.

## Einen Auftrag bearbeiten, kopieren oder entfernen {#menu}

Alles Weitere steckt hinter **Mehr**, dem Knopf mit den drei Punkten auf der Karte, zum Beispiel **Bearbeiten**, **Vorschau**, **Auftrag prüfen** und **Duplikate suchen**.

![Das Menü Mehr eines Auftrags mit Pausieren, Bearbeiten, Duplizieren, Laufprotokoll, Vorschau und den übrigen Einträgen.](../assets/screenshots/job-menu.webp)

- **Duplizieren** öffnet eine Kopie mit denselben beiden Ordnern. Sie ist zuerst pausiert, also ändere eine Seite, bevor du sie fortsetzt.
- **Entfernen** nimmt den Auftrag aus ArrowLoop heraus. Deine Dateien bleiben auf beiden Seiten.

## Pausieren {#pause}

- Ein Auftrag: **Mehr > Pausieren** auf seiner Karte. Das stoppt auch einen Lauf, der gerade unterwegs ist.
- Alle Aufträge: **Mehr > Automatische Läufe pausieren** unten rechts. Läufe, die schon begonnen haben, werden fertig.

Von Hand kannst du einen pausierten Auftrag weiterhin starten.

## Die Reihenfolge ändern {#order}

Halt einen Auftrag gedrückt, bis er sich abhebt, und zieh ihn an seinen Platz, oder drück Alt und eine Pfeiltaste. Mit **Filter** und **Sortieren** unten rechts grenzt du die Liste ein oder ordnest sie. Solange eines davon aktiv ist, lassen sich Aufträge nicht ziehen.

Unter **Einstellungen > Aussehen > Auftragsliste** wechselst du zwischen **Ausführlich** und **Kompakt**.

## Aufträge gruppieren {#groups}

1. Klick unten rechts auf **Mehr > Neue Gruppe**.
2. Gib einen Namen wie `Sicherung` ein, wähl eine **Farbe** und klick auf **Speichern**.
3. Zieh Aufträge in die Karte der Gruppe.

![Die Karte einer Gruppe mit ihren Aufträgen und dem offenen Menü: Gruppe bearbeiten, Gruppe löschen, Nach oben, Nach unten.](../assets/screenshots/group-menu.webp)

**Gruppe starten** führt die Aufträge nacheinander aus und hält beim ersten an, der fehlschlägt. Pausierte Aufträge bleiben außen vor. Bei **Gruppe löschen** bleiben die Aufträge erhalten.

Ein Auftrag bekommt die Farbe seiner Gruppe, außer du gibst ihm im Auftragsfenster neben seinem Namen eine eigene.

## Die Seite eines Auftrags öffnen {#page}

Klick auf eine Karte. Die Seite zeigt die **Läufe** des Auftrags, seine **Dateien**, die [**Vorschau**](preview.md), **Prüfung**, **Duplikate** und nach zehn guten Läufen **Üblicher Lauf**.

![Die Seite eines Auftrags: oben sein Name und seine Seiten, darunter die Liste seiner Läufe.](../assets/screenshots/job-page.webp)

**Auftrag prüfen** vergleicht beide Seiten mit dem, was ArrowLoop sich gemerkt hat, und meldet, was nicht zusammenpasst. Geändert wird dabei nichts.

## Alles auf einen Blick sehen {#overview}

Die **Übersicht** sagt in einer Zeile, ob alles in Ordnung ist oder etwas auf dich wartet. Darunter stehen alle Aufträge und die fünf neuesten Läufe.

![Die Übersicht: Ein Konflikt wartet, darunter die Aufträge und die letzten Läufe.](../assets/screenshots/overview.webp)
