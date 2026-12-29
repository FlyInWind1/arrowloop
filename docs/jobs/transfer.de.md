# Übertragung

Im Reiter **Übertragung** des Auftragsfensters legst du fest, wie ein Auftrag Dateien vergleicht und kopiert. Die voreingestellten Werte passen für die meisten Aufträge.

![Der Reiter Übertragung: Dateien gleichzeitig, Dateien vergleichen, Nach einem Abbruch warten und darunter die Schalter.](../assets/screenshots/tab-transfer.webp)

## Verhindern, dass jedes Mal dieselben Dateien kopiert werden {#compare}

Mancher Speicher meldet für seine Dateien eine falsche Zeit, sodass bei jedem Lauf jede Datei geändert aussieht. Wähl dann unter **Dateien vergleichen** einen anderen Weg:

| Dateien vergleichen | Eine Datei gilt als geändert, wenn | Gut zu wissen |
|---|---|---|
| **Automatisch** | ihre Prüfsumme abweicht, ein Fingerabdruck des Inhalts. Kennt eine Seite keine Prüfsummen, zählen Größe und Zeit. | Richtig für die meisten Aufträge |
| **Nur Größe** | ihre Größe abweicht. | Übersieht eine Bearbeitung, bei der die Größe gleich bleibt |
| **Nur Inhalt** | ihr Inhalt abweicht. | Liest ganze Dateien, wo eine Seite keine Prüfsummen hat, und dauert deshalb am längsten |
| **Nur Name** | sie auf einer Seite fehlt. | Bearbeitungen werden nie kopiert |

Beispiel: Ein WebDAV-Server gibt jeder Datei die Zeit, zu der die Liste abgerufen wurde. Mit **Nur Größe** kopiert ein Lauf nur, was neu ist oder eine andere Größe hat.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"compareBy": "size"`

## Mehr Dateien auf einmal kopieren {#at-once}

**Dateien gleichzeitig** steht anfangs auf 4. Mehr hilft bei vielen kleinen Dateien und einer schnellen Verbindung. Weniger hilft bei einer langsamen Festplatte oder einem Server, der nur wenige Verbindungen gleichzeitig zulässt.

Soll ArrowLoop nicht deine ganze Leitung belegen, begrenz das Tempo unter **Einstellungen > Allgemein > Bandbreitenlimit**. Das Limit gilt für alle Aufträge zusammen.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"transfers": 8`

## Warten, bis eine Datei fertig ist {#quiet}

ArrowLoop kopiert eine Datei erst, wenn sie sich eine Weile nicht geändert hat. So nimmt es keine halb gespeicherte mit. Das ist die **Wartezeit je Datei** im Reiter **Wann**, anfangs 5 Sekunden. Sie gilt für jede Datei einzeln. Die [**Wartezeit vor dem Start**](schedule.md#watch) bei **Echtzeit** wartet dagegen, bis im ganzen Ordner Ruhe ist.

Beispiel: Eine Kamera schreibt lange Videos in den Ordner. Stell die Wartezeit auf 2 Minuten.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"quietPeriod": "2m"`

## Wenn die Verbindung abbricht {#connection}

Ein Lauf wartet, versucht es wieder und macht dort weiter, wo er aufgehört hat. Wie lange, legt **Nach einem Abbruch warten** fest, anfangs 3 Minuten und höchstens 100 Stunden. Danach endet der Lauf.

Beispiel: Deine Leitung fällt nachts stundenlang aus. Stell den Wert auf 10 Stunden.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"reconnectFor": "10h"`

## Nach einem Lauf beide Seiten prüfen {#check}

Eine Datei, die du während eines Laufs speicherst, kann in diesem Lauf fehlen. Der nächste nimmt sie mit. Soll das sofort passieren, schalte **Nach jedem Lauf beide Seiten prüfen** ein.

ArrowLoop vergleicht dann nach dem Lauf beide Seiten noch einmal und überträgt ein einziges Mal, was übrig ist. Weicht danach immer noch etwas ab, zeigt der Auftrag **Bitte ansehen**, und der Lauf führt die Dateien auf.

Das dauert ungefähr noch einmal so lange wie der Vergleich zu Beginn eines Laufs.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"checkAfterRun": true`
