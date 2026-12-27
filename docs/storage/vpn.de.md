# VPN und Tor

Ein Auftrag kann sein Ziel über ein VPN erreichen, während der Rest des Rechners seine normale Verbindung behält. Installieren musst du dafür nichts.

## Ein VPN einrichten {#set-up}

1. Öffne **Einstellungen > Anbindungen** und klick auf **VPN einrichten**.
2. Wähl deinen Anbieter oder **WireGuard** für deinen eigenen Server, zum Beispiel den Router zu Hause.
3. Gib ein, was das Formular verlangt. Von den meisten Anbietern bekommst du eine `.conf`-Datei: Wähl sie aus oder füg ihren Text ein. Andere wollen eine Kontonummer, ein Token oder deine Anmeldung.
4. Klick auf **Speichern** und dann auf **Testen**. Der Test verbindet sich einmal und zeigt die Adresse, unter der dein Datenverkehr herauskommt.

![Das Fenster zur Wahl eines VPNs mit einer Kachel für jeden Anbieter.](../assets/screenshots/vpn.webp)

## Einen Auftrag hindurchschicken {#job}

1. Öffne das Fenster **Bearbeiten** des Auftrags und geh zu **Übertragung**.
2. Wähl unter **Netz** neben **VPN** das VPN.
3. Klick auf **Speichern**.

Die Auswahl erscheint, sobald eine Seite des Auftrags ein Ziel ist.

Beispiel: Der Auftrag `Fotos aufs NAS` nutzt dein WireGuard zu Hause. Unterwegs erreicht er `192.168.1.10`, als wärst du daheim.

Das VPN steht nur, solange so ein Auftrag läuft. **Aus, bis ein Auftrag es braucht** ist also sein normaler Zustand. Kommt es innerhalb von 45 Sekunden nicht zustande, schlägt der Lauf fehl, und über deine eigene Verbindung wird nichts gesendet.

In der Auftragsdatei: `"vpn": "custom"`. Siehe [Auftragsdatei](../reference/job-file.md#fields).

## Was durch ein VPN gehen kann {#support}

| Ziel | Durch das VPN |
|---|---|
| SFTP, FTP, SMB, WebDAV, Nextcloud, S3 | Ja |
| Google Drive, OneDrive, Dropbox, pCloud, Box, B2, MEGA und die meisten anderen Clouds | Ja |
| Azure, Proton Drive, Storj, Swift, HDFS, 1Fichier, IDrive e2, SharePoint | Nein |
| [Ziele auf einem anderen Ziel](layers.md), etwa Verschlüsselt | Nein |
| SMB mit Kerberos, SFTP mit eigenem `ssh`-Befehl, SFTP oder FTP mit SOCKS-Proxy | Nein |

Ein Auftrag mit einem Ziel, das nicht durch das VPN kann, wird abgelehnt, bevor etwas gesendet wird.

## Im eigenen WLAN direkt verbinden {#wifi}

Auf dem Handy kann ein VPN zu Hause aussetzen.

1. Öffne **Einstellungen > Anbindungen** und tipp auf **WLAN ohne VPN**, das Symbol in der Zeile des VPNs.
2. Tipp auf **Aktuelles WLAN hinzufügen** oder gib den Namen genau so ein, wie das Handy ihn zeigt.
3. Erlaub den Standortzugriff. Nur damit verrät Android einer App den Namen des WLANs. Für zeitgesteuerte Läufe bei geschlossener App erlaubst du ihn immer.

In jedem anderen Netz nutzt der Auftrag das VPN, und auch dann, wenn das Handy nicht feststellen kann, wo es ist.

## Ein VPN entfernen {#remove}

**Entfernen** löscht die Anmeldung. Aufträge, die dieses VPN nutzen, schlagen fehl, bis du ein anderes oder **Kein VPN** wählst. Eine [Sicherung der Einstellungen](../settings/backup.md) enthält nie VPN-Anmeldungen, heb deine `.conf`-Datei also auf.

## Tor oder ein anderer SOCKS-Proxy {#tor}

Ein SFTP- oder FTP-Ziel kann einen eigenen SOCKS5-Proxy nutzen.

1. Öffne das Formular des Ziels und dort **Weitere Einstellungen**.
2. Gib den Proxy unter **SOCKS5-Proxy** ein, als `host:port` oder `user:password@host:port`.

Läuft Tor auf demselben Rechner, gib `127.0.0.1:9050` ein und nimm die `.onion`-Adresse des Servers als **Server**.
