# Android-App

Mit der App läuft ArrowLoop auf dem Handy selbst, seine Fotos und Ordner können also Teil eines Auftrags sein. Sie braucht Android 8 oder neuer.

## Installieren {#install}

| Quelle | Updates |
|---|---|
| [Google Play](https://play.google.com/store/apps/details?id=arrowloop.halleluja.design) | Über Google Play |
| [F-Droid](https://f-droid.org/packages/arrowloop.halleluja.design/) | Über F-Droid |
| [APK](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-arm64.apk), die Installationsdatei | Lad die neue APK herunter und installier sie, ohne die alte App zu entfernen |

Ältere Handys mit 32 Bit nehmen die [armv7-APK](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-armv7.apk). Chromebooks mit Intel oder AMD nehmen die [x86_64-APK](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-x86_64.apk).

## Berechtigungen {#permissions}

Das alles findest du unter **Einstellungen > Allgemein** auf der Karte **Dieses Telefon**. Das Zahnrad oben öffnet die Einstellungen.

| Berechtigung | Wofür sie da ist |
|---|---|
| **Dateizugriff** | Aufträge mit Ordnern auf dem Handy. Ohne ihn sehen die Ordner leer aus, und nichts wird abgeglichen. |
| **Benachrichtigungen** | Sagen dir, wie ein Lauf ausging. |
| **Hintergrundaktivität** | Lässt Aufträge pünktlich starten, während der Bildschirm aus ist. |
| **Hintergrundregeln des Handys** | Nur auf Handys mancher Hersteller, etwa Xiaomi oder Samsung. Der Knopf öffnet die Seite, auf der der Hersteller Apps im Hintergrund bremst. Erlaub ArrowLoop dort, im Hintergrund zu laufen. |

Nach dem Standort fragt Android nur, wenn du einen Auftrag an [bestimmte WLANs](../jobs/schedule.md#network) bindest.

![Die Einstellungen der Handy-App. Unter Allgemein stehen Dateizugriff, Benachrichtigungen und Hintergrundaktivität.](../assets/screenshots/phone-settings.webp)

## Das Handy mit einem Computer abgleichen {#computer}

Läuft ArrowLoop auch auf dem Computer, [kopple die beiden](../devices/pairing.md). Sonst wird der Computer zum Ziel:

1. Lass den Computer Verbindungen annehmen. Unter Windows klickst du mit der rechten Maustaste auf den Ordner und gibst ihn unter **Eigenschaften > Freigabe > Freigabe** frei. Auf einem Mac schaltest du unter **Systemeinstellungen > Allgemein > Teilen** die **Entfernte Anmeldung** ein. Unter Linux installierst du `openssh-server`.
2. Öffne auf dem Handy **Einstellungen > Ziele** und tipp auf **Server**.
3. Wähl **SMB** für eine Windows-Freigabe oder **SFTP** für einen Mac oder Linux.
4. Gib die IP-Adresse des Computers ein, zum Beispiel `192.168.1.20`. Sie steht in seinen Netzwerkeinstellungen. Dazu kommen der Benutzername und das Passwort deines Kontos auf dem Computer. Die PIN, mit der du Windows entsperrst, klappt hier nicht. Tipp auf **Speichern**.
5. Tipp auf der Seite **Aufträge** auf **Auftrag anlegen**. Wähl auf der einen Seite einen Ordner des Handys, zum Beispiel `DCIM`, und auf der anderen den Computer.
6. Soll es eine Sicherung sein, tipp auf den Pfeil dazwischen, bis er zum Computer zeigt, und wähl **Nur kopieren** im Reiter **Was passiert**. Was du auf dem Handy löschst, bleibt dann auf dem Computer. Was es sonst gibt, steht unter [Richtung und Modus](../jobs/modes.md).
7. Tipp auf **Speichern**.

Was die App sonst noch kann, steht unter [Auf dem Handy](../devices/phone.md).
