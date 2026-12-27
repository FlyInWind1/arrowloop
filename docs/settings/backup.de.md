# Einstellungen sichern

Eine Datei enthält alle deine Aufträge und Einstellungen, damit ist ein neuer Rechner in einer Minute bereit. Deine abgeglichenen Dateien sind nicht darin.

![Die Karte Automatische Sicherungen mit ihrem Zeitplan, der letzten Sicherung und den Knöpfen zum Exportieren und Importieren.](../assets/screenshots/backup.webp)

## Einstellungen exportieren {#export}

1. Öffne **Einstellungen > Allgemein**.
2. Klick in der Karte **Automatische Sicherungen** auf **Einstellungen exportieren**. Auf dem Handy hat die Karte **Einstellungssicherung** den Knopf **Exportieren**.

Was hineinkommt, hängt von deinem [Passwort](security.md#password) ab:

| | Mit Passwort | Ohne Passwort |
|---|---|---|
| Aufträge und Einstellungen | Ja | Ja |
| Ziele mit ihren Anmeldungen | Ja, außer **Zugangsdaten** ist aus (**Zugangsdaten mitsichern** auf dem Handy) | Nein |
| Die Datei | Verschlüsselt | Klartext |

!!! warning
    Ohne Passwort enthält die Datei trotzdem die Tokens deiner Benachrichtigungskanäle im Klartext. Leg sie dorthin, wo nur du sie öffnen kannst.

Das Passwort selbst, die Zwei-Faktor-Authentifizierung, Passkeys, API-Tokens und VPN-Anmeldungen sind nie in einer Sicherung.

## Einstellungen wiederherstellen {#restore}

1. Öffne **Einstellungen > Allgemein** und klick auf **Einstellungen importieren**.
2. Wähl die Datei.
3. Ist sie verschlüsselt, gib das Passwort ein, das beim Erstellen der Datei galt.
4. Bestätige.

!!! warning "Das ersetzt alle Aufträge und Einstellungen"
    Vorher legt ArrowLoop eine Kopie der aktuellen Einrichtung in den Sicherungsordner. Exportier sie auch selbst, wenn du sie noch brauchst.

Ziele aus der Datei ersetzen die mit demselben Namen. Deine anderen Ziele bleiben. Befehle vor und nach einem Lauf bleiben nur bei Aufträgen erhalten, die sie auf diesem Rechner schon haben.

## Automatische Sicherungen {#automatic}

Sie sind von Anfang an eingeschaltet. Jede Nacht um 03:00 Uhr macht ArrowLoop eine Kopie, wenn sich etwas geändert hat.

| Einstellung | Am Anfang |
|---|---|
| **Abstand** | 1 Tag |
| **Um** | 03:00 |
| **Behalten** | 7 Sicherungen |
| **Ordner** | `backups` neben den Einstellungen |

Beispiel: Gib einen Ordner auf deinem NAS an, der auf diesem Rechner eingebunden ist, dann überstehen die Kopien eine kaputte Festplatte.

War der Rechner aus, entsteht die Sicherung, sobald er wieder da ist. Um eine Kopie wiederherzustellen, wähl sie mit **Einstellungen importieren** aus.

Auf dem Handy bleiben die Kopien in der App und sind weg, wenn du sie deinstallierst. Wähl einen Ordner in Download oder Documents, um sie zu behalten.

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
