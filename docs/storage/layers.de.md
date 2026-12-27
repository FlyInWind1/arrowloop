# Ziele auf einem anderen Ziel

Manche Ziele speichern selbst nichts. Sie ergänzen ein Ziel, das du schon hast, zum Beispiel um eine Verschlüsselung.

## Verschlüsseln, was du in einer Cloud ablegst {#encryption}

Dateinamen und Inhalte werden verschlüsselt, bevor sie deinen Rechner verlassen. Der Anbieter sieht beides nicht.

1. [Füg zuerst die Cloud](targets.md#add) als Ziel hinzu.
2. Klick unter **Einstellungen > Ziele** auf **Server** und dann auf **Verschlüsselt**.
3. **Zu umhüllendes Ziel**: Wähl die Cloud.
4. **Ordner darin**: ein Ordner für die verschlüsselten Dateien, zum Beispiel `geheim`. Es muss ihn noch nicht geben.
5. Gib ein **Passwort** ein, nenn das Ziel zum Beispiel `Cloud verschlüsselt` und klick auf **Speichern**.
6. Wähl in deinem Auftrag `Cloud verschlüsselt` als Seite.

!!! warning "Bewahr das Passwort sicher auf"
    Ohne das Passwort kann niemand die Dateien wieder lesen, auch ArrowLoop nicht.

Richte den Auftrag nicht auf die Cloud selbst oder auf den Ordner darin. Die Dateien würden dort unverschlüsselt landen.

Willst du einen Ordner auf einer Festplatte verschlüsseln, wähl unter **Zu umhüllendes Ziel** den Eintrag **Ein Ordner auf diesem Gerät** und gib den vollständigen Pfad ein, zum Beispiel `/mnt/backup`.

## Die anderen Schichten {#kinds}

Du fügst sie genauso hinzu.

| Ziel | Was es tut |
|---|---|
| **Komprimiert** | Komprimiert, was in das Ziel geht. |
| **In Stücke geteilt** | Zerlegt große Dateien für einen Dienst, der die Dateigröße begrenzt. |
| **Prüfsummen** | Führt Prüfsummen für einen Dienst, der keine hat. |
| **Vereinte Ziele** | Zeigt den Inhalt mehrerer Ziele als eines. |
| **Kombinierte Ziele** | Zeigt mehrere Ziele als Ordner in einem. Unter **Erscheint als** gibst du jedem Ordner seinen Namen. |
| **Alias** | Ein zweiter Name für ein Ziel oder einen Ordner darin. |
| **Archivdateien** | Liest zip- und squashfs-Dateien, ohne sie zu entpacken. |
| **Zwischenspeicher** | Hält eine lokale Kopie dessen, was im Ziel liegt. rclone entwickelt ihn nicht weiter. |

Bei vereinten und kombinierten Zielen fügt **Ziel hinzufügen** die nächste Zeile an.

Ein Ziel auf einem anderen Ziel kann nicht [durch ein VPN](vpn.md) gehen.
