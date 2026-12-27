# Zeitplan

Ein Auftrag läuft, wenn du auf **Jetzt ausführen** klickst, nach einem Zeitplan oder sobald sich eine Datei ändert.

## Einen Zeitplan festlegen {#set}

1. Klick auf der Seite **Aufträge** beim Auftrag auf **Mehr > Bearbeiten** und öffne den Reiter **Wann**.
2. Wähl unter **Läuft**, wann der Auftrag startet.
3. Klick auf **Speichern**.

![Der Reiter Wann mit der Auswahl der Zeitpläne, der Ruhezeit, Beim Programmstart und Danach starten.](../assets/screenshots/tab-when.webp)

| Läuft | Was es tut | Beispiel |
|---|---|---|
| **Manuell** | Nur, wenn du ihn startest. | Ein USB-Laufwerk, das du von Hand ansteckst |
| **Alle N** | Alle paar Minuten, Stunden, Tage oder Wochen. | Alle 6 Stunden |
| **Täglich** | Einmal am Tag zu einer Uhrzeit. | Täglich um 03:00 Uhr |
| **Wochentags** | An den Tagen, die du wählst, zu einer Uhrzeit. | Mo und Fr um 04:15 Uhr |
| **Echtzeit** | Wenn sich eine Datei ändert, siehe unten. | Dokumente, an denen du arbeitest |
| **Cron** | Ein Cron-Ausdruck, den du eintippst. | `0 */6 * * *` |

Die Zeiten richten sich nach der Uhr des Rechners, auf dem ArrowLoop läuft. Im Container legt die Variable `TZ` sie fest. Die Handy-App wacht etwa alle fünfzehn Minuten auf, öfter läuft ein Auftrag dort also nicht.

In der Auftragsdatei: `"schedule": "0 3 * * *"`. Siehe [Auftragsdatei](../reference/job-file.md#fields).

## Laufen, sobald sich etwas ändert {#watch}

Wähl **Echtzeit**. ArrowLoop beobachtet dann den Ordner und startet kurz nach einer Änderung einen Lauf.

- **Beruhigungszeit**: wie lange im Ordner Ruhe sein muss, bevor der Lauf startet. Kopierst du 50 Fotos hinein, gibt das dann einen einzigen Lauf.
- **Rückfallplan**: wie oft der Auftrag zusätzlich nach der Uhr läuft, anfangs jede Stunde.

Beobachten lässt sich nur ein Ordner auf dem Rechner, auf dem ArrowLoop läuft. Eine Änderung in einer Cloud oder auf einem Server kommt mit dem Lauf des Rückfallplans an.

??? note "Unter Windows ist ein beobachteter Ordner in Benutzung"
    Die Ordner darüber kannst du nicht umbenennen oder verschieben, solange der Auftrag beobachtet. Wähl vorher einen anderen Zeitplan oder schließ ArrowLoop. **Hardware sicher entfernen** funktioniert weiterhin.

In der Auftragsdatei: `"watch": true` zusammen mit einem `schedule`

## Beim Programmstart laufen {#start}

Ein Computer, der nachts aus war, hat seinen Lauf verpasst. **Beim Programmstart** holt ihn nach:

| Auswahl | Was sie tut |
|---|---|
| **Aus** | Der Auftrag wartet auf seinen Zeitplan. |
| **Immer** | Der Auftrag läuft bei jedem Start einmal. |
| **Wenn fällig** | Der Auftrag läuft nur, wenn er seinen Termin verpasst hat oder noch nie gelaufen ist. |

Bei mehreren langen Aufträgen wählst du am besten **Wenn fällig**. Aufträge, die so starten, laufen nacheinander. Die Handy-App holt Verpasstes von selbst nach und hat keine solche Einstellung.

In der Auftragsdatei: `"runAtStart": true` oder `"runAtStart": "due"`

## Einen Auftrag nach dem anderen starten {#chain}

Wähl unter **Danach starten** den Auftrag, der als Nächstes kommt.

Beispiel: `SSD to HDD` läuft um 02:00 Uhr und startet `HDD to cloud`. Der zweite Auftrag bleibt auf **Manuell**.

Der nächste Auftrag startet nur, wenn der Lauf gut endet. Nach einem fehlgeschlagenen oder gestoppten Lauf endet die Kette dort, ebenso, wenn der nächste Auftrag pausiert ist.

Willst du mehrere Aufträge von Hand starten, nimm [Gruppe starten](list.md#groups).

In der Auftragsdatei: `"then": "HDD to cloud"`

## Nur in bestimmten Netzen laufen {#network}

Das gilt für Aufträge mit einer Seite in einer Cloud oder auf einem Server, in der Handy-App und in der Desktop-App auf einem Laptop.

1. Öffne den Reiter **Übertragung** und geh zu **Netz**.
2. Wähl unter **WLANs** die Option **Nur bestimmte**.
3. Tipp den Namen unter **Name des WLANs** ein und klick auf **Hinzufügen**, oder nimm **Aktuelles WLAN hinzufügen**.

Auf dem Handy kannst du außerdem **Mobile Daten** und **Roaming** ausschalten. Diese Einstellungen halten nur zeitgesteuerte Läufe zurück. Ein Lauf, den du selbst startest, läuft trotzdem.

Sind bestimmte WLANs eingetragen, wartet ein Laptop am Netzwerkkabel. Um den Namen des WLANs zu sehen, braucht ArrowLoop Zugriff auf den Standort.

In der Auftragsdatei: `"wifis": ["Home"]`, `"noMobile": true`, `"noRoaming": true`

## Was nach einem Fehler passiert {#failure}

Schlägt ein Auftrag mit Zeitplan fehl, wird er noch dreimal versucht: nach 5, 10 und 20 Minuten. Danach wartet er auf seinen nächsten Termin.

Das änderst du unter **Einstellungen > Synchronisation** mit **Weitere Versuche** und **Wartezeit vor dem nächsten Versuch**. Es gilt für alle Aufträge.

![Die Karte Automatische Läufe mit Automatische Läufe pausieren, Weitere Versuche und Wartezeit vor dem nächsten Versuch.](../assets/screenshots/sync-settings.webp)

Erreicht ein Handy seinen Server nicht, etwa das NAS zu Hause, während du unterwegs bist, schickt es zuerst keine Meldung. Es sagt dir Bescheid, sobald der Auftrag zwei Tage überfällig ist.

## Wenn ein Lauf länger dauert als sein Zeitplan {#overlap}

Ein Auftrag läuft nie zweimal gleichzeitig. Läuft er bei seinem nächsten Termin noch, fällt dieser Termin aus.

Auch verschiedene Aufträge warten aufeinander. Mit **Einstellungen > Allgemein > Aufträge gleichzeitig** lässt du mehr als einen auf einmal laufen.
