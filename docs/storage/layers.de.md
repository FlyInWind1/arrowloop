# Ziele auf einem anderen Ziel

Manche Ziele speichern selbst nichts. Sie ergänzen ein Ziel, das du schon hast, zum Beispiel um eine Verschlüsselung.

## Verschlüsseln, was du in einer Cloud ablegst {#encryption}

Dateinamen und Inhalte werden verschlüsselt, bevor sie deinen Rechner verlassen. Der Anbieter sieht beides nicht.

1. [Füg zuerst die Cloud](targets.md#add) als Ziel hinzu.
2. Klick unter **Einstellungen > Ziele** auf **Server**. In dem Fenster steht **Verschlüsselt** in der Gruppe **Auf einem anderen Ziel**. Klick darauf.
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
| **Prüfsummen** | Merkt sich zu jeder Datei eine Prüfsumme, wenn der Dienst das nicht tut. An diesem Fingerabdruck sieht man, ob sich eine Datei geändert hat. |
| **Vereinte Ziele** | Mischt die Dateien mehrerer Ziele in einem gemeinsamen Ordner. |
| **Kombinierte Ziele** | Zeigt jedes Ziel als eigenen Ordner in einem gemeinsamen Ziel. Den Namen des Ordners gibst du unter **Erscheint als** ein. |
| **Alias** | Ein zweiter Name für ein Ziel oder einen Ordner darin. |
| **Archivdateien** | Liest zip- und squashfs-Dateien, ohne sie zu entpacken. |
| **Zwischenspeicher** | Hält eine lokale Kopie dessen, was im Ziel liegt. rclone entwickelt ihn nicht weiter. |

Das Formular für vereinte und kombinierte Ziele hat einen eigenen Knopf **Ziel hinzufügen**. Er fügt eine Zeile an, in der du ein weiteres deiner Ziele auswählst.

Ein Ziel auf einem anderen Ziel kann nicht [durch ein VPN](vpn.md) gehen.
