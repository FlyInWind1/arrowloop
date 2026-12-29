# Sicherheit für deine Dateien

Was ArrowLoop tut, damit deine Dateien erhalten bleiben, und was du einschalten kannst, damit es noch vorsichtiger ist.

## Was deine Dateien schützt {#protects}

Das gilt für jeden Auftrag von Anfang an:

- **Papierkorb**: Eine gelöschte Datei kommt auf ihrer eigenen Seite nach `.arrowloop/trash`, und du kannst sie [zurückholen](jobs/trash.md).
- **Konflikte behalten beides**: Eine Datei, die sich auf beiden Seiten geändert hat, bleibt in [beiden Fassungen](jobs/conflicts.md) erhalten.
- **Der erste Lauf mit „Beide Wege“ fügt nur hinzu**: Er kopiert auf jede Seite, was dort fehlt, und löscht nichts. **Spiegeln** löscht schon beim ersten Lauf, siehe [Modi](jobs/modes.md#mirror).
- **Ausschließen löscht nie**: Eine Datei, die du [ausschließt](jobs/files.md#exclude), bleibt auf beiden Seiten, wo sie ist.
- **Halb geschriebene Dateien warten**: Eine Datei ist bereit, wenn sie sich 5 Sekunden lang nicht geändert hat.
- **Der Platz wird geprüft**: Ein geplanter Lauf, der nicht hineinpassen würde, stoppt vor der ersten Kopie.

!!! warning
    Ist **Auf jeder Seite einen Papierkorb führen** ausgeschaltet, ist eine gelöschte Datei endgültig weg. Dasselbe gilt für die ältere Fassung, wenn der Auftrag bei einem Konflikt [die neuere gewinnen lässt](jobs/conflicts.md#newer).

## Die Sicherheitsbremsen einschalten {#brakes}

Eine Bremse stoppt einen Lauf, der viel zu viel tun würde, und fragt dich zuerst. Ein neuer Auftrag startet ohne sie.

1. Klick unter **Aufträge** beim Auftrag auf **Mehr > Bearbeiten**.
2. Geh im Reiter **Gelöschtes** zu **Sicherheitsbremsen**.
3. Stell die Bremsen ein, die du willst, zum Beispiel `50` bei beiden Prozentwerten. `0` ist aus.
4. Klick auf **Speichern**.

![Der Reiter Gelöschtes eines Auftrags mit dem Schalter für den Papierkorb und den Sicherheitsbremsen.](assets/screenshots/tab-deleted.webp)

| Einstellung | Stoppt einen Lauf, der |
|---|---|
| **Massenlösch-Bremse** | mehr als diesen Anteil der bekannten Dateien löschen würde. |
| **Massenänderungs-Bremse** | mehr als diesen Anteil überschreiben würde, etwa nachdem etwas deine Dateien verschlüsselt hat. |
| **Schutz der leeren Seite** | eine Seite leer vorfindet, auf der vorher Dateien lagen. |

Will ein Lauf höchstens 10 Dateien löschen, hält ihn die Massenlösch-Bremse nie an. Für das Überschreiben und die Massenänderungs-Bremse gilt dasselbe. Die Zahl 10 änderst du mit **Bremse erst über dieser Dateizahl**.

!!! tip "Schalte den Schutz bei Laufwerken und Netzwerkfreigaben ein"
    Ein abgezogenes Laufwerk kann wie ein leerer Ordner aussehen. Ohne den Schutz könnte ein Lauf auf der anderen Seite alles löschen.

Beispiel: Ein Auftrag kennt 1.000 Fotos, und seine Massenlösch-Bremse steht auf 50 %. Ein Lauf, der 600 löschen würde, stoppt. Einer, der 40 löschen würde, läuft durch.

Nur wenn du Aufträge [als Datei](reference/job-file.md#fields) schreibst: `"brakePercent": 50`, `"changePercent": 50`, `"brakeFloor": 10`, `"emptyGuard": true`. Lässt du sie weg, gelten genau diese Werte.

## Einen angehaltenen Auftrag beantworten {#held}

Eine Bremse hält den Auftrag an, bis du antwortest. Deine anderen Aufträge laufen weiter.

1. Öffne **Anomalien** und klick beim Auftrag auf **Mehr anzeigen**, um die Dateien zu sehen.
2. Wähl eine Antwort:

| Antwort | Was passiert |
|---|---|
| **Trotzdem ausführen** | Die Änderung läuft wie gezeigt. Hat sich seither mehr geändert, wird der Auftrag wieder angehalten. |
| **Zurückholen** | Die Dateien werden von der anderen Seite zurückkopiert. Gelöscht wird nichts. Was dabei überschrieben wird, liegt danach als [alte Fassung](jobs/trash.md#versions) im Ordner `.arrowloop/versions`. |

Verschwindet die Ursache, weil du zum Beispiel ein Laufwerk wieder ansteckst, macht der Auftrag von selbst weiter.

!!! warning
    Bei einer leeren Seite kopiert **Zurückholen** alles dorthin. Prüf vorher, ob es der richtige Ordner ist und ob er verbunden ist.

## Löschungen selbst bestätigen {#confirm}

Keine Löschung läuft, bevor du zustimmst. Alles andere läuft wie gewohnt.

1. Öffne in den Einstellungen des Auftrags **Gelöschtes** und schalte **Löschungen erst nach Bestätigung** ein.
2. Bekommt der Auftrag den Hinweis, dass Löschungen warten, öffne seine [Vorschau](jobs/preview.md).
3. Hak die Löschungen an, die ausgeführt werden sollen, und klick auf den Knopf zum Ausführen. Er zählt mit und heißt zum Beispiel **3 von 5 ausführen**.

Was du nicht anhakst, wartet weiter. Dateien, die ein Auftrag im Modus [Verschieben](jobs/modes.md#move) von seiner Quelle nimmt, warten nicht. Solange **Löschungen erst nach Bestätigung** eingeschaltet ist, ist die Massenlösch-Bremse aus.

Nur wenn du Aufträge [als Datei](reference/job-file.md#fields) schreibst: `"confirmDeletes": true`

## Die Seite Anomalien lesen {#findings}

![Die Seite Anomalien mit einem angehaltenen Auftrag und einem Hinweis.](assets/screenshots/anomalies.webp)

| Anomalie | Was sie bedeutet |
|---|---|
| **Massenlöschung**, **Massenänderung**, **Leere Seite** | Eine Bremse hält den Auftrag an, siehe [oben](#held). |
| **Löschungen warten** | Löschungen warten in der Vorschau auf dein Häkchen. |
| **Wiederholt gescheitert** | Drei Läufe in Folge sind gescheitert. |
| **Überfällig** | Ein geplanter Lauf ist mehr als zwei Tage zu spät. |
| **Ungewöhnlicher Lauf** | Ein Lauf hat viel mehr gelöscht oder kopiert oder viel länger gedauert, als bei diesem Auftrag üblich ist. |
| **Seiten weichen noch ab** | Die [Prüfung nach einem Lauf](jobs/transfer.md#check) hat Dateien gefunden, die sich unterscheiden. |
| **Beschädigte Dateien** | Die [monatliche Prüfung](#monthly-check) hat Dateien gefunden, die beschädigt sind oder sich nicht lesen lassen. |

**Quittieren** schließt einen Hinweis. Er kommt erst wieder, wenn seine Ursache weg war und erneut auftritt.

Was ungewöhnlich ist, beurteilt ArrowLoop nach zehn erfolgreichen Läufen eines Auftrags. Der **Lernfortschritt** zeigt, wie weit jeder Auftrag ist.

Die Grenzen änderst du unter **Einstellungen > Sicherheitsnetz**. Schaltest du dort **Anomalien** aus, verschwinden die Seite und die Hinweise. Die Bremsen und die monatliche Prüfung arbeiten weiter.

![Die Karte Anomalien in den Einstellungen mit ihren Grenzen und dem, was gemeldet wird.](assets/screenshots/safety-settings.webp)

## Beschädigte Dateien finden {#monthly-check}

Eine Festplatte kann eine Datei beschädigen, ohne dass es jemand merkt: Größe und Zeit bleiben gleich, also sieht kein Lauf einen Unterschied. Deshalb liest ArrowLoop alle 30 Tage sämtliche Dateien eines Auftrags und vergleicht die beiden Kopien. Zum ersten Mal passiert das etwa einen Tag nach dem ersten Lauf des Auftrags.

Die Prüfung liest nur und ändert keine Datei. Sie beginnt, wenn sonst nichts läuft, und macht für jeden Lauf Platz. Danach geht sie dort weiter, wo sie aufgehört hat. Aufträge, die du pausiert hast oder die eine [Bremse](#brakes) anhält, lässt sie aus. Ein Handy prüft nur, während es lädt und im WLAN ist.

Aus einer Cloud wird dafür nichts heruntergeladen. Viele Clouds nennen zu jeder Datei eine Prüfsumme, einen Fingerabdruck des Inhalts, und den vergleicht ArrowLoop. Bei Dateien ohne Prüfsumme zählen nur Größe und Zeit. Ist eine Datei beschädigt, Größe und Zeit sind aber gleich, übersieht die Prüfung sie dort. Auf der Seite des Auftrags steht unter **Prüfung**, wie viele Dateien nur nach Größe und Zeit verglichen wurden.

Stimmt etwas nicht, bekommst du eine Meldung, und auf der Seite **Anomalien** steht **Beschädigte Dateien**. Sind viele Dateien betroffen oder nicht lesbar, geht vielleicht die Festplatte kaputt, auf der sie liegen. Bring deine Dateien dann zuerst auf einer anderen Festplatte in Sicherheit. Danach reparierst du sie einzeln:

1. Klick auf **Mehr anzeigen**. Dort steht, welche Kopie welcher Datei betroffen ist.
2. Öffne beide Kopien der Datei in ihren Ordnern, damit du sicher weißt, welche heil ist.
3. Kopiere die heile über die andere. Lösche die beschädigte nicht, denn der nächste Lauf überträgt die Löschung vielleicht und löscht auch die heile.
4. Klick auf **Quittieren**. Die nächste Prüfung in einem Monat sieht sich wieder alle Dateien an.

!!! note "Dateien, die sich ohne neue Zeit ändern"
    Manche Programme behalten die alte Zeit bei, wenn sie eine Datei ändern, zum Beispiel VeraCrypt bei seinen Containern. Die Prüfung meldet die geänderte Kopie dann als beschädigt, obwohl sie die neuere ist. Öffne beide und sieh nach, in welcher deine letzten Änderungen stecken. Diese behältst du.

Abschalten kannst du die Prüfung unter **Einstellungen > Sicherheitsnetz** in der Karte **Anomalien** mit dem Schalter **Dateien jeden Monat prüfen**.

## Namen, die von Haus aus ausgelassen werden {#default-excludes}

Kein Auftrag nimmt halb geschriebene Dateien oder den eigenen Papierkorb von Android mit:

```text
~$*   .~lock.*#   *.tmp   *.temp   *.part   *.partial   *.crdownload   *.download   .pending-*   .trashed-*
```

Willst du sie trotzdem abgleichen, [bearbeite die Auftragsdatei](reference/job-file.md#edit) und füg direkt unter dem `name` des Auftrags die Zeile `"noDefaultExcludes": true,` ein.

## Wenn etwas unterbrochen wird {#interrupted}

- **ArrowLoop oder der Rechner geht aus**: Fertige Dateien sind vermerkt, und der nächste Lauf erledigt den Rest.
- **Eine Datei scheitert**: Der Lauf geht weiter, und der nächste versucht die Datei noch einmal.
- **Die Verbindung bricht ab**: Der Lauf wartet und macht dort weiter, wo er aufgehört hat, siehe [Verbindung verloren](jobs/transfer.md#connection).
- **Eine Datei ist unter Windows in einem anderen Programm offen**: ArrowLoop kopiert sie aus einer Schattenkopie, einer Momentaufnahme des Laufwerks, die Windows dafür anlegt. Die Desktop-App fragt einmal je Lauf nach Administratorrechten oder gar nicht, wenn unter **Einstellungen > Allgemein** der Schalter **Geöffnete Dateien ohne Rückfrage kopieren** an ist.

!!! note "Datenbanken"
    Die Kopie einer geöffneten Datenbank kann unvollständig sein. Lass einen [Befehl vor dem Lauf](reference/commands.md) die Datenbank in eine eigene Datei sichern und gleiche diese Datei ab.

Willst du wissen, ob beide Seiten wirklich übereinstimmen, klick auf **Mehr > Auftrag prüfen**. Das ändert nichts.
