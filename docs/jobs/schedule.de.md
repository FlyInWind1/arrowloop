# Zeitplan

Ein Auftrag läuft, wenn du auf **Jetzt ausführen** klickst, nach einem Zeitplan oder sobald sich eine Datei ändert.

## Einen Zeitplan festlegen {#set}

1. Klick auf der Seite **Aufträge** beim Auftrag auf **Mehr > Bearbeiten** und öffne den Reiter **Wann**.
2. Wähl unter **Läuft**, wann der Auftrag startet.
3. Klick auf **Speichern**.

![Der Reiter Wann mit der Auswahl der Zeitpläne, der Wartezeit je Datei, Beim Programmstart und Danach starten.](../assets/screenshots/tab-when.webp)

| Läuft | Was es tut | Beispiel |
|---|---|---|
| **Manuell** | Nur, wenn du ihn startest. | Ein USB-Laufwerk, das du von Hand ansteckst |
| **Alle N** | In festem Abstand. Du wählst die Zahl (N) und dazu Minuten, Stunden, Tage oder Wochen. | Alle 6 Stunden |
| **Täglich** | Einmal am Tag zu einer Uhrzeit. | Täglich um 03:00 Uhr |
| **Wochentags** | An den Tagen, die du wählst, zu einer Uhrzeit. | Mo und Fr um 04:15 Uhr |
| **Echtzeit** | Wenn sich eine Datei ändert, siehe unten. | Dokumente, an denen du arbeitest |
| **Cron** | Für Fortgeschrittene: ein Zeitplan in der Kurzschrift Cron, die von Linux-Servern bekannt ist. | `0 */6 * * *` heißt alle 6 Stunden |

Die Zeiten richten sich nach der Uhr des Rechners, auf dem ArrowLoop läuft. Im Container legt die Variable `TZ` sie fest. Ist die Handy-App geschlossen, wacht sie etwa alle fünfzehn Minuten auf, öfter läuft ein Zeitplan dort also nicht. Nur ein neues Foto oder Video startet einen Auftrag mit **Echtzeit** schon kurz danach.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"schedule": "0 3 * * *"`

## Laufen, sobald sich etwas ändert {#watch}

Wähl **Echtzeit**. ArrowLoop beobachtet dann den Ordner und startet kurz nach einer Änderung einen Lauf.

- **Wartezeit vor dem Start**: wie lange im Ordner Ruhe sein muss, bevor der Lauf startet. Kopierst du 50 Fotos hinein, gibt das dann einen einzigen Lauf.
- **Rückfallplan**: wie oft der Auftrag zusätzlich nach der Uhr läuft, anfangs jede Stunde.

Beobachten lässt sich nur ein Ordner auf dem Rechner, auf dem ArrowLoop läuft. Eine Änderung in einer Cloud oder auf einem Server kommt mit dem Lauf des Rückfallplans an.

??? note "Unter Windows ist ein beobachteter Ordner in Benutzung"
    Die Ordner darüber kannst du nicht umbenennen oder verschieben, solange der Auftrag beobachtet. Wähl vorher einen anderen Zeitplan oder schließ ArrowLoop. **Hardware sicher entfernen** funktioniert weiterhin.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"watch": true` zusammen mit einem `schedule`

## Beim Programmstart laufen {#start}

Ein Computer, der nachts aus war, hat seinen Lauf verpasst. **Beim Programmstart** holt ihn nach:

| Auswahl | Was sie tut |
|---|---|
| **Aus** | Der Auftrag wartet auf seinen Zeitplan. |
| **Immer** | Der Auftrag läuft bei jedem Start einmal. |
| **Wenn fällig** | Der Auftrag läuft nur, wenn er seinen Termin verpasst hat oder noch nie gelaufen ist. |

Bei mehreren langen Aufträgen wählst du am besten **Wenn fällig**. Aufträge, die so starten, laufen nacheinander. Die Handy-App holt Verpasstes von selbst nach und hat keine solche Einstellung.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"runAtStart": true` oder `"runAtStart": "due"`

## Einen Auftrag nach dem anderen starten {#chain}

Wähl unter **Danach starten** den Auftrag, der als Nächstes kommt.

Beispiel: `SSD to HDD` läuft um 02:00 Uhr und startet `HDD to cloud`. Der zweite Auftrag bleibt auf **Manuell**.

Der nächste Auftrag startet nur, wenn der Lauf gut endet. Nach einem fehlgeschlagenen oder gestoppten Lauf endet die Kette dort, ebenso, wenn der nächste Auftrag pausiert ist.

Willst du mehrere Aufträge von Hand starten, nimm [Gruppe starten](list.md#groups).

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"then": "HDD to cloud"`

## Nur in bestimmten Netzen laufen {#network}

Diese Einstellung gibt es in der Handy-App und in der Desktop-App auf einem Laptop. Eine Seite des Auftrags muss dafür in einer Cloud oder auf einem Server liegen.

1. Öffne den Reiter **Übertragung** und geh zu **Netz**.
2. Wähl unter **WLANs** die Option **Nur bestimmte**.
3. Tipp den Namen unter **Name des WLANs** ein und klick auf **Hinzufügen**, oder nimm **Aktuelles WLAN hinzufügen**.

Auf dem Handy kannst du außerdem **Mobile Daten** und **Roaming** ausschalten. Diese Einstellungen halten nur zeitgesteuerte Läufe zurück. Ein Lauf, den du selbst startest, läuft trotzdem.

Hast du bestimmte WLANs eingetragen, startet auf einem Laptop kein zeitgesteuerter Lauf, solange er nur per Netzwerkkabel verbunden ist. Um den Namen des WLANs zu sehen, braucht ArrowLoop Zugriff auf den Standort.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"wifis": ["Home"]`, `"noMobile": true`, `"noRoaming": true`

## Was nach einem Fehler passiert {#failure}

Schlägt ein Auftrag mit Zeitplan fehl, wird er noch dreimal versucht: nach 5, 10 und 20 Minuten. Danach wartet er auf seinen nächsten Termin.

Das änderst du unter **Einstellungen > Synchronisation** mit **Weitere Versuche** und **Wartezeit vor dem nächsten Versuch**. Es gilt für alle Aufträge.

![Die Karte Automatische Läufe mit Automatische Läufe pausieren, Weitere Versuche und Wartezeit vor dem nächsten Versuch.](../assets/screenshots/sync-settings.webp)

Erreicht ein Handy seinen Server nicht, etwa das NAS zu Hause, während du unterwegs bist, schickt es zuerst keine Meldung. Es sagt dir Bescheid, sobald der Auftrag zwei Tage überfällig ist.

## Wenn ein Lauf länger dauert als sein Zeitplan {#overlap}

Ein Auftrag läuft nie zweimal gleichzeitig. Läuft er bei seinem nächsten Termin noch, fällt dieser Termin aus.

Auch verschiedene Aufträge warten aufeinander. Mit **Einstellungen > Allgemein > Aufträge gleichzeitig** lässt du mehr als einen auf einmal laufen.
