# Sicherheit

Leg fest, wer ArrowLoop öffnen kann und ob verschlüsselt ist, was es speichert.

!!! warning "Was es heißt, kein Passwort zu haben"
    Ein Passwort ist freiwillig, und ArrowLoop funktioniert ohne genauso. Ohne Passwort kann jeder, der die Adresse erreicht, einen Auftrag starten, der Dateien löscht, den Papierkorb leeren, deine Einstellungen herunterladen und deine Wörter zum Koppeln lesen. In einem Netz, in dem du allen vertraust, ist das in Ordnung.

## Ein Passwort setzen {#password}

1. Öffne **Einstellungen > Sicherheit**.
2. Klick in der Karte **Anmeldung** auf **Passwort setzen**.
3. Tipp es zweimal ein und klick auf **Passwort speichern**.

Jede Länge geht, 12 Zeichen oder mehr sind sicherer. Ab dann fragt ArrowLoop danach. Du bleibst höchstens 30 Tage angemeldet. Warst du 7 Tage nicht da, endet die Anmeldung schon früher.

![Die Karte Anmeldung vor dem ersten Passwort: Passwort setzen, Zwei-Faktor-Authentifizierung und Passkeys.](../assets/screenshots/security.webp)

**Ändern** beendet jede andere Sitzung. **Passwort entfernen** öffnet ArrowLoop wieder für alle und nimmt Zwei-Faktor-Authentifizierung, Passkeys und API-Tokens mit weg.

Willst du die Verschlüsselung behalten, aber auf die Anmeldung verzichten, schalte **Anmeldung verlangen** aus. Dann kann jeder in deinem Netz ArrowLoop öffnen.

Die Desktop-App und die Handy-App haben keine Anmeldung. Ein Passwort verschlüsselt dort nur, was die App speichert.

## Passwort vergessen {#forgot}

