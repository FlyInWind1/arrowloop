# Docker, Unraid und NAS

Der Container läuft rund um die Uhr auf einem Server oder NAS, und du öffnest ihn im Browser.

## Docker Compose {#compose}

1. Leg einen Ordner für ArrowLoop an und speichere darin das hier als `compose.yaml`:

    ```yaml
    services:
      arrowloop:
        image: junkerderprovinz/arrowloop:latest
        container_name: arrowloop
        restart: unless-stopped
        ports:
          - "8422:8422"
        volumes:
          - ./appdata:/config
          - /srv/files:/data
        environment:
          TZ: Europe/Berlin
    ```

2. Ersetz `/srv/files` durch den Ordner mit deinen Dateien und `TZ` durch deine Zeitzone.
3. Öffne auf dem Server ein Terminal, wechsle in den Ordner mit der `compose.yaml` und gib `docker compose up -d` ein. Das startet den Container.
4. Öffne `http://192.168.1.10:8422` mit der Adresse deines Servers.

In ArrowLoop liegen deine Dateien unter `/data`, aus `/srv/files/Photos` wird also `/data/Photos`. Binde den Ordner nicht schreibgeschützt ein, sonst schlägt jeder Auftrag fehl, der hineinschreibt.

!!! warning "Behalte /config"
    Darin liegen deine Aufträge, und ArrowLoop merkt sich dort, wie beide Ordner nach dem letzten Abgleich aussahen. Ohne dieses Gedächtnis hält ein Auftrag jede Datei für neu und kopiert viel mehr als nötig.

??? note "Dasselbe mit docker run"
    ```bash
    docker run -d --name arrowloop --restart unless-stopped -p 8422:8422 \
      -v /srv/arrowloop:/config \
      -v /srv/files:/data \
      -e TZ=Europe/Berlin \
      junkerderprovinz/arrowloop:latest
    ```

## Unraid {#unraid}

1. Öffne den Reiter **Apps** und such nach ArrowLoop.
2. Installier es. Die Vorlage legt die Einstellungen in `/mnt/user/appdata/arrowloop` ab und gibt ArrowLoop deine Freigaben unter `/data`.
3. Öffne die WebUI über den Reiter Docker.

Im Web findest du es auch in den [Community Applications](https://ca.unraid.net/apps/arrowloop-04rvnbl1yv3wn1).

## TrueNAS {#truenas}

Öffne **Apps** und dann **Discover Apps**, such nach ArrowLoop und installier es. Es steht im [App-Katalog von TrueNAS](https://apps.truenas.com/catalog/arrowloop_community/).

## Andere Systeme {#others}

| System | So geht es |
|---|---|
| Synology (DSM 7.2 oder neuer) | Container Manager, **Projekt > Erstellen**, dann die [Compose-Datei](https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/compose.yaml) hochladen. Öffne sie vorher in einem Texteditor, trag unter `volumes:` links vom Doppelpunkt deine eigenen Ordner ein, zum Beispiel `/volume1/Photos`, und leg die fehlenden in der File Station an. |
| QNAP | Container Station, **Anwendungen > Erstellen**, dann die Compose-Datei einfügen. Trag als Ordner eine Freigabe ein, zum Beispiel `/share/Container/arrowloop`. |
| UGREEN | Docker-App, **Projekt > Erstellen**, dann die Compose-Datei einfügen. |
| MOS | [MOS Hub](https://mos-official.net/apps.html?search=ArrowLoop) |
| ZimaOS und CasaOS | [Den Community-Store hinzufügen](https://github.com/junkerderprovinz/zimaos-apps#install) |
| umbrelOS | [Den Community App Store hinzufügen](https://github.com/junkerderprovinz/umbrel-apps#install) |
| Proxmox VE | Eines der [Proxmox-Skripte](https://github.com/junkerderprovinz/proxmox-apps) |

## Rechte der kopierten Dateien {#permissions}

Der Container läuft als root und lässt jeden die Dateien ändern, die er kopiert, so wie es Freigaben auf Unraid erwarten. Sollen die Kopien für alle außer root schreibgeschützt sein, setz `ARROWLOOP_UMASK` auf `"022"`.

## Das Passwort von außen festlegen {#password}

Die meisten [legen das Passwort in der Oberfläche fest](../settings/security.md#password). So steht es stattdessen in den Einstellungen des Containers:

1. Starte den Container einmal und mach dann aus deinem Passwort einen Hash:

    ```bash
    docker exec -it arrowloop arrowloop hash-password -config /config/arrowloop.json
    ```

2. Der Befehl gibt den Hash aus. Ergänz in der `compose.yaml` unter `environment:` die Zeile `ARROWLOOP_PASSWORD_HASH: "dein Hash"` und schreib darin jedes `$` als `$$`. Bei `docker run` häng `-e ARROWLOOP_PASSWORD_HASH='dein Hash'` an die anderen Optionen, mit einfachen Anführungszeichen. Auf Unraid fügst du den Hash unverändert in das Feld **Password hash** der Vorlage ein.
3. Erstell den Container neu. Mit Compose gibst du dafür im selben Ordner noch einmal `docker compose up -d` ein.
4. Melde dich einmal an. Von da an verschlüsselt ArrowLoop seine Einstellungen.

Dieses Passwort gilt anstelle eines Passworts, das du in der Oberfläche festgelegt hast. Dort lässt es sich nicht ändern, und **Passwort vergessen?** fehlt. Ein neuer Hash meldet jeden Browser ab. Melde dich danach einmal mit dem neuen Passwort an, denn bis dahin lassen sich neue Sicherungen noch mit dem alten öffnen.

Der Hash passt nur zu der Installation, die ihn erzeugt hat.

## Umgebungsvariablen {#variables}

Alle sind freiwillig.

| Variable | Was sie tut |
|---|---|
| `TZ` | Zeitzone für Zeitpläne. Das Image nutzt `Europe/Berlin`. |
| `ARROWLOOP_ADDR` | Adresse und Port im Container, `0.0.0.0:8422`. |
| `ARROWLOOP_UMASK` | Rechte der kopierten Dateien, `000`, solange du nichts änderst. |
| `UMASK` | Dasselbe, für Plattformen, die es bei jeder App setzen. `ARROWLOOP_UMASK` geht vor. |
| `ARROWLOOP_PASSWORD_HASH` | Das [Passwort](#password) als Hash. |
| `ARROWLOOP_PUBLIC_URL` | Deine https-Adresse, zum Beispiel `https://arrowloop.example.com`. [Passkeys](../settings/security.md#passkeys) und Anmeldedienste brauchen sie. |
| `ARROWLOOP_TRUSTED_PROXIES` | Adressen deiner [Reverse Proxys](../settings/security.md#proxy), durch Kommas getrennt. |
| `ARROWLOOP_API_TOKEN` | Ein langes, zufälliges Token, mit dem [ein anderes Programm](../reference/other-programs.md) die Auftragsliste lesen und Aufträge anlegen kann. |
| `HOST_HOSTNAME` | Der Name, den gekoppelte Geräte sehen. Unraid setzt ihn von selbst. |
| `HOST_OS` | Das System, das gekoppelte Geräte sehen, zum Beispiel `Unraid`. |
| `RCLONE_CONFIG` | Pfad einer `rclone.conf`, die anstelle der Datei in `/config` gilt. |
| `RCLONE_CONFIG_PASS` | Passwort einer `rclone.conf`, die du selbst verschlüsselt hast. |
