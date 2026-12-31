# Ziele

Ein Ziel ist Speicher außerhalb des Rechners, auf dem ArrowLoop läuft: ein NAS, ein Server oder eine Cloud. Du richtest es einmal ein, danach kann es jeder Auftrag nutzen.

![Drei gespeicherte Ziele, jedes mit seinem Zustand, dem freien Platz, wo der Server ihn verrät, und seinen Knöpfen.](../assets/screenshots/targets.webp)

## Ein Ziel hinzufügen {#add}

1. Öffne **Einstellungen > Ziele**.
2. Klick unter **Ziel hinzufügen** auf **Cloud**, **Objektspeicher** oder **Server**.
3. Wähl den Dienst. Tippst du etwas in die Suche, findet sie ihn über den Namen.
4. Füll das Formular aus und gib dem Ziel unter **Name** einen Namen, den du in einem Auftrag wiedererkennst.
5. Klick auf **Verbindung testen** und dann auf **Speichern**.

In einem Auftrag steht das Ziel danach unter **Ordner wählen**.

## Ein NAS über SFTP oder SMB {#nas}

Klick auf **Server** und dann auf **SMB**, wenn du einen freigegebenen Ordner nutzen willst. **SFTP** nimmst du, wenn in den Einstellungen des NAS der Dienst SFTP oder SSH eingeschaltet ist.

| Feld | SFTP | SMB |
|---|---|---|
| **Server** | `nas.local` oder `192.168.1.10` | `nas.local` oder `192.168.1.10` |
| **Benutzername**, **Passwort** | Dein Konto auf dem NAS | Dein Konto auf dem NAS |
| **Port** | Leer für 22 | Leer für 445 |
| **Schlüsseldatei** | Statt eines Passworts: der Pfad des privaten Schlüssels auf dem Rechner, auf dem ArrowLoop läuft | Nicht nötig |
| **Domäne** | Nicht nötig | Nur in einem Firmennetz |

Gib den Server ohne `http://` und ohne Ordner ein. Die Freigabe oder den Ordner wählst du im Auftrag.

Beim ersten Test eines neuen SFTP-Servers fragt ArrowLoop **Ist das dein Server?** und zeigt seinen **SHA-256-Fingerabdruck**, eine Zeile aus Buchstaben und Ziffern, die nur zu diesem einen Server gehört. Dein Passwort ist da noch nicht gesendet. Vergleich die Zeile mit der auf den Hilfeseiten deines Anbieters. Bei einem eigenen Server öffnest du auf diesem Server ein Terminal und gibst ein:

```
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

Sind beide gleich, klick auf **Das ist mein Server** und speichere das Ziel. Sind sie verschieden, bestätige nicht und frag deinen Anbieter.

ArrowLoop lehnt den Server ab, falls er einmal einen anderen Fingerabdruck zeigt. Hast du ihn selbst neu aufgesetzt, öffne das Ziel und leere unter **Weitere Einstellungen** das Feld **Festgelegte Host-Schlüssel**, in dem der bestätigte Schlüssel steht. Dann teste noch einmal, bestätige den neuen Fingerabdruck und speichere.

![Das Formular eines SFTP-Ziels mit Server, Benutzername, Passwort, Port und Schlüsseldatei.](../assets/screenshots/target-form.webp)

## Nextcloud {#nextcloud}

1. Erstell in Nextcloud unter **Einstellungen > Sicherheit** ein App-Passwort.
2. Klick in ArrowLoop auf **Cloud** und dann auf **Nextcloud**.
3. Die **Adresse** ist die, mit der du Nextcloud im Browser öffnest, zum Beispiel `https://cloud.example.com`. Den Rest ergänzt ArrowLoop.
4. Der **Benutzername** ist der Name, mit dem du dich anmeldest, und das **Passwort** ist das App-Passwort.

