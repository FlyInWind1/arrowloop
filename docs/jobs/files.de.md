# Welche Dateien

Ein Auftrag nimmt jede Datei in seinem Ordner, außer du sagst ihm etwas anderes. Das machst du im Auftragsfenster im Reiter **Welche Dateien**.

![Der Reiter Welche Dateien: unter Einschlüsse eine Auswahl für gemeinsame Listen und das Feld Eigene Einschlüsse, darunter die Ausschlüsse.](../assets/screenshots/tab-files.webp)

## Nur bestimmte Ordner nehmen {#include}

1. Klick auf der Seite **Aufträge** beim Auftrag auf **Mehr > Bearbeiten** und öffne **Welche Dateien**.
2. Geh unter **Einschlüsse** zu **Eigene Einschlüsse** und schreib einen Ordner pro Zeile, mit einem Schrägstrich vor und nach dem Namen:

    ```text
    /Ordner1/
    /Ordner2/
    /.ordner3/
    ```

3. Klick auf **Speichern**.
4. Öffne die [Vorschau](preview.md) und prüf, ob nur diese Ordner auftauchen.

Der Auftrag nimmt die drei Ordner, die auf der Seite ganz oben liegen, mit allem darin und sonst nichts. Schreib die Namen genau so, wie sie sind, mit denselben Groß- und Kleinbuchstaben.

- Ein Ordner weiter unten: `/Photos/2026/`
- Eine Art von Datei: `*.jpg` nimmt jedes JPG in jedem Ordner.

Was du nicht einschließt, bleibt auf beiden Seiten, wo es ist. Es wird nicht gelöscht, auch wenn es vorher abgeglichen wurde.

In der Auftragsdatei: `"include": ["/Ordner1/", "/Ordner2/"]`. Siehe [Auftragsdatei](../reference/job-file.md#fields).

## Dateien auslassen {#exclude}

Schreib unter **Ausschlüsse** ein Muster pro Zeile in **Eigene Ausschlüsse**.

Beispiel: `/Ordner1/` unter **Eigene Einschlüsse** und `/Ordner1/alt/` unter **Eigene Ausschlüsse** nimmt `Ordner1` ohne den Ordner `alt` darin. Ein Ausschluss gewinnt immer.

Wenn du eine Datei ausschließt, wird sie nie gelöscht. Sie bleibt auf beiden Seiten, und ArrowLoop lässt sie in Ruhe.

Ein neuer Auftrag hat schon einige Ausschlüsse, zum Beispiel `Thumbs.db`, `.DS_Store` und die Ordner `node_modules` und `.git`. Entfern eine Zeile, um auch diese abzugleichen. Halb geschriebene Dateien wie `*.part` bleiben immer außen vor, siehe [Sicherheit](../safety.md#default-excludes).

In der Auftragsdatei: `"exclude": ["*.tmp", "Cache/"]`

## Muster {#patterns}

Für Einschlüsse und Ausschlüsse gelten dieselben Muster.

| Muster | Passt auf |
|---|---|
| `/Ordner1/` | Den Ordner `Ordner1` ganz oben, mit allem darin |
| `Ordner1/` | Jeden Ordner namens `Ordner1`, egal wie tief |
| `/Ordner1/*` | Nur die Dateien direkt in `Ordner1`, nicht seine Unterordner |
| `/*` | Nur die Dateien ganz oben, keine Ordner |
| `/notes.txt` | Die Datei `notes.txt` ganz oben |
| `*.jpg` | Jede Datei mit der Endung `.jpg`, egal wie tief |
| `photo-??.jpg` | `photo-01.jpg`, aber nicht `photo-1.jpg` |
| `/Docs/**/draft.txt` | Jede `draft.txt` irgendwo in `Docs` |

- `*` steht für beliebige Zeichen in einem Namen, `?` für eines, `**` für beliebige Ordner dazwischen.
- Nimm auch unter Windows `/`. Leerzeichen tippst du so, wie sie sind.
- Kommentare gibt es nicht. Eine Zeile mit `#` am Anfang ist ein Muster.

## Eine Liste in mehreren Aufträgen nutzen {#shared-lists}

1. Öffne **Einstellungen > Synchronisation** und klick unter **Gemeinsame Listen** auf **Neue Liste**.
2. Gib einen Namen wie `photos` und die Muster ein und klick dann auf **Diese Liste hinzufügen**.
3. Wähl sie im Auftrag unter **Einschlüsse** oder **Ausschlüsse** aus.

![Die gemeinsamen Listen in den Einstellungen, jede mit ihrem Namen, ihren Mustern und Löschen.](../assets/screenshots/shared-lists.webp)

Beispiel: Ein Auftrag schließt `photos` ein, ein anderer schließt es aus. Der erste nimmt die Fotos und der zweite alles andere.

Eine Änderung an der Liste gilt für jeden Auftrag, der sie nutzt. Löschst du eine Liste, behalten ihre Aufträge die Muster als eigene.

In der Auftragsdatei: `"includeSets": ["photos"]`, `"excludeSets": ["junk"]`

??? note "Listen aus Dateien"
    Jede `.txt`-Datei im Ordner `lists` neben `arrowloop.json` ist ebenfalls eine gemeinsame Liste. Im Container ist das `/config/lists`. Aus `lists/junk.txt` wird die Liste `junk`.

    ArrowLoop liest diese Dateien so, wie rsync eine Ausschlussdatei liest, du kannst deine also unverändert nehmen. Zeilen mit `#` oder `;` am Anfang sind Kommentare. Zeilen mit `+`, `!`, `[ ]` oder einem Backslash werden mit ihrer Zeilennummer abgelehnt.

    Der nächste Lauf nutzt eine geänderte Datei. Die Sicherung der Einstellungen enthält diese Dateien nicht, kopier den Ordner bei einem Umzug also selbst.

## Leere Ordner {#empty-folders}

ArrowLoop legt Ordner an, wenn Dateien sie brauchen. Schalte **Leere Ordner mitnehmen** ein, um auch Ordner ohne Dateien abzugleichen.

In der Auftragsdatei: `"emptyDirs": true`

## Symbolische Links {#links}

| **Symbolische Links behalten** | Ein Link in einem lokalen Ordner | Ein Link auf einem SFTP-Server |
|---|---|---|
| Aus | Wird ausgelassen und im Lauf aufgeführt | Kommt als Kopie der Datei an, auf die er zeigt |
| An | Kommt als Link an | Kommt als Link an |

Der Pfad im Link bleibt genau so, wie er ist. Ein Link, der aus dem Ordner hinaus zeigt, zeigt auch auf der anderen Seite dorthin. Clouds und andere Ziele speichern ihn als kleine `.rclonelink`-Datei.

In der Auftragsdatei: `"links": true`

## Rechte und Eigentümer {#permissions}

**Rechte und Eigentümer mitnehmen** überträgt sie, wo beide Seiten sie speichern können, meist zwischen Linux-Servern oder NAS-Geräten.

In der Auftragsdatei: `"metadata": true`

## Dateien, die ArrowLoop nicht lesen darf {#no-access}

ArrowLoop lässt so eine Datei für später liegen. Passiert das zweimal hintereinander, gilt der Lauf als fehlgeschlagen. Du kannst:

- ArrowLoop Zugriff auf die Datei geben,
- sie ausschließen oder
- im Reiter **Übertragung** die Option **Dateien ohne Zugriffsrecht übergehen** einschalten. Der Lauf führt die Datei dann weiterhin auf, schlägt ihretwegen aber nicht fehl.

In der Auftragsdatei: `"ignoreDenied": true`
