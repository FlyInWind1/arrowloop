# ArrowLoop im Vergleich

Wie ArrowLoop neben anderen Programmen zum Abgleichen dasteht, Funktion für Funktion.

- **Aufträge, die du startest oder planst**: [GoodSync](https://www.goodsync.com), [FreeFileSync](https://freefilesync.org), [Syncovery](https://www.syncovery.com) und [SyncBack](https://www.2brightsparks.com/syncback/).
- **Immer gleich, ohne Vorschau**: [Syncthing](https://syncthing.net) und [Resilio Sync](https://www.resilio.com/sync/).
- **Für die Befehlszeile**: [Unison](https://github.com/bcpierce00/unison) und [rclone bisync](https://rclone.org/bisync/).
- **Zuerst für Android**: [FolderSync](https://foldersync.io).
- **Sicherungen unter Linux mit rsync**: [luckyBackup](https://luckybackup.sourceforge.net).

| | **ArrowLoop** | GoodSync | FreeFileSync | Syncthing | Resilio | bisync | Unison | Syncovery | SyncBack | FolderSync | luckyBackup |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Jede Änderung vor dem Lauf sichtbar, einzelne lassen sich streichen | ✅ | ✅ | ✅ | ❌ | ❓ | ❌ | ✅ | ✅ | ✅ | ⚠️ | ❌ |
| Bremse für einen Lauf, der zu viel löscht | ✅ | ⚠️ | ⚠️ | ❌ | ❓ | ✅ | ⚠️ | ✅ | ⚠️ | ⚠️ | ❌ |
| Eine leere oder nicht eingehängte Seite wird abgelehnt | ✅ | ⚠️ | ⚠️ | ✅ | ⚠️ | ✅ | ✅ | ✅ | ⚠️ | ❌ | ✅ |
| Gelöschtes kommt ab Werk in einen Papierkorb | ✅ | ✅ | ✅ | ⚠️ | ✅ | ⚠️ | ⚠️ | ✅ | ⚠️ | ⚠️ | ⚠️ |
| Bei einer Bearbeitung auf beiden Seiten bleiben von selbst beide Fassungen | ✅ | ⚠️ | ⚠️ | ✅ | ⚠️ | ✅ | ⚠️ | ⚠️ | ❌ | ❌ | ❌ |
| Clouds und Server als Ziel, ohne sie einzuhängen | ✅ | ✅ | ⚠️ | ❌ | ❌ | ✅ | ⚠️ | ✅ | ✅ | ✅ | ⚠️ |
| Verschlüsselung am Zielort | ✅ | ⚠️ | ❌ | ⚠️ | ✅ | ✅ | ❌ | ✅ | ✅ | ⚠️ | ❌ |
| Überträgt nur den geänderten Teil einer Datei | ❌ | ⚠️ | ❌ | ✅ | ✅ | ❌ | ✅ | ✅ | ⚠️ | ❓ | ✅ |
| Kopiert Dateien, die ein anderes Programm geöffnet hat | ✅ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ✅ | ✅ | ❌ | ❓ |
| Eingebauter Zeitplan | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ⚠️ | ✅ | ⚠️ | ⚠️ | ✅ |
| Überwachung in Echtzeit | ✅ | ✅ | ⚠️ | ✅ | ✅ | ❌ | ✅ | ⚠️ | ✅ | ⚠️ | ❌ |
| Skripte vor und nach einem Lauf | ✅ | ✅ | ⚠️ | ❌ | ❓ | ❌ | ❌ | ✅ | ✅ | ⚠️ | ✅ |
| Benachrichtigung, wenn ein Lauf fehlschlägt | ✅ | ✅ | ⚠️ | ⚠️ | ⚠️ | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ |
| Von Gerät zu Gerät über das Internet, ohne Portfreigabe | ✅ | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Offizielles Container-Image | ✅ | ❌ | ❌ | ✅ | ⚠️ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Weboberfläche | ✅ | ⚠️ | ❌ | ✅ | ⚠️ | ❌ | ❌ | ⚠️ | ❌ | ❌ | ❌ |
| Desktop-App | ✅ | ✅ | ✅ | ⚠️ | ✅ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Windows, macOS und Linux | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ | ✅ | ⚠️ |
| Android | ✅ | ✅ | ❌ | ⚠️ | ✅ | ⚠️ | ❌ | ❌ | ⚠️ | ✅ | ❌ |
| iOS | ❌ | ✅ | ❌ | ⚠️ | ✅ | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ |
| Ohne Konto | ✅ | ❌ | ✅ | ✅ | ⚠️ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| Open Source | ✅ | ❌ | ⚠️ | ✅ | ❌ | ✅ | ✅ | ❌ | ❌ | ❌ | ✅ |
| Kostenlos mit allen Funktionen | ✅ | ❌ | ⚠️ | ✅ | ⚠️ | ✅ | ✅ | ❌ | ⚠️ | ⚠️ | ✅ |
| Version 1.0 erreicht | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ |

✅ ja · ⚠️ mit Haken: ab Werk aus, eine bezahlte Ausgabe, nur auf einer Plattform oder ein Build aus der Community · ❌ nein · ❓ nicht dokumentiert.

Geprüft anhand der Dokumentation jedes Projekts im September 2026, FolderSync und luckyBackup im November 2026.

„Von Gerät zu Gerät“ meint [gekoppelte Geräte](devices/pairing.md). Sie verbinden sich direkt, wo das geht, und sonst über ein [Relay](devices/pairing.md#relay), das deine Dateien nicht lesen kann.
