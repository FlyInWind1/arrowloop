# Sicherheit

Leg fest, wer ArrowLoop öffnen kann und ob verschlüsselt ist, was es speichert.

!!! warning "Was es heißt, kein Passwort zu haben"
    Ein Passwort ist freiwillig, und ArrowLoop funktioniert ohne genauso. Ohne Passwort kann jeder, der die Adresse erreicht, einen Auftrag starten, der Dateien löscht, den Papierkorb leeren, deine Einstellungen herunterladen und deine Wörter zum Koppeln lesen. In einem Netz, in dem du allen vertraust, ist das in Ordnung.

## Ein Passwort setzen {#password}

1. Öffne **Einstellungen > Sicherheit**.
2. Klick in der Karte **Anmeldung** auf **Passwort setzen**.
3. Tipp es zweimal ein und klick auf **Passwort speichern**.

Jede Länge geht, 12 Zeichen oder mehr sind sicherer. Ab dann fragt ArrowLoop danach. Eine Anmeldung hält 30 Tage oder 7 Tage ohne Besuch.

![Die Karte Anmeldung vor dem ersten Passwort: Passwort setzen, Zwei-Faktor-Authentifizierung und Passkeys.](../assets/screenshots/security.webp)

**Ändern** beendet jede andere Sitzung. **Passwort entfernen** öffnet ArrowLoop wieder für alle und nimmt Zwei-Faktor-Authentifizierung, Passkeys und API-Tokens mit weg.

Willst du die Verschlüsselung behalten, aber auf die Anmeldung verzichten, schalte **Anmeldung verlangen** aus. Dann kann jeder in deinem Netz ArrowLoop öffnen.

Die Desktop-App und die Handy-App haben keine Anmeldung. Ein Passwort verschlüsselt dort nur, was die App speichert.

## Passwort vergessen {#forgot}

1. Klick auf der Anmeldeseite auf **Passwort vergessen?**.
2. Lies den Code im Log des Containers. Auf Unraid klickst du auf den Container und wählst **Logs**. Sonst führst du `docker logs arrowloop` aus.
3. Gib innerhalb von zehn Minuten den Code und ein neues Passwort ein.

Das Zurücksetzen beendet jede Sitzung und entfernt Zwei-Faktor-Authentifizierung, Passkeys und API-Tokens. Jeder, der das Log lesen kann, kann das tun. Stört dich das, setz das Passwort [von außen](../installing/docker.md#password).

??? note "Auch an das Log kommst du nicht heran"
    Stopp den Container, lösch `signin.json` und `security.json` in `/config` und starte ihn wieder. ArrowLoop öffnet sich dann ohne Passwort.

## Verschlüsselung {#encryption}

Solange ein Passwort gesetzt ist, verschlüsselt ArrowLoop seine Aufträge, Ziele, Einstellungen und den Verlauf, dazu seine Sicherungen. Deine abgeglichenen Dateien bleiben, wie sie sind. Willst du die verschlüsseln, lies [Verschlüsselte Ziele](../storage/layers.md#encryption).

Geplante Aufträge starten nach einem Neustart, ohne dass sich jemand anmeldet. Auf einem neuen Rechner fragt ArrowLoop einmal nach dem Passwort oder einem Wiederherstellungscode.

Klick in der Karte **Verschlüsselung** auf **Codes erstellen** und bewahr die fünf Codes sicher auf. Du siehst sie nur einmal, und jeder gilt einmal.

Steht in der Karte **Der Schlüssel liegt offen**, kann jemand mit einer Kopie des Ordners ihn trotzdem lesen.

## Zwei-Faktor-Authentifizierung {#two-factor}

1. Klick auf **Zwei-Faktor-Authentifizierung einrichten**.
2. Scann den QR-Code mit einer Authenticator-App, gib die sechs Ziffern ein und klick auf **Einschalten**.
3. Sicher die zehn Wiederherstellungscodes. Jeder meldet dich einmal an, falls das Handy weg ist.

## Passkeys {#passkeys}

Ein Passkey meldet dich mit deinem Fingerabdruck, deinem Gesicht oder einer PIN an. Er braucht eine https-Adresse mit einem vertrauenswürdigen Zertifikat.

1. Setz `ARROWLOOP_PUBLIC_URL` auf diese Adresse, zum Beispiel `https://arrowloop.example.com`, und starte den Container neu.
2. Öffne ArrowLoop dort und klick auf **Passkey hinzufügen**.

## Tokens für Skripte und Dashboards {#tokens}

Klick unter **API-Tokens** auf **Token erstellen**. Für ein Dashboard reicht **Status und Log**, **Alles** öffnet die ganze API. Ein Token wird einmal gezeigt und gilt 90 Tage, wenn du keine andere Dauer wählst.

## Unter einem eigenen Namen öffnen {#names}

Ohne Anmeldung öffnet sich ArrowLoop unter seiner IP-Adresse und unter Namen aus dem Heimnetz wie `nas`, `nas.local` oder `nas.lan`. Jeden anderen Namen musst du einmal erlauben, das hält fremde Websites draußen.

1. Öffne ArrowLoop über seine IP-Adresse, zum Beispiel `http://192.168.1.10:8422`.
2. Gib den Namen unter **Einstellungen > Sicherheit** bei **Erlaubte Namen** ein, zum Beispiel `files.example.com`.
3. Klick auf **Erlauben**.

Erreichst du es nur über einen Proxy, führ `docker exec arrowloop arrowloop allow-host files.example.com` aus. Mit Anmeldung funktioniert jeder Name.

## Von außen erreichen {#proxy}

[Gekoppelte Geräte](../devices/pairing.md) finden sich ohne offenen Port. Soll die Oberfläche selbst ins Internet:

- Setz ein Passwort und stell einen Reverse Proxy mit https davor. Über reines http geht deine Anmeldung unverschlüsselt.
- Setz `ARROWLOOP_TRUSTED_PROXIES` auf die Adresse des Proxys. Falsche Passwörter bremsen dann den, der rät, statt alle.
- Lass den Proxy den Namen weitergeben, in nginx mit `proxy_set_header Host $host;`.

!!! warning
    Trag nur die Adresse des Proxys selbst ein und keinen Bereich wie `172.17.0.0/16`. Jeder in diesem Bereich könnte sich als jemand anderes ausgeben.
