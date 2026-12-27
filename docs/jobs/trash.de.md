# Papierkorb und alte Fassungen

Was ein Auftrag löscht, kommt zuerst in einen Papierkorb, auf jeder Seite einen. Mit einem Klick holst du es zurück.

## Eine Datei zurückholen {#restore}

1. Öffne **Papierkorb**.
2. Such die Datei. Tipp los, um zu suchen, oder klick auf eine Kachel, um nur eine Seite zu sehen.
3. Klick auf **Diese Datei zurücklegen**.

![Der Papierkorb: eine Karte je Auftrag mit den Dateien beider Seiten, ihrer Größe und ihrem Alter und den Knöpfen zum Zurücklegen oder Löschen.](../assets/screenshots/trash.webp)

Die Datei kommt an ihren alten Platz zurück. Gibt es dort wieder eine Datei mit diesem Namen, lehnt ArrowLoop ab und ändert nichts.

Bei einem Auftrag mit **Spiegeln** kopier eine Datei, die du am Zielort zurückgelegt hast, vor dem nächsten Lauf auch in die Quelle. Sonst löscht der Lauf sie am Zielort wieder.

## Platz schaffen {#empty}

Der Papierkorb leert sich nicht von selbst.

| Knopf | Was er endgültig löscht |
|---|---|
| **Endgültig löschen** | Eine Datei |
| **Diese Seite leeren** | Eine Seite eines Auftrags |
| **Alte Einträge löschen** | Alles, was älter ist als die Zahl an Tagen, die du eingibst |
| **Papierkorb leeren** | Alles, was angezeigt wird |

!!! warning
    Im Papierkorb liegt die letzte Kopie. Was du hier löschst, lässt sich nicht zurückholen.

## Wo die Dateien liegen {#where}

Jede Seite hat ihren eigenen Papierkorb, den Ordner `.arrowloop/trash`. ArrowLoop gleicht ihn nie ab. Auf einem Computer ist er versteckt, in einer Cloud kannst du ihn sehen.

## Ohne Papierkorb löschen {#off}

Klick unter **Aufträge** beim Auftrag auf **Mehr > Bearbeiten** und schalte im Reiter **Gelöschtes** den Schalter **Auf jeder Seite einen Papierkorb führen** aus.

![Der Reiter Gelöschtes mit Auf jeder Seite einen Papierkorb führen, Neue Dateien zurückhalten und den Sicherheitsbremsen.](../assets/screenshots/tab-deleted.webp)

!!! warning
    Löschungen sind dann endgültig. Das gilt auch für die Fassung, die einen Konflikt verliert.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"noTrash": true`

## Alte Fassungen behalten {#versions}

Im Papierkorb liegen gelöschte Dateien. Den alten Inhalt einer Datei, die ein Lauf überschreibt, enthält er nicht. Um auch den zu behalten, trägst du eine Zeile in die Datei `arrowloop.json` ein. Im Auftragsfenster gibt es dafür keine Einstellung.

1. [Öffne die Auftragsdatei](../reference/job-file.md#edit). Dort steht auch, was du tust, wenn sie mit deinem Passwort verschlüsselt ist.
2. Setz die Zeile mit `keepVersions` direkt unter den Namen deines Auftrags, mit dem Komma am Ende:

    ```json
    "name": "Photos to NAS",
    "keepVersions": 5,
    ```

3. Speichere die Datei und starte ArrowLoop.

ArrowLoop behält dann die letzten fünf Fassungen jeder Datei, und zwar auf der Seite, auf der sie überschrieben wurde.

Um eine zurückzuholen, blende im Dateimanager die versteckten Dateien ein und öffne auf dieser Seite den Ordner `.arrowloop/versions`. Die Fassungen von `Letters/offer.docx` liegen in `.arrowloop/versions/Letters/offer.docx/`, jede benannt nach der Zeit des Laufs. Kopier die gewünschte zurück an ihren Platz.
