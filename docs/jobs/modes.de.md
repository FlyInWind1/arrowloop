# Richtung und Modus

Die Richtung sagt, welche Seite ArrowLoop ändern darf. Der Modus sagt, was mit Dateien passiert, die gelöscht oder schon kopiert wurden.

## Festlegen, was ein Auftrag tut {#choose}

1. Klick auf der Seite **Aufträge** beim Auftrag auf **Mehr > Bearbeiten**.
2. Klick auf den Pfeil zwischen den beiden Seiten, bis dort **Beide Wege**, **Nur nach rechts** oder **Nur nach links** steht.
3. Wähl im Reiter **Was passiert** ein Bild.
4. Klick auf **Speichern**.

![Der Reiter Was passiert: je ein Bild für Beide Wege, Spiegeln, Verschieben, Nur kopieren und Einmal kopieren.](../assets/screenshots/tab-what.webp)

Der Pfeil beginnt an der Quelle und zeigt auf den Zielort. Ein einseitiger Auftrag legt an der Quelle nie eine Datei an und ändert dort keine. Nur **Verschieben** entfernt dort Dateien.

| Modus | Du löschst eine Datei an der Quelle | Du änderst oder löschst eine Datei am Zielort | Gut für |
|---|---|---|---|
| **Beide Wege** | Wird auch auf der anderen Seite gelöscht. | Wird auf die andere Seite übernommen. | Dokumente auf zwei Computern |
| **Nur kopieren** | Die Kopie bleibt. | Die Fassung der Quelle kommt zurück. | Eine Sicherung, die nie schrumpft |
| **Einmal kopieren** | Die Kopie bleibt. | Es bleibt so, wie du es hinterlassen hast. | Fotos, die du am Zielort sortierst |
| **Spiegeln** | Wird am Zielort gelöscht. | Die Fassung der Quelle kommt zurück. | Eine genaue Kopie |
| **Verschieben** | Die Kopie bleibt. | Es bleibt so, wie du es hinterlassen hast. | Platz auf dem Handy schaffen |

Beim ersten Lauf eines Auftrags mit **Beide Wege** wird alles, was auf einer der beiden Seiten liegt, auf die andere kopiert. Gelöscht wird nichts.

!!! warning
    Bei **Nur kopieren** und **Spiegeln** wird eine Bearbeitung am Zielort überschrieben. Sie ist weg, außer der Auftrag [behält alte Fassungen](trash.md#versions).

In der Auftragsdatei: `"direction": "leftToRight"`. Siehe [Auftragsdatei](../reference/job-file.md#fields).

## Nur kopieren {#copy-only}

Neue und geänderte Dateien gehen an den Zielort, und dort wird nichts gelöscht.

Beispiel: `Documents` geht jede Nacht auf das NAS. Du löschst einen alten Brief auf dem Computer, und das NAS behält ihn.

In der Auftragsdatei: `"mode": "sync"`

## Einmal kopieren {#once}

Jede Datei wird ein einziges Mal geschickt. Noch einmal geht sie erst auf den Weg, wenn sie sich an der Quelle ändert.

Beispiel: `Kamera` geht nach `Sortieren` auf dem NAS. Du verschiebst die guten Fotos in Alben und löschst den Rest, und der nächste Lauf bringt sie nicht zurück.

Hat sich eine Datei auf beiden Seiten geändert, bekommt die neue Fassung den Namen, und deine bleibt unter einem Konfliktnamen daneben liegen.

In der Auftragsdatei: `"mode": "once"`

## Spiegeln {#mirror}

Der Zielort wird eine genaue Kopie der Quelle.

Beispiel: `Music` wird auf ein USB-Laufwerk gespiegelt. Du löschst ein Album auf dem Computer, und der nächste Lauf entfernt es vom Laufwerk.

!!! warning
    Dateien, die es nur am Zielort gibt, werden dort gelöscht, auch schon beim ersten Lauf. Sieh dir zuerst die [Vorschau](preview.md) an und prüf, ob der Pfeil in die richtige Richtung zeigt.

Gelöschte Dateien kommen in den [Papierkorb](trash.md), außer du hast ihn ausgeschaltet. Ein neuer Auftrag hält nicht an, wenn seine Quelle plötzlich leer ist. Schalte deshalb **Schutz der leeren Seite** ein, siehe [Sicherheit](../safety.md#brakes).

In der Auftragsdatei: `"mode": "mirror"`

## Verschieben {#move}

Eine Datei wird kopiert und an der Quelle entfernt, sobald die Kopie angekommen ist. Das Original kommt in den Papierkorb der Quelle.

Beispiel: Fotos wandern vom Handy auf das NAS und füllen das Handy nicht weiter. Leere den Papierkorb auf dem Handy, damit der Platz wieder frei wird.

Eine Datei, die schon auf beiden Seiten liegt, verlässt die Quelle nur, wenn beide Kopien gleich sind.

In der Auftragsdatei: `"mode": "move"`

## Neue Dateien zurückhalten {#hold-back}

Ein einseitiger Auftrag kann Dateien an der Quelle lassen, bis sie alt genug sind.

1. Öffne im Auftragsfenster **Gelöschtes**.
2. Wähl unter **Neue Dateien zurückhalten** 7, 30, 60 oder 120 Tage oder **Eigener Wert**.

Beispiel: Mit **Verschieben** und 30 Tagen bleiben die Fotos der letzten Woche auf dem Handy, und ältere gehen auf das NAS.

Das Alter zählt ab der letzten Änderung der Datei. Die Vorschau zählt wartende Dateien als **Noch nicht alt genug**.

In der Auftragsdatei: `"minAgeDays": 30`
