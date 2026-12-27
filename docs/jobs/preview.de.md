# Die Vorschau

Die Vorschau listet alles auf, was ein Lauf tun würde, bevor er es tut. Nutz sie vor dem ersten Lauf eines Auftrags und nachdem du seine Einstellungen geändert hast.

## Vor dem Lauf nachsehen {#look}

1. Klick auf der Seite **Aufträge** beim Auftrag auf **Mehr > Vorschau**.
2. Lies die Zeilen. Der Pfeil zeigt, in welche Richtung eine Datei geht, und der Text sagt, was mit ihr passiert, zum Beispiel „wird auf NAS kopiert“.
3. Klick auf das Häkchen vor einer Zeile, um sie diesmal auszulassen.
4. Klick auf **12 von 14 ausführen**. Der Knopf zählt die Zeilen, die du behalten hast.

![Die Vorschau eines Auftrags: eine Zeile je Datei mit beiden Seiten, dem Pfeil dazwischen und dem, was passieren wird.](../assets/screenshots/preview.webp)

Bis du auf **12 von 14 ausführen** klickst, ändert sich nichts. Ändert sich eine Datei, während du noch liest, lässt der Lauf sie für den nächsten liegen.

Eine ausgelassene Zeile kommt beim nächsten Lauf wieder. Soll eine Datei dauerhaft draußen bleiben, [schließ sie aus](files.md#exclude).

Unter den Zeilen steht, wie viele Dateien unverändert sind. Unter **Für später zurückgestellt** findest du jede Datei, die der Lauf noch nicht mitnehmen kann, samt Grund.

## Die andere Seite gewinnen lassen {#turn}

Bei einem Auftrag in beide Richtungen drehst du eine Zeile um, indem du auf ihren Pfeil klickst.

| Was passiert ist | Was die umgedrehte Zeile tut |
|---|---|
| Auf einer Seite gibt es eine neue Datei | Sie kommt dort in den Papierkorb. |
| Eine Datei wurde bearbeitet | Die Fassung der anderen Seite ersetzt die Bearbeitung. |
| Eine Datei wurde gelöscht | Sie wird zurückkopiert. |
| Eine Datei wurde umbenannt | Sie bekommt ihren alten Namen zurück. |

![Die Vorschau mit einer umgedrehten Zeile, sodass eine neue Datei in den Papierkorb kommt.](../assets/screenshots/preview-turned.webp)

Für alle Zeilen auf einmal nimmst du die beiden Knöpfe unten, zum Beispiel **NAS gewinnt bei allen**. Bei Konflikten ändern diese Knöpfe nichts. Dort gilt weiter, was du unter der Zeile gewählt hast.

!!! warning
    Eine Bearbeitung, die du umdrehst, ist weg, außer der Auftrag [behält alte Fassungen](trash.md#versions).

## Löschungen bestätigen {#deletions}

Ist beim Auftrag **Löschungen erst nach Bestätigung** eingeschaltet, haben seine Löschungen zuerst kein Häkchen. Hak die an, die ausgeführt werden sollen. Siehe [Sicherheit](../safety.md#confirm).

## Einen Konflikt klären {#conflicts}

Hat sich eine Datei auf beiden Seiten geändert, stehen unter ihrer Zeile drei Knöpfe: die eine Seite behalten, die andere behalten oder **Beide Dateien behalten**. Vorausgewählt ist **Beide Dateien behalten**. Siehe [Konflikte](conflicts.md).
