# Einstellungen sichern

Eine Datei enthält alle deine Aufträge und Einstellungen, damit ist ein neuer Rechner in einer Minute bereit. Deine abgeglichenen Dateien sind nicht darin.

![Die Karte Automatische Sicherungen mit ihrem Zeitplan, der letzten Sicherung und den Knöpfen zum Exportieren und Importieren.](../assets/screenshots/backup.webp)

## Einstellungen exportieren {#export}

1. Öffne **Einstellungen > Allgemein**.
2. Klick in der Karte **Automatische Sicherungen** auf **Einstellungen exportieren**. Auf dem Handy hat die Karte **Einstellungssicherung** den Knopf **Exportieren**, und Android fragt dich, wo die Datei gespeichert werden soll.

Was hineinkommt, hängt von deinem [Passwort](security.md#password) ab:

| | Mit Passwort | Ohne Passwort |
|---|---|---|
| Aufträge und Einstellungen | Ja | Ja |
| Ziele mit ihren Anmeldungen | Ja, solange in der Karte **Automatische Sicherungen** der Schalter **Zugangsdaten** an ist (auf dem Handy **Zugangsdaten mitsichern**) | Nein |
| Die Datei | Verschlüsselt | Klartext |

!!! warning
    Ohne Passwort enthält die Datei trotzdem die Tokens deiner Benachrichtigungskanäle im Klartext. Leg sie dorthin, wo nur du sie öffnen kannst.

Das Passwort selbst, die Zwei-Faktor-Authentifizierung, Passkeys, API-Tokens und VPN-Anmeldungen sind nie in einer Sicherung.

## Einstellungen wiederherstellen {#restore}

1. Öffne **Einstellungen > Allgemein** und klick auf **Einstellungen importieren**. Auf dem Handy ist es der Knopf **Importieren** in der Karte **Einstellungssicherung**. In einem neuen ArrowLoop kannst du auch auf der Willkommensseite auf **Einstellungen wiederherstellen** klicken.
2. Wähl die Datei.
3. Ist sie verschlüsselt, gib das Passwort ein, das beim Erstellen der Datei galt, oder einen [Wiederherstellungscode](security.md#codes) und klick auf **Weiter**.
4. Ein Fenster listet die Aufträge auf, die du danach hast, und die Ziele, die dazukommen oder sich ändern. Passt alles, klick auf **Einstellungen importieren**.

Hat ArrowLoop ein Passwort, die Datei wurde aber ohne eines erstellt, warnt dich das Fenster. Jeder, der die Datei hatte, könnte ihre Aufträge geändert haben. Prüf deshalb zuerst die Ordner und Ziele in der Liste.

!!! warning "Das ersetzt alle Aufträge und Einstellungen"
    Brauchst du die aktuelle Einrichtung noch, exportier sie vorher. Ist der Schalter **Automatisch sichern** an, legt ArrowLoop vor dem Import auch selbst eine Kopie davon in den Sicherungsordner. Spätere Sicherungen löschen diese Kopie irgendwann.

Ziele aus der Datei ersetzen die mit demselben Namen. Deine anderen Ziele bleiben. In einer Datei ohne Passwort stehen keine Ziele. Auf einem neuen Rechner legst du sie unter **Einstellungen > Ziele** mit denselben Namen neu an. Bis dahin schlagen ihre Aufträge fehl. Befehle vor und nach einem Lauf kommen nie aus der Datei. Aufträge, die es auf diesem Rechner schon gibt, behalten ihre.

## Automatische Sicherungen {#automatic}

Sie sind von Anfang an eingeschaltet. Jede Nacht um 03:00 Uhr macht ArrowLoop eine Kopie, wenn sich etwas geändert hat.

| Einstellung | Am Anfang |
|---|---|
| **Abstand** | 1 Tag |
| **Um** | 03:00 |
| **Behalten** | 7 Sicherungen |
| **Ordner** | `backups` im [Einstellungsordner](../reference/job-file.md#where), im Container `/config/backups` |

Beispiel: Gib einen Ordner auf deinem NAS an, den dieser Rechner als Laufwerk sieht, etwa `N:\ArrowLoop`. Dann überstehen die Kopien eine kaputte Festplatte.

War der Rechner aus, entsteht die Sicherung, sobald er wieder da ist.

Um eine Kopie wiederherzustellen, klick auf **Einstellungen importieren** und wähl sie in diesem Ordner aus. Ihr Name beginnt mit `arrowloop-auto-`, dann folgen Datum und Uhrzeit. Läuft ArrowLoop auf einem Server, kopier die Datei zuerst auf den Rechner, an dem du sitzt.

Auf dem Handy tippst du in der Karte **Automatische Sicherungen** auf **Sicherung zurückholen** und wählst eine nach ihrem Datum aus. Die Kopien bleiben dort in der App und sind weg, wenn du sie deinstallierst. Damit sie bleiben, [setz zuerst ein Passwort](security.md#password), damit die Kopien verschlüsselt sind, und wähl dann einen Ordner in Download oder Documents. Ohne Passwort können andere Apps mit Zugriff auf deine Dateien sie lesen, samt den Passwörtern und Tokens deiner Benachrichtigungskanäle.

## Von FolderSync oder luckyBackup umziehen {#import}

**Einstellungen importieren** liest auch deren Dateien und fügt die Aufträge zu deinen hinzu.

| Von | Welche Datei |
|---|---|
| FolderSync | Die Zip-Datei, die **Backup database** in den Einstellungen von FolderSync erstellt. Lass das Passwort dort leer. |
| luckyBackup | Eine `.profile`-Datei aus `~/.luckyBackup/profiles/`. |

1. Klick auf **Einstellungen importieren** und wähl die Datei.
2. Ein Fenster listet die neuen Aufträge und Ziele auf, was du noch ausfüllen musst und was draußen bleibt. Klick auf **Hinzufügen**.
3. Gib unter **Einstellungen > Ziele** die Passwörter ein oder melde dich neu an. Sie kommen nie mit.
4. Die neuen Aufträge sind pausiert. Prüf bei jedem die Ordner und klick dann auf **Fortsetzen**.

Aufträge aus luckyBackup kommen ohne Zeitplan. Befehle, Webhooks und die Netz- und Laderegeln von FolderSync bleiben draußen.
