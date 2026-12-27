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

Der Auftrag nimmt diese drei Ordner mit allem darin und sonst nichts. Sie müssen direkt in dem Ordner liegen, den du für die Seite gewählt hast. Schreib die Namen genau so, wie sie sind, mit denselben Groß- und Kleinbuchstaben.

- Ein Ordner in einem anderen: `/Photos/2026/`
- Eine Art von Datei: `*.jpg` nimmt in jedem Ordner alles, was auf `.jpg` endet. Kameras schreiben oft `.JPG`, dafür brauchst du eine zweite Zeile `*.JPG`.

Was du nicht einschließt, bleibt auf beiden Seiten, wo es ist. Es wird nicht gelöscht, auch wenn es vorher abgeglichen wurde.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"include": ["/Ordner1/", "/Ordner2/"]`

## Dateien auslassen {#exclude}

Schreib unter **Ausschlüsse** ein Muster pro Zeile in **Eigene Ausschlüsse**.

Beispiel: `/Ordner1/` unter **Eigene Einschlüsse** und `/Ordner1/alt/` unter **Eigene Ausschlüsse** nimmt `Ordner1` ohne den Ordner `alt` darin. Ein Ausschluss gewinnt immer.

Wenn du eine Datei ausschließt, wird sie nie gelöscht. Sie bleibt auf beiden Seiten, und ArrowLoop lässt sie in Ruhe.

Ein neuer Auftrag hat schon einige Ausschlüsse, zum Beispiel `Thumbs.db`, `.DS_Store` und die Ordner `node_modules` und `.git`. Entfern eine Zeile, um auch diese abzugleichen. Halb geschriebene Dateien wie `*.part` bleiben immer außen vor, siehe [Sicherheit](../safety.md#default-excludes).

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"exclude": ["*.tmp", "Cache/"]`

## Muster {#patterns}