1. Klick auf der Anmeldeseite auf **Passwort vergessen?**.
2. Gib einen deiner [Wiederherstellungscodes](#codes) und ein neues Passwort ein.

Hast du keinen Wiederherstellungscode, lies den Code im Log des Containers. Auf Unraid klickst du auf den Container und wählst **Logs**. Sonst führst du `docker logs arrowloop` aus. Dieser Code gilt zehn Minuten.

Das Zurücksetzen beendet jede Sitzung und entfernt Zwei-Faktor-Authentifizierung, Passkeys und API-Tokens. Deine übrigen Wiederherstellungscodes gelten weiter. Nur wenn du den Code aus dem Log nimmst, verfallen sie alle. Jeder, der das Log lesen kann, kann das Passwort zurücksetzen. Stört dich das, leg das Passwort [in den Einstellungen des Containers](../installing/docker.md#password) fest. Dann gibt es **Passwort vergessen?** nicht.

??? note "Auch an das Log kommst du nicht heran"
    Stopp den Container, lösch `signin.json` und `security.json` in `/config` und starte ihn wieder. ArrowLoop öffnet sich dann ohne Passwort. Deine Aufträge und Ziele sind noch da, denn `key.json` öffnet sie. Lass diese Datei liegen und setz gleich ein neues Passwort.

## Verschlüsselung {#encryption}

Solange ein Passwort gesetzt ist, verschlüsselt ArrowLoop seine Aufträge, Ziele, Einstellungen und den Verlauf, dazu seine Sicherungen. [Gemeinsame Listen aus Textdateien](../jobs/files.md#shared-lists) bleiben lesbar, damit auch andere Programme sie nutzen können. Deine abgeglichenen Dateien bleiben, wie sie sind. Willst du die verschlüsseln, lies [Verschlüsselte Ziele](../storage/layers.md#encryption).

Geplante Aufträge starten nach einem Neustart, ohne dass sich jemand anmeldet. Ziehst du mit dem Einstellungsordner auf einen neuen Rechner um (im Container `/config`), fragt ArrowLoop dort einmal nach dem Passwort oder einem [Wiederherstellungscode](#codes).

In dem Ordner liegt auch der Schlüssel. Steht in der Karte **Der Schlüssel liegt offen**, kann ArrowLoop ihn auf diesem Gerät nicht sperren. Wer den Ordner kopiert, kann dann trotz Passwort lesen, was ArrowLoop dort speichert. Bewahr Kopien davon also nur dort auf, wo du allein herankommst.

## Wiederherstellungscodes {#codes}

Klick in der Karte **Verschlüsselung** auf **Codes erstellen** und bewahr die fünf Codes sicher auf, zum Beispiel in deinem Passwortmanager. Du siehst sie nur einmal.

Jeder Code gilt einmal. Du gibst ihn ein,

- wenn du das Passwort vergessen hast, auf der Anmeldeseite,
- wenn das Handy mit deiner Authenticator-App fehlt, statt der sechs Ziffern,
- wenn ArrowLoop auf einem neuen Rechner nach dem Passwort fragt,
- in der Desktop-App oder Handy-App als aktuelles Passwort, um ein neues zu setzen,
- wenn du eine [Sicherungsdatei](backup.md) öffnen willst.

Ein Code öffnet die Sicherungen, die nach seinem Erstellen und vor seiner Benutzung entstanden sind. Für diese älteren Sicherungen geht er auch dann noch, wenn er schon verbraucht ist.

**Neu erzeugen** beendet alle Codes, die du vorher hattest.

## Zwei-Faktor-Authentifizierung {#two-factor}

1. Klick auf **Zwei-Faktor-Authentifizierung einrichten**.
2. Scann den QR-Code mit einer Authenticator-App, gib die sechs Ziffern ein und klick auf **Einschalten**.
3. Hast du noch keine [Wiederherstellungscodes](#codes), zeigt dir ArrowLoop jetzt fünf. Bewahr sie sicher auf. Mit einem davon meldest du dich an, falls das Handy weg ist.

## Passkeys {#passkeys}

Ein Passkey meldet dich mit deinem Fingerabdruck, deinem Gesicht oder einer PIN an. Er braucht eine https-Adresse mit einem vertrauenswürdigen Zertifikat. Die bekommst du über einen [Reverse Proxy](#proxy).

1. Trag diese Adresse, zum Beispiel `https://arrowloop.example.com`, in den Einstellungen des Containers als [Variable](../installing/docker.md#variables) `ARROWLOOP_PUBLIC_URL` ein und starte ihn neu.
2. Öffne ArrowLoop dort und klick auf **Passkey hinzufügen**.

## Tokens für Skripte und Dashboards {#tokens}

Klick unter **API-Tokens** auf **Token erstellen**. Für ein Dashboard reicht **Status und Log**, **Alles** öffnet die ganze API. Ein Token wird einmal gezeigt und gilt 90 Tage, wenn du keine andere Dauer wählst.

## Unter einem eigenen Namen öffnen {#names}

Ohne Anmeldung öffnet sich ArrowLoop unter seiner IP-Adresse und unter Namen aus dem Heimnetz wie `nas`, `nas.local` oder `nas.lan`. Jeden anderen Namen musst du einmal erlauben, das hält fremde Websites draußen.

1. Öffne ArrowLoop über seine IP-Adresse, zum Beispiel `http://192.168.1.10:8422`.
2. Gib den Namen unter **Einstellungen > Sicherheit** bei **Erlaubte Namen** ein, zum Beispiel `files.example.com`.
3. Klick auf **Erlauben**.

Erreichst du es nur über einen Proxy, führ `docker exec arrowloop arrowloop allow-host files.example.com` aus. Läuft der Proxy auf demselben Rechner wie ArrowLoop, brauchst du den Befehl auch für einen Namen aus dem Heimnetz, zum Beispiel `docker exec arrowloop arrowloop allow-host nas.local`. Mit Anmeldung funktioniert jeder Name.

## Von außen erreichen {#proxy}

[Gekoppelte Geräte](../devices/pairing.md) finden sich ohne offenen Port. Soll die Oberfläche selbst ins Internet:

- Setz ein Passwort und stell einen Reverse Proxy davor. Dieses Programm nimmt Anfragen aus dem Internet verschlüsselt über https an und reicht sie an ArrowLoop weiter. Über reines http geht deine Anmeldung unverschlüsselt.
- Trag die Adresse des Proxys als [Variable](../installing/docker.md#variables) `ARROWLOOP_TRUSTED_PROXIES` ein. Falsche Passwörter bremsen dann den, der rät, statt alle.
- Lass den Proxy den Namen weitergeben, in nginx mit `proxy_set_header Host $host;`.

!!! warning
    Trag nur die Adresse des Proxys selbst ein und keinen Bereich wie `172.17.0.0/16`. Jeder in diesem Bereich könnte sich als jemand anderes ausgeben.
