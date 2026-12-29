# Befehlszeile

Starte Aufträge aus einem Terminal, einem Skript oder einem Timer. Der Container, die Desktop-App und das [einzelne Programm](../installing.md#binary) `arrowloop` kennen dieselben Befehle.

| Befehl | Was er macht |
|---|---|
| [`run`](#run) | Führt einen Auftrag aus. |
| [`run-due`](#run-due) | Führt alle fälligen Aufträge aus und beendet sich dann. |
| [`jobs`](#jobs), [`history`](#history) | Zeigen die Aufträge und was ihre Läufe getan haben. |
| [`sync`](#sync) | Gleicht zwei Ordner einmal ab, ohne Auftrag. |
| [`web`, `daemon`](#web) | Laufen dauerhaft und folgen den Zeitplänen, mit oder ohne Oberfläche. |
| [`service`](#service) | Zeigt, wie ArrowLoop mit dem System startet. |
| [`hash-password`](#hash-password), [`allow-host`](#allow-host), [`unseal`](#unseal) | Passwort, Hostnamen und verschlüsselte Dateien. |
| `version` | Zeigt die Version. |

Mit `-h` dahinter erklärt jeder Befehl seine Optionen.

## Wo du sie aufrufst {#where}

| Installiert als | Aufruf |
|---|---|
| Container | `docker exec arrowloop arrowloop jobs -config /config/arrowloop.json` |
| Windows-App | `"C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs` |
| Linux-App | `~/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop jobs` |
| Flatpak | `flatpak run io.github.junkerderprovinz.arrowloop jobs` |
| macOS-App | `/Applications/ArrowLoop.app/Contents/MacOS/ArrowLoop jobs` |
| Einzelnes Programm, selbst gebaut | `./arrowloop jobs -config arrowloop.json` |

In den Beispielen weiter unten steht nur `arrowloop`. Ersetz das durch den Aufruf deiner Installation, im Container also durch `docker exec arrowloop arrowloop`. Fragt ein Befehl nach einem Passwort, schreib `docker exec -it arrowloop arrowloop`, damit du es eintippen kannst. Bei der portablen Version und dem AppImage nimmst du den Pfad der Datei.

`-config` sagt, welche [Auftragsdatei](job-file.md#where) gilt. Im Container schreibst du immer `-config /config/arrowloop.json`. Die Desktop-App findet ihre Datei selbst, dort lässt du `-config` weg.

??? note "Windows: PowerShell und das Warten auf ein Ergebnis"
    Der Aufruf in der Tabelle ist für die Eingabeaufforderung (cmd), und die wartet nicht auf das Ergebnis. Soll sie warten, nimm `start /wait "" "C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs`. In PowerShell schreibst du `& "C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs | Out-Host`.

Ein Auftrag mit einem [gekoppelten Gerät](../devices/pairing.md) auf einer Seite läuft nicht über die Befehlszeile. Der Container, die Desktop-App und die Handy-App führen ihn aus.

## run {#run}

Führt einen Auftrag sofort aus, egal was sein Zeitplan sagt. Ein Name mit Leerzeichen steht in Anführungszeichen, etwa `"Photos to NAS"`.

```bash
arrowloop run -config arrowloop.json Photos
```

## run-due {#run-due}

Führt alle Aufträge aus, die an der Reihe sind, einen nach dem anderen. Nimm das, wenn ArrowLoop nicht dauerhaft offen ist und dein System es zu festen Zeiten starten soll.

```bash
arrowloop run-due -config arrowloop.json
```

Pausierte Aufträge, Aufträge ohne Zeitplan und Aufträge, die schon laufen, lässt der Befehl aus. Er startet auch nichts, solange [automatische Läufe pausiert](../jobs/list.md#pause) sind oder die Windows-App [im Akkubetrieb oder bei getakteter Verbindung warten](../installing/desktop.md#power) soll. Die Beispiele starten ihn alle 15 Minuten. Soll ein Auftrag öfter laufen, starte auch den Befehl öfter.

=== "cron"

    Öffne unter Linux die Liste der Zeitaufgaben mit `crontab -e` und füg diese Zeile hinzu:

    ```sh
    */15 * * * * $HOME/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop run-due
    ```

=== "Windows-Aufgabenplanung"

    Führ das einmal in der Eingabeaufforderung aus:

    ```bat
    schtasks /Create /TN "ArrowLoop run-due" /SC MINUTE /MO 15 /TR "\"C:\Program Files\ArrowLoop\ArrowLoop.exe\" run-due"
    ```

=== "systemd"

    Leg diese zwei Dateien an:

    `~/.config/systemd/user/arrowloop-run-due.service`:

    ```ini
    [Service]
    Type=oneshot
    ExecStart=%h/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop run-due
    ```

    `~/.config/systemd/user/arrowloop-run-due.timer`:

    ```ini
    [Timer]
    OnCalendar=*:0/15
    Persistent=true

    [Install]
    WantedBy=timers.target
    ```

    Schalte ihn mit `systemctl --user enable --now arrowloop-run-due.timer` ein.

Der Befehl endet mit einer Zahl, an der ein Skript erkennt, wie es ausging:

| Exit-Code | Bedeutung |
|---|---|
| `0` | Alle fälligen Aufträge haben geklappt oder wurden übersprungen, oder nichts war fällig. |
| `1` | Mindestens ein Auftrag ist fehlgeschlagen. |
| `2` | Der Befehl war falsch geschrieben. |
| `130`, `143` | Der Befehl wurde abgebrochen. |

## jobs {#jobs}

Listet alle Aufträge mit Zeitplan, Seiten und dem letzten erfolgreichen Lauf.

```bash
arrowloop jobs -config arrowloop.json
```

## history {#history}

Zeigt die letzten 20 Läufe. `-job` wählt einen Auftrag, `-limit` ändert die Anzahl.

```bash
arrowloop history -config arrowloop.json -job Photos -limit 50
```

## sync {#sync}

Gleicht zwei Ordner in beide Richtungen ab, ohne Auftrag. Mit `-dry-run` zeigt der Befehl nur, was er tun würde.

```bash
arrowloop sync -left /data/Photos -right nas:backup/Photos -state photos.db -dry-run
```

Heb die Datei aus `-state` für das nächste Mal auf. Im Container legst du sie nach `/config`, also `-state /config/photos.db`, sonst ist sie nach dem nächsten Update weg. Darin steht, worauf sich beide Seiten zuletzt geeinigt haben.

| Option | Vorgabe | Was sie macht |
|---|---|---|
| `-include`, `-exclude` | keine | Ein [Muster](../jobs/files.md) für das, was mitkommt oder wegbleibt. Mehrfach möglich. |
| `-no-default-excludes` | aus | Nimmt auch [halb geschriebene Dateien](../safety.md#default-excludes) mit. |
| `-brake-percent`, `-change-percent` | `50` | Stoppen einen Lauf, der mehr als so viel Prozent der Dateien löschen oder überschreiben würde. `0` schaltet das aus. |
| `-brake-floor` | `10` | So viele Dateien darf der Lauf immer löschen oder überschreiben. |
| `-quiet-period` | `5s` | Wie lange eine Datei unverändert bleiben muss. |
| `-compare-by` | `auto` | `auto`, `size`, `content` oder `name`. |
| `-mod-window` | `2s` | Wie weit Dateizeiten auseinanderliegen dürfen. |
| `-transfers` | `4` | Dateien gleichzeitig. |
| `-bwlimit` | keine | Bandbreitenlimit, etwa `1M`. |
| `-empty-dirs`, `-links`, `-metadata` | aus | Nehmen leere Ordner, symbolische Links oder Rechte mit. |
| `-v` | aus | Zeigt mehr. |

`sync` stoppt immer, wenn eine Seite leer ist, auf der vorher Dateien lagen.

## web und daemon {#web}

`web` liefert die Oberfläche aus und folgt den Zeitplänen. `daemon` folgt den Zeitplänen ohne Oberfläche.

```bash
arrowloop web -config arrowloop.json -addr 0.0.0.0:8422
arrowloop daemon -config arrowloop.json
```

Ohne `-addr` erreicht nur dieser Rechner die Oberfläche, unter `http://127.0.0.1:8422`.

!!! warning
    Setz ein [Passwort](../settings/security.md#password), bevor du sie für dein Netzwerk öffnest. Ohne Passwort kann jeder, der sie erreicht, Aufträge starten, die Dateien löschen.

`web -no-schedule` liefert nur die Oberfläche aus. `daemon -keep-history 720h` behält Läufe 30 Tage lang, egal was in der Auftragsdatei steht.

## service {#service}

Zeigt, wie du ArrowLoop als Dienst einrichtest, der mit dem System startet. Der Befehl selbst ändert nichts.

```bash
arrowloop service -config /etc/arrowloop/arrowloop.json
```

1. Speicher den angezeigten Text als Datei an dem Ort, der darüber steht. Unter Windows entfällt das.
2. Führ den Befehl aus, der unter `Then run:` steht, unter Windows als Administrator.

- **Linux**: Führ `sudo loginctl enable-linger $USER` aus, sonst stoppt der Dienst, wenn du dich abmeldest.
- **macOS**: Erlaub den Zugriff auf deine Ordner, wenn macOS danach fragt, sonst schlagen die Aufträge fehl.
- **Windows**: Der Dienst sieht keine verbundenen Netzlaufwerke. Nimm `//nas/share` statt `Z:`.

!!! warning
    Unter Windows hat der Dienst volle Rechte über den Rechner. Bewahr das Programm und die Auftragsdatei dort auf, wo nur Administratoren sie ändern können.

## hash-password {#hash-password}

Fragt nach einem Passwort und gibt den Wert für die Variable `ARROWLOOP_PASSWORD_HASH` aus, die du [in den Einstellungen des Containers](../installing/docker.md#password) einträgst.

```bash
arrowloop hash-password -config /config/arrowloop.json
```

## allow-host {#allow-host}

Lässt ArrowLoop unter einem weiteren Namen öffnen, solange es kein Passwort hat. Siehe [Namen](../settings/security.md#names).

```bash
arrowloop allow-host -config /config/arrowloop.json files.example.com
```

## unseal {#unseal}

Solange ein Passwort gesetzt ist, verschlüsselt ArrowLoop seine Dateien. Dieser Befehl gibt die Auftragsdatei lesbar aus und lässt das Original verschlüsselt. Mit `> readable.json` speicherst du die Ausgabe als Datei.

```bash
arrowloop unseal -config /config/arrowloop.json > readable.json
```

Den fertigen Befehl für jede Installation findest du unter [Auftragsdatei](job-file.md#readable).

Auf einem anderen Rechner fragt er nach dem Passwort oder einem der fünf Codes aus der Karte [Verschlüsselung](../settings/security.md#encryption). So ein Code gilt nur einmal.

!!! warning
    In der lesbaren Datei können Passwörter und Tokens stehen. Lösch sie, wenn du fertig bist.