Ein Muster ist eine Zeile, die für eine Datei, einen Ordner oder viele Dateien auf einmal steht. Du schreibst Muster in Einschlüsse, Ausschlüsse und gemeinsame Listen, und überall funktionieren sie gleich. Die Regeln sind ArrowLoops eigene, und hier stehen sie alle. Wenn du `.gitignore` kennst, schau dir an, [was anders ist](#patterns-gitignore).

| Du schreibst | Du bekommst |
|---|---|
| `/Ordner1/` | Alles im Ordner `Ordner1`. Der `/` vorne heißt: Er liegt direkt in dem Ordner, den du für die Seite gewählt hast. |
| `Ordner1/` | Ohne `/` vorne: alles in jedem Ordner, der `Ordner1` heißt, auch tief in anderen Ordnern |
| `Ordner1` | Ganz ohne `/`: dasselbe, und dazu jede Datei, die `Ordner1` heißt |
| `/Photos/2026/` | Alles im Ordner `2026`, der in `Photos` liegt |
| `cache*/` | Alles in jedem Ordner, dessen Name mit `cache` anfängt |
| `/Ordner1/*` | Die Dateien direkt in `Ordner1`. Ein `*` lässt die Unterordner aus. |
| `/*` | Die Dateien direkt in dem Ordner, den du gewählt hast, ohne Unterordner |
| `/notes.txt` | Nur die `notes.txt`, die direkt in dem Ordner liegt, den du gewählt hast |
| `*.jpg` | Alle Dateien, die auf `.jpg` enden, in allen Ordnern |
| `photo-??.jpg` | Jedes `?` steht für ein Zeichen: `photo-01.jpg` passt, `photo-1.jpg` nicht |
| `/Docs/*.pdf` | Die PDFs direkt in `Docs` |
| `/Docs/**/*.pdf` | Alle PDFs in `Docs`. Zwei `**` nehmen die Unterordner mit. |

### Wo ein Muster sucht {#patterns-place}

Das hängt davon ab, wo du einen `/` setzt:

| Wo der `/` steht | Wo ArrowLoop sucht | Beispiel |
|---|---|---|
| Nirgends | In jedem Ordner | `notes.txt` |
| Nur am Ende | In jedem Ordner, nach Ordnern mit diesem Namen | `Cache/` |
| Am Anfang oder in der Mitte | Ab dem Ordner, den du gewählt hast | `/notes.txt`, `Docs/notes.txt` |

Steht ein `/` in der Mitte, macht der am Anfang keinen Unterschied: `Docs/notes.txt` und `/Docs/notes.txt` sind gleich.

### Was die Zeichen bedeuten {#patterns-characters}

| Zeichen | Steht für |
|---|---|
| `*` | Beliebig viele Zeichen in einem Namen, auch keines. An einem `/` ist Schluss. |
| `?` | Genau ein Zeichen, aber kein `/` |
| `**` | Beliebig viele Zeichen, auch `/` |
| `**/` | Beliebig viele Ordner, auch keiner |

Jedes andere Zeichen steht für sich selbst.

- Groß- und Kleinschreibung zählt: `*.jpg` passt nicht auf `PHOTO.JPG`. Dafür schreibst du eine zweite Zeile.
- Soll ein Muster mit `*` oder `?` Ordner finden, muss am Ende ein `/` stehen. `cache*` findet nur Dateien, `cache*/` findet Ordner.
- Nimm auch unter Windows `/`.
- Leerzeichen in einem Namen bleiben, wie du sie tippst. Leere Zeilen und Leerzeichen am Anfang oder Ende einer Zeile lässt die App weg.
- Die Reihenfolge der Zeilen ist egal. Passt eine Datei auf einen Einschluss und einen Ausschluss, wird sie nicht abgeglichen.

### Anders als bei .gitignore {#patterns-gitignore}

| Du schreibst | `.gitignore` | ArrowLoop |
|---|---|---|
| `!notes.txt` | Nimmt `notes.txt` wieder dazu | Eine Datei namens `!notes.txt`. Keine Zeile hebt eine andere auf. |
| `# photos` | Ein Kommentar | Eine Datei oder ein Ordner namens `# photos` |
| `[ab].txt` | `a.txt` und `b.txt` | Eine Datei namens `[ab].txt` |
| `\` | Nimmt dem nächsten Zeichen seine Bedeutung | Ein Backslash |
| `/Ordner1/*` | Alles in `Ordner1`, auch Unterordner | Nur die Dateien direkt in `Ordner1` |
| `*.tmp` | Dateien und Ordner | Nur Dateien |

## Eine Liste in mehreren Aufträgen nutzen {#shared-lists}

1. Öffne **Einstellungen > Synchronisation** und klick unter **Gemeinsame Listen** auf **Neue Liste**.
2. Gib einen Namen wie `photos` und die Muster ein und klick dann auf **Diese Liste hinzufügen**.
3. Wähl sie im Auftrag unter **Einschlüsse** oder **Ausschlüsse** aus.

![Die gemeinsamen Listen in den Einstellungen, jede mit ihrem Namen, ihren Mustern und Löschen.](../assets/screenshots/shared-lists.webp)

Beispiel: Ein Auftrag schließt `photos` ein, ein anderer schließt es aus. Der erste nimmt die Fotos und der zweite alles andere.

Eine Änderung an der Liste gilt für jeden Auftrag, der sie nutzt. Löschst du eine Liste, behalten ihre Aufträge die Muster als eigene.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"includeSets": ["photos"]`, `"excludeSets": ["junk"]`

??? note "Listen aus Dateien"
    Jede `.txt`-Datei im Ordner `lists` neben `arrowloop.json` ist ebenfalls eine gemeinsame Liste. Im Container ist das `/config/lists`. Aus `lists/junk.txt` wird die Liste `junk`.

    ArrowLoop liest diese Dateien so, wie rsync eine Ausschlussdatei liest, du kannst deine also unverändert nehmen. Zeilen mit `#` oder `;` am Anfang sind Kommentare. Zeilen mit `+`, `!`, `[ ]` oder einem Backslash werden mit ihrer Zeilennummer abgelehnt.

    Der nächste Lauf nutzt eine geänderte Datei. Die Sicherung der Einstellungen enthält diese Dateien nicht, kopier den Ordner bei einem Umzug also selbst.

## Leere Ordner {#empty-folders}

ArrowLoop legt Ordner an, wenn Dateien sie brauchen. Um auch Ordner ohne Dateien abzugleichen, schalte unten im Reiter **Welche Dateien** den Schalter **Leere Ordner mitnehmen** ein.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"emptyDirs": true`

## Symbolische Links {#links}

Ein symbolischer Link ist ein Verweis auf eine Datei oder einen Ordner an einer anderen Stelle. Was mit ihm passiert, legt der Schalter **Symbolische Links behalten** unten im Reiter **Welche Dateien** fest.

| **Symbolische Links behalten** | Ein Link in einem lokalen Ordner | Ein Link auf einem SFTP-Server |
|---|---|---|
| Aus | Wird ausgelassen und im Lauf aufgeführt | Kommt als Kopie der Datei an, auf die er zeigt |
| An | Kommt als Link an | Kommt als Link an |

Der Pfad im Link bleibt genau so, wie er ist. Ein Link, der aus dem Ordner hinaus zeigt, zeigt auch auf der anderen Seite dorthin. Clouds und andere Ziele speichern ihn als kleine `.rclonelink`-Datei.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"links": true`

## Rechte und Eigentümer {#permissions}

Sie legen fest, wem eine Datei gehört und wer sie lesen oder ändern darf. **Rechte und Eigentümer mitnehmen**, ebenfalls unten im Reiter **Welche Dateien**, überträgt sie, wo beide Seiten sie speichern können, meist zwischen Linux-Servern oder NAS-Geräten.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"metadata": true`

## Dateien, die ArrowLoop nicht lesen darf {#no-access}

ArrowLoop lässt so eine Datei für später liegen. Kann auch der nächste Lauf sie nicht lesen, gilt er als fehlgeschlagen. Du kannst:

- ArrowLoop Zugriff auf die Datei geben,
- sie ausschließen oder
- im Reiter **Übertragung** die Option **Dateien ohne Zugriffsrecht übergehen** einschalten. Der Lauf führt die Datei dann weiterhin auf, schlägt ihretwegen aber nicht fehl.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"ignoreDenied": true`
