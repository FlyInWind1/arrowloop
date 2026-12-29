# Die Auftragsdatei

Alle Aufträge und Einstellungen stehen in einer Datei, `arrowloop.json`. Du musst sie selten öffnen, denn die Oberfläche schreibt in dieselbe Datei. Ein paar Einstellungen gibt es nur hier.

## Wo die Datei liegt {#where}

| Installation | Datei |
|---|---|
| Container | `/config/arrowloop.json`. Auf dem Server liegt sie in dem Ordner, den du als `/config` eingebunden hast, auf Unraid in `/mnt/user/appdata/arrowloop`. |
| Windows | `%APPDATA%\ArrowLoop\arrowloop.json` |
| Linux | `~/.config/ArrowLoop/arrowloop.json` |
| Flatpak | `~/.var/app/io.github.junkerderprovinz.arrowloop/config/ArrowLoop/arrowloop.json` |
| macOS | `~/Library/Application Support/ArrowLoop/arrowloop.json` |
| Einzelnes Programm, selbst gebaut | Die Datei, die du beim Start mit `-config` angibst. |
| Android | In der App und von außen nicht erreichbar. Ändere Aufträge in der App. |

`~` steht für deinen persönlichen Ordner. Den Windows-Pfad kannst du so, wie er hier steht, in die Adresszeile des Explorers einfügen.

## Eine lesbare Kopie, wenn ein Passwort gesetzt ist {#readable}

