# Fehlerbehebung

Such die Meldung oder das Symptom und geh die Schritte durch. Ist ein Lauf fehlgeschlagen, öffne zuerst den Auftrag und lies den Grund in der Karte **Läufe**.

## Ein Auftrag ist angehalten {#held}

Eine Sicherheitsbremse hat einen Lauf gestoppt, der zu viel gelöscht oder überschrieben hätte oder eine Seite leer vorfand.

1. Öffne **Anomalien** und lies, welche Dateien betroffen sind.
2. Bei **Leere Seite** prüf, ob das Laufwerk angesteckt oder die Freigabe eingebunden ist. Sobald sie wieder da ist, macht der Auftrag von selbst weiter.
3. Sonst klick auf **Trotzdem ausführen** oder **Zurückholen**. Siehe [Angehaltenen Auftrag beantworten](safety.md#held).

Der Befehl `arrowloop sync` kann niemanden fragen. Stimmt die Änderung, starte ihn einmal mit `-brake-percent 0` oder `-change-percent 0`.

## Eine Seite gibt es nicht {#missing}

Der Pfad ist falsch, oder ein Laufwerk oder eine Freigabe ist nicht verbunden.

1. Steck das Laufwerk an oder binde die Freigabe ein.
2. Prüf den Ordner in den Einstellungen des Auftrags.
3. Klick auf **Jetzt ausführen**.

Ein Zielordner, den es noch nicht gibt, ist in Ordnung. Der erste Lauf legt ihn an.

## Eine Datei wird zurückgestellt {#left}

Öffne den Lauf und such nach **Zurückgestellt**. Dort steht bei jeder Datei der Grund.

| Grund | Was du tun kannst |
|---|---|
| Sie wurde in den letzten Sekunden geändert | Warte auf den nächsten Lauf. |
| ArrowLoop darf sie nicht lesen | Gib ArrowLoop Leserechte, zum Beispiel mit `chmod u+r`. Für Container siehe [Rechte](installing/docker.md#permissions). |
| Ein anderes Programm hält sie offen | Schließ das Programm oder erlaub Administratorrechte, wenn Windows danach fragt. |
| Zwei Namen unterscheiden sich nur in der Groß- und Kleinschreibung | Benenn eine der beiden Dateien um. Siehe [Groß- und Kleinschreibung](jobs/conflicts.md#case). |

## Der Papierkorb lässt sich nicht anlegen {#no-trash}

Manche Server nehmen direkt in ihrem obersten Ordner keine Dateien an, etwa ein SFTP-Zugang, dem nur sein Home-Ordner gehört. Der Lauf stoppt, bevor er etwas ändert.

1. Wähl in den Einstellungen des Auftrags einen Ordner eine Ebene tiefer.
2. Klick auf **Jetzt ausführen**.

## Ein Lauf schlägt fehl, weil eine Datei zweimal liegen blieb {#left-twice}

Dieselbe Datei ließ sich in zwei Läufen hintereinander nicht kopieren.

1. Öffne den Lauf und lies den Grund neben der Datei.
2. Soll ArrowLoop die Datei kopieren, gib ihm Zugriff.
3. Wenn nicht, [schließ sie aus](jobs/files.md#exclude) oder schalte im Reiter **Übertragung** des Auftrags **Dateien ohne Zugriffsrecht übergehen** ein.

Eine Datei, in die ein Programm ständig schreibt, etwa ein Log, lässt den Lauf nach einer Stunde fehlschlagen. Schließ sie aus.

## Eine Datei kommt nie an {#never}

Der Auftrag lässt die Datei aus.

1. Prüf **Einschlüsse** und **Ausschlüsse** im Reiter **Welche Dateien**.
2. Prüf die [Namen, die von Haus aus ausgelassen werden](safety.md#default-excludes), etwa `*.tmp`.
3. Bei einem symbolischen Link schalte **Symbolische Links behalten** ein. Siehe [Links](jobs/files.md#links).

## Bei jedem Lauf werden dieselben Dateien kopiert {#again}

Eine Seite meldet Zeiten, die sich von selbst ändern, oder sie rundet sie.

1. Öffne die Einstellungen des Auftrags und geh zu **Übertragung**.
2. Stell **Dateien vergleichen** auf **Nur Größe** oder **Nur Inhalt**. Siehe [Vergleichen](jobs/transfer.md#compare).

Liegen die Zeiten nur ein paar Sekunden auseinander, reicht eine größere Toleranz in der Auftragsdatei: `"modWindow": "5s"`.

Wächst die Zahl der Dateien mit jedem Lauf, unterscheidet eine Seite vielleicht keine Groß- und Kleinschreibung, obwohl sie es behauptet. Eine unter Linux eingebundene Windows-Freigabe macht das. Setz `"foldCase": true` in der [Auftragsdatei](reference/job-file.md#fields).

## Ein Auftrag ist seit Tagen nicht gelaufen {#idle}

Seine Läufe schlagen fehl, oder nichts startet ihn.

1. Öffne den Auftrag. Sind seine letzten Läufe fehlgeschlagen, geh dem Grund nach, der dort steht.
2. Prüf, ob der Auftrag pausiert ist und ob **Automatische Läufe pausieren** unter **Einstellungen > Synchronisation** ausgeschaltet ist.
3. Prüf den Zeitplan. Im Container gilt die Zeitzone des Containers, setz also `TZ`, zum Beispiel `TZ=Europe/Berlin`.
4. Darf der Auftrag nur in bestimmten WLANs laufen, prüf sie unter **Netz** im Reiter **Übertragung**.

## Der FTP-Server meldet zu viele Anmeldungen {#ftp}

Der Server lässt nur wenige Anmeldungen gleichzeitig zu. Deshalb klappt der Verbindungstest, und ein Lauf schlägt fehl. ArrowLoop versucht es schon von selbst mit weniger Verbindungen.

1. Schließ andere Programme, die mit dem Server verbunden sind.
2. Erhöh die Grenze in der Server-App, falls sie eine hat.
3. Öffne das Ziel, geh zu **Weitere Einstellungen** und setz **Gleichzeitige Verbindungen** auf `2`.

## Dem Zertifikat wird nicht vertraut {#certificate}

Dein Server nutzt ein Zertifikat, das keine bekannte Stelle unterschrieben hat. Bei einem Server zu Hause ist das üblich.

Für ein WebDAV-Ziel wie Nextcloud:

1. Öffne das Ziel und teste es. ArrowLoop zeigt den **SHA-256-Fingerabdruck** des Zertifikats.
2. Vergleich ihn mit dem deines Servers, zum Beispiel mit `openssl x509 -noout -fingerprint -sha256 -in cert.pem`.
3. Stimmen beide überein, klick auf **Diesem Zertifikat vertrauen** und speichere.

!!! warning
    Weicht der Fingerabdruck von dem deines Servers ab, vertrau dem Zertifikat nicht. Vielleicht hört jemand dazwischen mit.

Für jedes andere Ziel installierst du das Zertifikat deiner eigenen Stelle auf dem Rechner, auf dem ArrowLoop läuft:

=== "Container"

    Binde einen Ordner mit dem Zertifikat ein, nenn ihn in `SSL_CERT_DIR` und starte den Container neu:

    ```bash
    -v /mnt/user/appdata/certs:/certs:ro -e SSL_CERT_DIR=/certs
    ```

=== "Windows"

    Importier es in **Vertrauenswürdige Stammzertifizierungsstellen** und starte ArrowLoop neu.

=== "macOS"

    Füg es dem Schlüsselbund „System“ hinzu, stell es auf **Immer vertrauen** und starte ArrowLoop neu.

=== "Debian und Ubuntu"

    Kopier die `.crt`-Datei nach `/usr/local/share/ca-certificates/`, führ `sudo update-ca-certificates` aus und starte ArrowLoop neu.

=== "Android"

    Öffne die Einstellungen von Android, such nach „CA-Zertifikat“ und installier die Datei. Geh dann zurück zu ArrowLoop und teste das Ziel noch einmal.

## ArrowLoop fragt nach dem Passwort deiner Ziele {#rclone-password}

Deine `rclone.conf` ist mit einem eigenen Passwort gesperrt, das mit `rclone config` gesetzt wurde.

1. Gib dieses Passwort einmal ein. ArrowLoop bewahrt es verschlüsselt auf, und deine Aufträge starten.
2. Soll es nicht gespeichert werden, setz stattdessen die Variable `RCLONE_CONFIG_PASS`.

Damit ArrowLoop das Passwort vergisst, lösch die Datei `rclone-password` neben `arrowloop.json`.

## Der Container startet immer wieder neu {#restarts}

ArrowLoop bricht schon beim Start ab.

1. Öffne das Log des Containers.
2. Lies die letzte Zeile vor dem nächsten Start. Dort steht der Grund.

Ein gelungener Start endet mit einer grünen Zeile, in der `IS READY` steht.

## Die Seite bleibt leer {#empty}

1. Lade die Seite neu.
2. Prüf, ob ArrowLoop antwortet. Auch ein Anmeldefehler zählt als Antwort:

    ```bash
    curl http://127.0.0.1:8422/api/jobs
    ```

3. Kommt keine Antwort, sieh im Log des Containers oder des Dienstes nach.

## Das Fenster der Linux-App bleibt leer {#linux-window}

Das kann mit einer NVIDIA-Grafikkarte passieren. Starte die App dann so im Terminal. Das Fenster ist damit langsamer, aber es zeigt etwas an.

- Flatpak:

    ```bash
    flatpak run --env=WEBKIT_DISABLE_DMABUF_RENDERER=1 io.github.junkerderprovinz.arrowloop
    ```

- Jede andere Installation: Schreib `WEBKIT_DISABLE_DMABUF_RENDERER=1` vor den Befehl, der ArrowLoop startet.

Hilft das, [öffne bitte ein Issue](https://github.com/junkerderprovinz/arrowloop/issues/new/choose) und nenn deine Grafikkarte.

## Einen Auftrag von vorn beginnen {#start-over}

Jeder Auftrag merkt sich, worauf sich beide Seiten zuletzt geeinigt haben. Fehlt das, gilt für den nächsten Lauf jede Datei als neu: Er kopiert, was sich unterscheidet, und überträgt keine früheren Löschungen.

1. Pausier den Auftrag und beende ArrowLoop.
2. Lösch die Datenbank des Auftrags. Ihr Pfad steht im Feld `state` des Auftrags, meist `state/<id>.db` neben `arrowloop.json`.
3. Starte ArrowLoop und öffne die [Vorschau](jobs/preview.md) des Auftrags, bevor du ihn ausführst.

## Hilft das alles nicht? {#report}

1. Öffne **Einstellungen > Info** und klick in der Karte **Hilfe** auf **Fehlerbericht**. Damit lädst du ein ZIP ohne Passwörter und Schlüssel herunter.
2. Eröffne ein [Issue auf GitHub](https://github.com/junkerderprovinz/arrowloop/issues), beschreib, was passiert ist, und häng das ZIP an.
3. Ist der Container von selbst neu gestartet, füg das Ende seines Logs hinzu.

![Die Karte „Hilfe“ auf der Seite „Info“ mit „Fehlerbericht“ rechts.](assets/screenshots/info.webp)
