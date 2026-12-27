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
3. Starte den Container mit `docker compose up -d`.
4. Öffne `http://192.168.1.10:8422` mit der Adresse deines Servers.

In ArrowLoop liegen deine Dateien unter `/data`, aus `/srv/files/Photos` wird also `/data/Photos`. Binde den Ordner nicht schreibgeschützt ein, sonst schlägt jeder Auftrag fehl, der hineinschreibt.

!!! warning "Behalte /config"
    Darin liegen deine Aufträge und der Datensatz, worauf sich beide Seiten zuletzt geeinigt haben. Ohne ihn hält ein Auftrag jede Datei für neu und kopiert viel mehr als nötig.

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
| Synology (DSM 7.2 oder neuer) | Container Manager, **Projekt > Erstellen**, dann die [Compose-Datei](https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/compose.yaml) hochladen. Leg ihre Ordner vorher in der File Station an. |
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

2. Trag die ausgegebene Zeile bei `ARROWLOOP_PASSWORD_HASH` ein. In einer Compose-Datei schreibst du jedes `$` als `$$`. Auf der Befehlszeile setzt du den Hash in einfache Anführungszeichen.
3. Erstell den Container neu und melde dich einmal an. Von da an verschlüsselt ArrowLoop seine Einstellungen.

Dieses Passwort geht einem aus der Oberfläche vor. Dort lässt es sich nicht ändern, und **Passwort vergessen?** fehlt. Ein neuer Hash meldet jeden Browser ab.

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