Mit einem Passwort ist die Datei verschlüsselt. Führ in einem Terminal den Befehl für deine Installation aus. Er nutzt [`unseal`](cli.md#unseal). Der Container muss dabei laufen.

| Installation | Befehl |
|---|---|
| Container | `docker exec arrowloop arrowloop unseal -config /config/arrowloop.json > readable.json` |
| Windows | `"C:\Program Files\ArrowLoop\ArrowLoop.exe" unseal > readable.json` |
| Linux | `~/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop unseal > readable.json` |
| Flatpak | `flatpak run io.github.junkerderprovinz.arrowloop unseal > readable.json` |
| macOS | `/Applications/ArrowLoop.app/Contents/MacOS/ArrowLoop unseal > readable.json` |

Die Kopie `readable.json` liegt in dem Ordner, in dem das Terminal gerade steht. Nimm unter Windows die Eingabeaufforderung, denn Windows PowerShell speichert die Kopie in einem Format, das ArrowLoop nicht liest.

In der Kopie können Passwörter stehen. Lösch sie, wenn du sie nicht mehr brauchst.

## Die Datei bearbeiten {#edit}

1. Ist ein Passwort gesetzt, hol dir zuerst die [lesbare Kopie](#readable).
2. Beende ArrowLoop, auch im Infobereich. Den Container stoppst du mit `docker stop arrowloop`.
3. Leg eine Sicherungskopie von `arrowloop.json` an.
4. Öffne `arrowloop.json` in einem Texteditor und nimm deine Änderung vor. Mit Passwort änderst du stattdessen `readable.json` und ersetzt damit die `arrowloop.json`.
5. Starte ArrowLoop. Es prüft die Datei. Ist ein Fehler darin, startet es nicht und nennt den ersten: im Container im Log (`docker logs arrowloop`), auf dem Desktop in `errors.log` neben der Auftragsdatei, unter Windows auch in einem Fenster. Mit Passwort verschlüsselt es sie wieder.

Achte auf die Kommas und Anführungszeichen. Kommentare sind nicht erlaubt.

Ordner auf dem Rechner schreibst du mit dem ganzen Pfad, unter Windows mit `/`, etwa `D:/Photos`. Im Container gilt der Pfad innerhalb des Containers, also `/data/Photos` und nicht `/mnt/user/Photos`. Nur bei `state`, `history` und dem Sicherungsordner reicht ein kurzer Pfad wie `state/photos.db`. Er zählt ab dem Ordner, in dem die Auftragsdatei liegt.

## Ein vollständiges Beispiel {#example}

Zwei Aufträge in einer Gruppe. Jede Nacht gehen die Fotos auf das NAS, und wenn das geklappt hat, geht die Kopie vom NAS weiter in eine Cloud. Schlägt ein Lauf fehl, bekommt das Handy eine Meldung.

```json
{
  "parallelJobs": 1,
  "bwlimit": "08:00,2M 22:00,off",
  "groups": [
    { "id": "backup", "name": "Backup", "color": "teal" }
  ],
  "excludeSets": {
    "junk": ["Thumbs.db", ".DS_Store", "**/.thumbnails/**"]
  },
  "notify": {
    "channels": [
      {
        "id": "phone",
        "kind": "ntfy",
        "name": "Phone",
        "enabled": true,
        "on": "failure",
        "ntfy": { "url": "https://ntfy.sh/my-own-topic" }
      }
    ]
  },
  "jobs": [
    {
      "name": "Photos to NAS",
      "group": "backup",
      "left": "D:/Photos",
      "right": "nas:backup/Photos",
      "state": "state/photos-nas.db",
      "direction": "leftToRight",
      "mode": "mirror",
      "schedule": "0 2 * * *",
      "excludeSets": ["junk"],
      "keepVersions": 5,
      "brakePercent": 30,
      "emptyGuard": true,
      "then": "Photos to cloud"
    },
    {
      "name": "Photos to cloud",
      "group": "backup",
      "left": "nas:backup/Photos",
      "right": "cloud:Photos",
      "state": "state/photos-cloud.db",
      "direction": "leftToRight",
      "include": ["/2025/", "/2026/"]
    }
  ]
}
```

Ein längeres Beispiel ist [arrowloop.example.json](https://github.com/junkerderprovinz/arrowloop/blob/main/arrowloop.example.json).

## Felder eines Auftrags {#fields}

Pflicht sind nur `name`, `left`, `right` und `state`. Was du nicht brauchst, lässt du weg.

Zeiten schreibst du in Anführungszeichen als `"30s"`, `"5m"` oder `"10h"`, zum Beispiel `"quietPeriod": "30s"`. Eine Einheit für Tage gibt es nicht.

### Name und Seiten {#sides}

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `name` | Pflicht | Der Name in jeder Liste. Zwei Aufträge können nicht denselben haben. |
| `left`, `right` | Pflicht | Die beiden Seiten: ein Ordner, oder `ID:Ordner` für eine Seite auf einem [Ziel](../storage/targets.md), etwa `nas:backup/Photos`. Die ID steht unter **Einstellungen > Ziele**, wenn du beim Ziel auf **Bearbeiten** klickst, und heißt dort **rclone-Remote-ID**. |
| `state` | Pflicht | Die Datenbank mit dem, worauf sich beide Seiten zuletzt geeinigt haben. Jeder Auftrag braucht seine eigene. |
| `id` | vergibt ArrowLoop | Verbindet den Auftrag mit seinem Verlauf. Lass sie, wie sie ist. |
| `created` | vergibt ArrowLoop | Wann der Auftrag angelegt wurde. |
| `disabled` | `false` | Pausiert den Auftrag. Von Hand kannst du ihn weiterhin starten. |
| `group` | keine | Die `id` seiner Gruppe. |
| `color` | keine | `red`, `orange`, `sunflower`, `green`, `teal`, `blue`, `purple`, `magenta` oder eine Farbe wie `#3388cc`. |

### Richtung {#direction}

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `direction` | `both` | `both` (Beide Wege), `leftToRight` (Nur nach rechts) oder `rightToLeft` (Nur nach links). Jeder andere Wert zählt als `both`. |
| `mode` | `sync` | Was ein einseitiger Auftrag tut: `sync` (Nur kopieren), `once` (Einmal kopieren), `mirror` (Spiegeln) oder `move` (Verschieben). Bei `both` lässt du das Feld weg. Siehe [Richtung und Modus](../jobs/modes.md). |
| `minAgeDays` | `0` | Hält Dateien zurück, die jünger als so viele Tage sind. Nur für einseitige Aufträge. Siehe [Neue Dateien zurückhalten](../jobs/modes.md#hold-back). |

### Wann er läuft {#when}

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `schedule` | keine | Ein Cron-Ausdruck (Minute, Stunde, Tag, Monat, Wochentag): `0 3 * * *` heißt täglich um 03:00 Uhr. Oder `@daily` oder `@every 2h`. Ohne Zeitplan läuft der Auftrag nur, wenn du ihn startest. |
| `watch` | `false` | Startet den Auftrag, wenn sich eine lokale Seite ändert. Braucht zusätzlich ein `schedule`. Siehe [Echtzeit](../jobs/schedule.md#watch). |
| `watchSettle` | `2s` | Wie lange sich nichts ändern darf, bevor ein solcher Lauf startet. |
| `quietPeriod` | `5s` | Wie lange eine Datei unverändert bleiben muss, bevor sie kopiert wird. `0s` schaltet das aus. |
| `runAtStart` | `false` | `true` startet den Auftrag bei jedem Programmstart, `"due"` nur, wenn er seinen Termin verpasst hat. Siehe [Beim Programmstart](../jobs/schedule.md#start). |
| `then` | keine | Der Name oder die `id` des Auftrags, der nach einem guten Lauf startet. Siehe [Ketten](../jobs/schedule.md#chain). |

### Welche Dateien {#files}

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `include` | keine | Muster. Der Auftrag nimmt nur, was dazu passt. Siehe [Nur bestimmte Ordner nehmen](../jobs/files.md#include). |
| `includeSets` | keine | Namen [gemeinsamer Listen](../jobs/files.md#shared-lists), die zu `include` dazukommen. |
| `exclude` | keine | Muster, die der Auftrag in Ruhe lässt. Siehe [Ausschließen](../jobs/files.md#exclude). |
| `excludeSets` | keine | Namen gemeinsamer Listen, die zu `exclude` dazukommen. |
| `noDefaultExcludes` | `false` | Nimmt auch die [Namen mit, die von Haus aus ausgelassen werden](../safety.md#default-excludes). Nur in der Datei. |
| `emptyDirs` | `false` | Nimmt leere Ordner mit. |
| `links` | `false` | Behält symbolische Links als Links. Siehe [Links](../jobs/files.md#links). |
| `metadata` | `false` | Nimmt Rechte und Besitzer mit, wo beide Seiten sie speichern können. |
| `foldCase` | fragt beide Seiten | Bei `true` sind `A.jpg` und `a.jpg` eine Datei, bei `false` zwei. Nur in der Datei. Siehe [Groß- und Kleinschreibung](../jobs/conflicts.md#case). |

### Gelöschte und ersetzte Dateien {#deleted}

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `noTrash` | `false` | `true` löscht endgültig, ohne Papierkorb. |
| `keepVersions` | `0` | Behält so viele alte Fassungen einer Datei, die ein Lauf überschreibt. Siehe [Alte Fassungen](../jobs/trash.md#versions). |
| `newerWins` | `false` | Bei einem Konflikt gewinnt die neuere Fassung, die andere geht in den Papierkorb. |
| `confirmDeletes` | `false` | Löschungen warten auf dein Häkchen in der Vorschau. Siehe [Löschungen bestätigen](../safety.md#confirm). |
| `brakePercent` | `50` | Stoppt einen Lauf, der mehr als so viel Prozent der Dateien löschen würde. `0` schaltet das aus. |
| `changePercent` | `50` | Stoppt einen Lauf, der mehr als so viel Prozent der Dateien überschreiben würde. `0` schaltet das aus. |
| `brakeFloor` | `10` | So viele Dateien darf ein Lauf immer löschen oder überschreiben. Erst darüber zählen die Prozentwerte. |
| `emptyGuard` | `true` | Stoppt einen Lauf, wenn eine Seite leer ist, auf der vorher Dateien lagen. |

!!! warning "In der Oberfläche starten die Bremsen anders"
    Ein Auftrag, den du in der Oberfläche anlegst, beginnt mit den Bremsen auf `0` und dem Schutz auf `false`. Fehlen diese Felder bei einem Auftrag in der Datei, gelten die Werte oben. Siehe [Sicherheitsbremsen](../safety.md#brakes).

### Übertragung {#transfer}

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `transfers` | `4` | Wie viele Dateien gleichzeitig kopiert werden. |
| `compareBy` | `auto` | Woran eine Änderung erkannt wird: `auto`, `size`, `content` oder `name`. Siehe [Vergleichen](../jobs/transfer.md#compare). |
| `modWindow` | `2s` | Wie weit zwei Dateizeiten auseinanderliegen dürfen und trotzdem als gleich gelten. |
| `reconnectFor` | `3m` | Wie lange ein Lauf auf eine verlorene Verbindung wartet, von `5s` bis `100h`. Siehe [Verlorene Verbindung](../jobs/transfer.md#connection). |
| `ignoreDenied` | `false` | Dateien, auf die ArrowLoop nicht zugreifen darf, lassen einen Lauf nicht fehlschlagen. |
| `checkAfterRun` | `false` | Vergleicht beide Seiten nach jedem Lauf noch einmal. Siehe [Prüfung nach dem Lauf](../jobs/transfer.md#check). |
| `reportOnly` | `false` | Geplante Läufe schreiben nur auf, was sie tun würden. Ein Lauf, den du von Hand startest, führt es aus. Nur in der Datei. |

### Netz {#network}

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `vpn` | keine | Die ID des [VPN](../storage/vpn.md), über das der Auftrag läuft, etwa `mullvad` oder `custom`. |
| `wifis` | alle | Namen der WLANs, in denen zeitgesteuerte Läufe starten dürfen. Für Handy und Desktop-App. |
| `noMobile` | `false` | Keine zeitgesteuerten Läufe über mobile Daten. Für das Handy. |
| `noRoaming` | `false` | Keine zeitgesteuerten Läufe beim Roaming. Für das Handy. |

### Befehle {#commands}

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `before`, `after` | keine | Ein Befehl vor und nach jedem Lauf. Nur in der Datei. Siehe [Befehle](commands.md). |

## Felder für alle Aufträge {#global}

Sie stehen neben `jobs`, außerhalb der einzelnen Aufträge. Ein Punkt im Namen heißt, dass das zweite Feld im ersten steckt: `retry.attempts` schreibst du als `"retry": { "attempts": 3 }`.

| Feld | Vorgabe | Was es macht |
|---|---|---|
| `parallelJobs` | `1` | Wie viele Aufträge gleichzeitig laufen. |
| `bwlimit` | keine | Bandbreitenlimit für alle Aufträge zusammen: `1M` für ein Megabyte pro Sekunde, oder ein Tagesplan wie `08:00,512k 19:00,off`. |
| `pauseAutomatic` | `false` | Pausiert alle automatischen Läufe. |
| `groups` | keine | Die Gruppen, jede mit `id`, `name` und `color`. |
| `excludeSets` | keine | Die gemeinsamen Listen, jede ein Name mit seinen Mustern. Aufträge schließen sie ein oder aus. |
| `keepJobOrder` | `false` | Listet die Aufträge in der Reihenfolge der Datei statt nach Namen. |
| `history` | `history.db` | Wo das Laufprotokoll liegt. Eine Änderung gilt ab dem nächsten Start. |
| `historyKeep` | 90 Tage | Wie lange Läufe aufbewahrt werden, in Stunden: `720h` sind 30 Tage. `0` behält alle. |
| `retry.attempts` | `3` | Weitere Versuche nach einem fehlgeschlagenen geplanten Lauf. Sind sie aufgebraucht, fragt ein Handy, das seinen Server nicht erreicht hat, jede Stunde wieder nach. |
| `retry.wait` | `5m` | Die Wartezeit vor dem ersten weiteren Versuch. Sie verdoppelt sich jedes Mal, bis höchstens sechs Stunden. |
| `notify.channels` | keine | Wohin Meldungen gehen. Siehe [Benachrichtigungen](../settings/notifications.md). |
| `anomalies.off` | `false` | Schaltet die Hinweise und die Seite „Anomalien“ ab. |
| `anomalies.failingAfter` | `3` | Fehlgeschlagene Läufe in Folge, bis ein Hinweis kommt. `0` schaltet das aus. |
| `anomalies.overdueDays` | `2` | Tage, die ein geplanter Lauf zu spät sein darf, bis ein Hinweis kommt. `0` schaltet das aus. |
| `anomalies.unusual` | `true` | Gibt einen Hinweis bei ungewöhnlichen Läufen. |
| `anomalies.notifyHeld` | `true` | Schickt eine Meldung, wenn eine Bremse einen Auftrag anhält. |
| `anomalies.notifyNotes` | `false` | Schickt auch für die Hinweise eine Meldung. |
| `autoCheck.off` | `false` | Schaltet die [monatliche Prüfung](../safety.md#monthly-check) ab. |
| `autoBackup.off` | `false` | Schaltet die [automatischen Sicherungen](../settings/backup.md) ab. |
| `autoBackup.everyDays` | `1` | Tage zwischen zwei Sicherungen, höchstens 365. |
| `autoBackup.at` | `03:00` | Die Uhrzeit. |
| `autoBackup.keep` | `7` | Wie viele Sicherungen bleiben, höchstens 1000. |
| `autoBackup.folder` | `backups` | Der Ordner für die Sicherungen. |
| `autoBackup.credentials` | `true` | Nimmt die Zugangsdaten deiner Ziele in Sicherungen auf. Geht nur mit gesetztem Passwort. |
| `updateCheck` | `false` | Ein Container fragt einmal am Tag, ob es eine neue Version gibt. |
| `allowedHosts` | keine | Namen, unter denen sich ArrowLoop ohne Passwort öffnet. Siehe [Sicherheit](../settings/security.md#names). |
| `shares` | keine | Ordner, die du für gekoppelte Geräte freigibst. Leg sie in der Oberfläche fest. |
| `language`, `speedUnit` | keine | Anzeige-Einstellungen der Handy-App. |

## Was bei einem Fehler passiert {#mistakes}

ArrowLoop prüft beim Start die ganze Datei.

| Fehler | Was passiert |
|---|---|
| Ein falsch geschriebenes Feld wie `"excludes"` | ArrowLoop startet nicht und nennt das Feld. |
| Ein falscher Wert, etwa ein kaputter Zeitplan oder ein unbekannter `mode` | ArrowLoop startet nicht und nennt den Auftrag. |
| Ein Auftrag, der nicht gehen kann, etwa `mirror` in beide Richtungen oder zweimal derselbe Ordner als Seite | Nur dieser Auftrag schlägt fehl und nennt den Grund. Die anderen laufen. |
| `retry.wait` oder `historyKeep` ist nicht lesbar | Es gilt die Vorgabe. |

Einstellungen, die nur ältere Versionen kannten, werden übergangen.
