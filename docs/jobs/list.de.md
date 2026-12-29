# Die Auftragsliste

Die Seite **Aufträge** zeigt jeden Auftrag, wie sein letzter Lauf ausging und wann er wieder läuft.

![Die Seite Aufträge: fünf Aufträge als Karten, jede mit ihren beiden Seiten, dem Zeitplan, dem Status, Balken für die letzten zehn Läufe und Jetzt ausführen.](../assets/screenshots/jobs.webp)

## Sehen, wie es einem Auftrag geht {#status}

Jede Karte zeigt einen Status. Klick auf **Angehalten**, **Konflikt wartet** oder **Bitte ansehen**, um zu dem zu kommen, was auf dich wartet.

| Status | Was er bedeutet |
|---|---|
| Grüner Punkt und eine Uhrzeit | Der letzte Lauf hat geklappt. |
| **Läuft** | Ein Lauf ist unterwegs. **Wartet, bis er dran ist** heißt, dass zuerst ein anderer Auftrag fertig werden muss. |
| **Angehalten** | ArrowLoop hat vorsichtshalber gestoppt, zum Beispiel weil der Lauf sehr viele Dateien gelöscht hätte. Klick darauf und [entscheide](../safety.md#held), ob er trotzdem laufen soll. |
| **Fehlgeschlagen** | Der letzte Lauf ist fehlgeschlagen. Der Grund steht auf der Karte. |
| **Konflikt wartet** | Eine Datei hat sich auf beiden Seiten geändert, siehe [Konflikte](conflicts.md). |
| **Bitte ansehen** | Es gibt einen Hinweis zum Auftrag. |
| **Wartet auf Laufwerk** | Ein Laufwerk oder Ordner ist nicht da. Sobald es zurück ist, macht der Auftrag weiter. |
| **Nimmt keine Dateien** | Die [gemeinsamen Listen](files.md#shared-lists), die er einschließt, sind leer. |

## Aufträge starten {#run}

- **Jetzt ausführen** startet einen Auftrag. Solange er läuft, heißt derselbe Knopf **Lauf abbrechen**.
- **Mehr > Alle ausführen** unten rechts startet jeden Auftrag, der nicht pausiert ist.
- **Mehr > Alle Läufe abbrechen** beendet jeden Lauf.

## Einen Auftrag bearbeiten, kopieren oder löschen {#menu}

Alles Weitere steckt hinter **Mehr**, dem Knopf mit den drei Punkten auf der Karte, zum Beispiel **Bearbeiten**, **Vorschau**, **Auftrag prüfen** und **Duplikate suchen**.

![Das Menü Mehr eines Auftrags mit Pausieren, Bearbeiten, Duplizieren, Laufprotokoll, Vorschau und den übrigen Einträgen.](../assets/screenshots/job-menu.webp)

- **Duplizieren** öffnet eine Kopie mit denselben beiden Ordnern. Sie ist zuerst pausiert, damit nicht zwei Aufträge dasselbe tun. Wähl darin für eine der Seiten einen anderen Ordner und klick dann auf **Mehr > Fortsetzen**.
- **Neu anfangen** sorgt dafür, dass der nächste Lauf beide Seiten vergleicht, als wäre er der erste. Hier steht, [wann das hilft](../troubleshooting.md#start-over).
- **Löschen** nimmt den Auftrag aus ArrowLoop heraus. Deine Dateien bleiben auf beiden Seiten.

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

Der Knopf **Gruppe starten** oben rechts auf der Karte der Gruppe führt ihre Aufträge nacheinander aus. Schlägt einer fehl, starten die übrigen nicht mehr. Pausierte Aufträge bleiben außen vor. Bei **Gruppe löschen** bleiben die Aufträge erhalten.

Ein Auftrag bekommt die Farbe seiner Gruppe, außer du gibst ihm im Auftragsfenster neben seinem Namen eine eigene.

## Die Seite eines Auftrags öffnen {#page}

Klick auf eine Karte. Die Seite zeigt die **Läufe** des Auftrags, seine **Dateien**, die [**Vorschau**](preview.md), **Prüfung** und **Duplikate**. Nach zehn guten Läufen kommt **Üblicher Lauf** dazu: wie viele Dateien ein Lauf dieses Auftrags sonst kopiert und löscht und wie lange er dauert.

![Die Seite eines Auftrags: oben sein Name und seine Seiten, darunter die Liste seiner Läufe.](../assets/screenshots/job-page.webp)

**Auftrag prüfen** vergleicht beide Seiten mit dem, was ArrowLoop sich gemerkt hat, und meldet, was nicht zusammenpasst. Geändert wird dabei nichts. Einmal im Monat [prüft ArrowLoop von selbst den Inhalt aller Dateien](../safety.md#monthly-check), und das Ergebnis steht ebenfalls hier.

## Alles auf einen Blick sehen {#overview}

Die **Übersicht** sagt in einer Zeile, ob alles in Ordnung ist oder etwas auf dich wartet. Darunter stehen alle Aufträge und die fünf neuesten Läufe.

![Die Übersicht: Ein Konflikt wartet, darunter die Aufträge und die letzten Läufe.](../assets/screenshots/overview.webp)
