# Befehlszeile

Starte Aufträge aus einem Terminal, einem Skript oder einem Timer. Das Programm `arrowloop`, der Container und die Desktop-App kennen dieselben Befehle.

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

`-config` nennt die [Auftragsdatei](job-file.md). Ohne die Option nimmt `arrowloop` die `arrowloop.json` im aktuellen Ordner und die Desktop-App ihre eigene. Mit `-h` erklärt jeder Befehl seine Optionen.

## Wo du sie aufrufst {#where}

| Installiert als | Aufruf |
|---|---|
| Container | `docker exec arrowloop arrowloop jobs -config /config/arrowloop.json` |
| Windows-App | `"C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs` |
| Linux-App | `~/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop jobs` |
| Flatpak | `flatpak run io.github.junkerderprovinz.arrowloop jobs` |
| macOS-App | `/Applications/ArrowLoop.app/Contents/MacOS/ArrowLoop jobs` |

??? note "Windows wartet nicht auf die App"
    Die Eingabeaufforderung kommt sofort zurück. Um auf das Ergebnis zu warten, nimm in cmd `start /wait "" "C:\Program Files\ArrowLoop\ArrowLoop.exe" jobs`. In PowerShell häng `| Out-Host` an.

Ein Auftrag mit einem [gekoppelten Gerät](../devices/pairing.md) auf einer Seite läuft nur in der offenen App, der Weboberfläche oder dem Container.

## run {#run}

Führt einen Auftrag sofort aus, egal was sein Zeitplan sagt.

```bash
arrowloop run -config arrowloop.json Photos
```

## run-due {#run-due}

Führt alle Aufträge aus, die an der Reihe sind, einen nach dem anderen. Nimm das, wenn cron oder ein Timer ArrowLoop startet und es nicht dauerhaft offen ist.

```bash
arrowloop run-due -config arrowloop.json
```

Pausierte Aufträge, Aufträge ohne Zeitplan und Aufträge, die schon laufen, lässt der Befehl aus. Starte ihn mindestens so oft wie deinen häufigsten Auftrag.

=== "cron"

    ```sh
    */15 * * * * $HOME/.local/share/com.junkerderprovinz.arrowloop/ArrowLoop run-due
    ```

=== "Windows-Aufgabenplanung"

    ```bat
    schtasks /Create /TN "ArrowLoop run-due" /SC MINUTE /MO 15 /TR "\"C:\Program Files\ArrowLoop\ArrowLoop.exe\" run-due"
    ```

=== "systemd"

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

Heb die Datei aus `-state` für das nächste Mal auf. Darin steht, worauf sich beide Seiten zuletzt geeinigt haben.

| Option | Vorgabe | Was sie macht |
|---|---|---|
| `-include`, `-exclude` | keine | Ein [Muster](../jobs/files.md) für das, was mitkommt oder wegbleibt. Mehrfach möglich. |
| `-no-default-excludes` | aus | Nimmt auch [halb geschriebene Dateien](../safety.md#default-excludes) mit. |
| `-brake-percent`, `-change-percent` | `50` | Stoppen einen Lauf, der mehr als diesen Anteil löschen oder überschreiben würde. `0` schaltet das aus. |
| `-brake-floor` | `10` | Unter so vielen Dateien keine Bremse. |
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

Zeigt die Datei und den Befehl, mit denen ArrowLoop zusammen mit Linux, macOS oder Windows startet. Installiert wird dabei nichts.

```bash
arrowloop service -config /etc/arrowloop/arrowloop.json
```

- **Linux**: Führ `sudo loginctl enable-linger $USER` aus, sonst stoppt der Dienst, wenn du dich abmeldest.
- **macOS**: Erlaub den Zugriff auf deine Ordner, wenn macOS danach fragt, sonst schlagen die Aufträge fehl.
- **Windows**: Der Dienst sieht keine verbundenen Netzlaufwerke. Nimm `//nas/share` statt `Z:`.

!!! warning
    Unter Windows hat der Dienst volle Rechte über den Rechner. Bewahr das Programm und die Auftragsdatei dort auf, wo nur Administratoren sie ändern können.

## hash-password {#hash-password}

Fragt nach einem Passwort und gibt den Wert für die Variable `ARROWLOOP_PASSWORD_HASH` aus, die das Passwort von außen setzt. Siehe [Sicherheit](../settings/security.md#password).

```bash
arrowloop hash-password -config /config/arrowloop.json
```

## allow-host {#allow-host}

Lässt ArrowLoop unter einem weiteren Namen öffnen, solange es kein Passwort hat. Siehe [Namen](../settings/security.md#names).

```bash
arrowloop allow-host -config /config/arrowloop.json files.example.com
```

## unseal {#unseal}

Solange ein Passwort gesetzt ist, verschlüsselt ArrowLoop seine Dateien. Dieser Befehl gibt eine davon lesbar aus und lässt das Original verschlüsselt.

```bash
arrowloop unseal -config /config/arrowloop.json > readable.json
```

Auf einem anderen Rechner fragt er nach dem Passwort oder einem Wiederherstellungscode. Ein Wiederherstellungscode gilt nur einmal.

!!! warning
    In der lesbaren Datei können Passwörter und Tokens stehen. Lösch sie, wenn du fertig bist.
