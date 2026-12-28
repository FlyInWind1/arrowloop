# VPN und Tor

Ein Auftrag kann sein Ziel über ein VPN erreichen, während der Rest des Rechners seine normale Verbindung behält. Installieren musst du dafür nichts.

## Ein VPN einrichten {#set-up}

1. Öffne **Einstellungen > Anbindungen** und klick auf **VPN einrichten**.
2. Wähl deinen Anbieter oder **WireGuard** für deinen eigenen Server, zum Beispiel den Router zu Hause.
3. Gib ein, was das Formular verlangt. Von den meisten Anbietern bekommst du eine `.conf`-Datei: Wähl sie aus oder füg ihren Text ein. Zu Hause erstellt sie dein Router, wenn du in seinen Einstellungen unter WireGuard oder VPN ein Gerät hinzufügst. Andere wollen eine Kontonummer, ein Token oder deine Anmeldung.
4. Klick auf **Speichern** und dann auf **Testen**. Der Test verbindet sich einmal und zeigt die Adresse, unter der dein Datenverkehr herauskommt.

![Das Fenster zur Wahl eines VPNs mit einer Kachel für jeden Anbieter.](../assets/screenshots/vpn.webp)

## Einen Auftrag hindurchschicken {#job}

1. Öffne das Fenster **Bearbeiten** des Auftrags und geh zu **Übertragung**.
2. Such die Gruppe **Netz** und wähl im Feld **VPN** dein eingerichtetes VPN.
3. Klick auf **Speichern**.

Das Feld erscheint, sobald eine Seite des Auftrags ein Ziel ist.

Beispiel: Der Auftrag `Fotos aufs NAS` nutzt dein WireGuard zu Hause. Unterwegs erreicht er `192.168.1.10`, als wärst du daheim.

Das VPN steht nur, solange so ein Auftrag läuft. Sonst zeigt seine Zeile unter **Einstellungen > Anbindungen** „Aus, bis ein Auftrag es braucht“. Das ist richtig so. Kommt es innerhalb von 45 Sekunden nicht zustande, schlägt der Lauf fehl, und über deine eigene Verbindung wird nichts gesendet.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: `"vpn": "custom"`

## Was durch ein VPN gehen kann {#support}

| Ziel | Durch das VPN |
|---|---|
| SFTP, FTP, SMB, WebDAV, Nextcloud, S3 | Ja |
| Google Drive, OneDrive, Dropbox, pCloud, Box, B2 und die meisten anderen Clouds | Ja |
| Azure, MEGA, Proton Drive, iCloud Drive, Storj, Swift, HDFS, 1Fichier, IDrive e2, SharePoint, Shade, Files.com, premiumize.me | Nein |
| [Ziele auf einem anderen Ziel](layers.md), etwa Verschlüsselt | Nein |
| SMB mit Kerberos, SFTP mit eigenem `ssh`-Befehl, SFTP oder FTP mit SOCKS-Proxy, Google Drive mit `env_auth` und ohne Dienstkonto | Nein |
| S3 mit `env_auth` und ohne Zugriffsschlüssel oder mit `role_arn`, IBM Cloud mit API-Schlüssel, Oracle mit der Anmeldung des Rechners, auf dem ArrowLoop läuft | Nein |

Ein Auftrag mit einem Ziel, das nicht durch das VPN kann, wird abgelehnt, bevor etwas gesendet wird.

## Im eigenen WLAN direkt verbinden {#wifi}

Auf dem Handy kannst du festlegen, dass Aufträge in deinem WLAN zu Hause ohne VPN verbinden.

1. Öffne **Einstellungen > Anbindungen** und tipp auf **WLAN ohne VPN**, das Symbol in der Zeile des VPNs.
2. Tipp auf **Aktuelles WLAN hinzufügen** oder gib den Namen genau so ein, wie das Handy ihn zeigt.
3. Erlaub den Standortzugriff. Nur damit verrät Android einer App den Namen des WLANs. Sollen Läufe auch bei geschlossener App nach Zeitplan starten, wähl dabei **Immer erlauben**.

In jedem anderen Netz nutzt der Auftrag das VPN, und auch dann, wenn das Handy nicht feststellen kann, wo es ist. Verlässt es dein WLAN während eines Laufs, stoppt dieser Lauf, und der nächste nutzt das VPN.

ArrowLoop erkennt das WLAN nur an seinem Namen. Ein fremdes Netz mit demselben Namen gilt also auch als deins.

## Ein VPN entfernen {#remove}

**Entfernen** löscht die Anmeldung. Aufträge, die dieses VPN nutzen, schlagen fehl, bis du ein anderes oder **Kein VPN** wählst. Eine [Sicherung der Einstellungen](../settings/backup.md) enthält nie VPN-Anmeldungen, heb deine `.conf`-Datei also auf.

## Tor oder ein anderer SOCKS-Proxy {#tor}

Ein SFTP- oder FTP-Ziel kann sich über einen Zwischenserver verbinden, einen SOCKS5-Proxy. Auch das Anonymisierungsnetz Tor erreichst du so.

1. Öffne das Formular des Ziels und dort **Weitere Einstellungen**.
2. Gib den Proxy unter **SOCKS5-Proxy** ein, als `host:port` oder `user:password@host:port`.

Läuft Tor auf demselben Rechner, gib `127.0.0.1:9050` ein und nimm die `.onion`-Adresse des Servers als **Server**.