ownCloud, OpenCloud und OxiCloud haben unter **Cloud** eigene Kacheln, und auch dort reicht die Adresse aus dem Browser. Für jeden anderen WebDAV-Server klickst du auf **Server**, dann auf **WebDAV** und gibst seine Adresse ein. Klick dann auf **Verbindung testen**. Schlägt das fehl, häng den WebDAV-Pfad aus der Anleitung deines Servers an die Adresse an, zum Beispiel `/webdav`.

## S3 {#s3}

1. Klick auf **Objektspeicher** und dann auf deinen Dienst, zum Beispiel **MinIO** oder **Garage**. Fehlt er, nimm **S3-kompatibel**.
2. Füll **Zugriffsschlüssel** und **Geheimer Schlüssel** mit den Angaben des Dienstes aus.
3. Der **Endpunkt** ist die Adresse deines eigenen Servers, zum Beispiel `http://192.168.1.10:9000`. Für Amazon lässt du ihn leer.
4. Die **Region** ist die, in der dein Bucket liegt. So heißt bei S3 der oberste Ordner. Dein eigener Server nimmt meist `us-east-1`.

Darf der Schlüssel nur einen Bucket öffnen, trag dessen Namen in **Weitere Einstellungen** unter **Bucket** ein.

## Dienste mit Anmeldung im Browser {#browser-sign-in}

Google Drive, OneDrive, Dropbox und einige andere wollen statt deines Passworts ein Token, einen langen Anmelde-Code. Du erstellst es einmal mit dem kostenlosen Programm rclone auf einem Rechner mit Browser.

1. Lade dort [rclone](https://rclone.org/downloads/) herunter und entpack es.
2. Öffne den entpackten Ordner in einem Terminal. Unter Windows 11 klickst du dafür mit der rechten Maustaste in den Ordner und dann auf **In Terminal öffnen**.
3. Gib diesen Befehl ein. Statt `drive` nimmst du den Namen, den das Formular für deinen Dienst zeigt:

    ```bash
    ./rclone authorize "drive"
    ```

4. Melde dich auf der Seite an, die sich öffnet.
5. Kopier die ganze Zeile, die rclone ausgibt, und füg sie in ArrowLoop bei **Anmelde-Token** ein.

Lass **Client-ID** und **Client-Geheimnis** leer, oder füll beide aus, wenn du eine eigene Anwendung registriert hast. Hat dein Konto mehrere Laufwerke, fragt der Test, welches du nehmen willst.

## Die Verbindung testen {#test}

Die Seite Ziele testet beim Öffnen jedes Ziel. **Verbindung testen** wiederholt das.

- **Verbunden**: Das Ziel antwortet. Meldet es seine Größe, zeigt ein Balken, wie voll es ist.
- **Nicht verbunden**: Der Grund steht unter dem Namen.
- **Unbekanntes Zertifikat**: Das ist normal bei einem Server, der seines selbst erstellt hat. [Vergleich den Fingerabdruck](../troubleshooting.md#certificate) mit dem deines Servers und klick dann auf **Diesem Zertifikat vertrauen**.

!!! warning
    Ändert sich ein Zertifikat, dem du schon vertraut hast, und du hast es nicht ausgetauscht, vertrau dem neuen nicht. Vielleicht hört jemand mit.

## Ein Ziel ändern oder löschen {#change}

**Bearbeiten** öffnet das Formular. Ein gespeichertes Passwort steht dort als **Gespeichert**, und **Ändern** ersetzt es. Umbenennen kannst du ein Ziel jederzeit, seine Aufträge laufen weiter.

**Löschen** wird abgelehnt, solange ein Auftrag das Ziel noch nutzt. Die Dateien darauf bleiben, wo sie sind.

## rclone-Flags {#flags}

Unter **Weitere Einstellungen** steht alles, was ein Dienst selten braucht. Das letzte Feld, **rclone-Flags**, nimmt Netzwerk-Flags nur für dieses Ziel:

- `--disable-http2` macht Koofr oft viel schneller.
- `--tpslimit 4 --timeout 2m` hilft bei einem Dienst, der dich ausbremst.

Flags, die nichts mit dem Netzwerk zu tun haben, werden abgelehnt. Das Bandbreitenlimit steht unter **Einstellungen > Allgemein**.
