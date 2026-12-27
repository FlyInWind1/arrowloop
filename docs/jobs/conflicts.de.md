# Konflikte

Ein Konflikt ist eine Datei, die sich auf beiden Seiten geändert hat, bevor ein Lauf eine der Änderungen übertragen konnte. Das gibt es nur bei Aufträgen mit **Beide Wege**, und keine Fassung geht verloren.

Ein Lauf behält beide Fassungen auf beiden Seiten. Die neuere behält ihren Namen, die ältere liegt daneben und heißt dann zum Beispiel `Budget.conflict-right-20261012-223200.xlsx`. `right` heißt, dass sie von der rechten Seite stammt. Dahinter stehen Datum und Uhrzeit des Laufs (UTC).

## Einen Konflikt klären {#settle}

1. Öffne **Konflikte**. Die Zahl daneben sagt, wie viele warten.
2. Vergleich Größe und Datum der beiden Fassungen. **Vergleichen** öffnet beide nebeneinander.
3. Klick unter der Fassung, die du willst, auf **Diese behalten**, oder auf **Beide Dateien behalten**.

![Ein Konflikt bei Budget 2026.xlsx: Die linke Fassung ist neuer, unter jeder Seite steht Diese behalten, dazu Beide Dateien behalten.](../assets/screenshots/conflicts.webp)

Die Fassung, die du behältst, bekommt auf beiden Seiten den schlichten Namen. Die andere kommt in den [Papierkorb](trash.md). Führt der Auftrag keinen Papierkorb, wird sie endgültig gelöscht.

**Beide Dateien behalten** lässt beide, wo sie sind, und nimmt den Konflikt von der Liste.

## Viele auf einmal klären {#all}

1. Klick oben auf eine Kachel wie **Beidseitig geändert** oder auf das ▾ neben **Auftrag**, um nur einen Teil zu sehen.
2. Klick unten rechts auf **Mehr** und wähl **Für alle links behalten**, **Für alle beide behalten** oder **Für alle rechts behalten**.
3. Bestätige. Die Antwort gilt für jeden angezeigten Konflikt.

## Die neuere Fassung gewinnen lassen {#newer}

Wenn du immer die neueste Fassung willst, kann ArrowLoop für dich entscheiden.

1. Klick unter **Aufträge** beim Auftrag auf **Mehr > Bearbeiten**.
2. Schalte im Reiter **Gelöschtes** den Schalter **Bei einem Konflikt gewinnt die neuere Fassung** ein und klick auf **Speichern**.

Dann bleibt die Fassung, die zuletzt gespeichert wurde, und die andere kommt in den Papierkorb.

!!! warning
    Das richtet sich nach den Uhren beider Seiten. Geht eine davon falsch, kann die falsche Fassung gewinnen.

Zwei Fassungen, die innerhalb von etwa zwei Sekunden gespeichert wurden, werden trotzdem ein Konflikt.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"newerWins": true`

## Groß- und Kleinschreibung {#case}

Für Windows sind `Photo.jpg` und `photo.jpg` eine Datei. Für Linux sind es zwei. ArrowLoop findet heraus, was jede Seite kann, und behandelt sie als eine Datei, wenn eine der Seiten sie nicht unterscheiden kann. Das klappt auch bei einer Windows-Freigabe, die unter Linux eingebunden ist.

Legt trotzdem jeder Lauf eine weitere Kopie einer Datei an, hat ArrowLoop eine Seite falsch eingeschätzt. Dagegen hilft eine Zeile in der Datei `arrowloop.json`:

1. Beende ArrowLoop und [öffne die Datei](../reference/job-file.md#edit). [Hier steht, wo sie liegt](../reference/job-file.md#where).
2. Setz die Zeile mit `foldCase` direkt unter den Namen deines Auftrags, mit dem Komma am Ende:

    ```json
    "name": "Photos to NAS",
    "foldCase": true,
    ```

3. Speichere die Datei und starte ArrowLoop.

Mit `true` gelten beide Schreibweisen als eine Datei, mit `false` als zwei.
