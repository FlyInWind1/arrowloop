# Desktop-App

Die Desktop-App läuft unter Windows, macOS und Linux. Sie öffnet sich in einem eigenen Fenster und gleicht ab, solange sie läuft.

## Windows {#windows}

1. Lad den [Installer](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-amd64-installer.exe) herunter. Für einen ARM-Prozessor, etwa in einem Snapdragon-Laptop, nimm den [ARM-Installer](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-arm64-installer.exe).
2. Starte ihn. Zeigt Windows eine blaue Warnung, klick auf **Weitere Informationen** und dann auf **Trotzdem ausführen**. Die Warnung kommt, weil die Datei kein Zertifikat hat, das Windows kennt.
3. Erlaub die Änderungen, wenn Windows danach fragt. Dafür brauchst du Administratorrechte.
4. Wähl die Sprache, den Ordner und die Verknüpfungen und klick dann auf **Installieren**.

ArrowLoop steht damit allen auf dem Computer zur Verfügung. Jede Person hat ihre eigenen Aufträge und Einstellungen in `%APPDATA%\ArrowLoop`. Beim Deinstallieren bleiben sie erhalten.

Die [portable Version](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-amd64-portable.exe) ([ARM](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-arm64-portable.exe)) braucht keine Installation und läuft aus jedem Ordner.

??? note "Ohne Fenster installieren"
    `arrowloop-windows-amd64-installer.exe /S` installiert ohne Rückfragen. Mit `/D=D:\Apps\ArrowLoop` dahinter wählst du den Ordner. **Geöffnete Dateien ohne Rückfrage kopieren** geht nur, wenn allein Administratoren diesen Ordner ändern können, zum Beispiel unter „Programme“. In einem selbst angelegten Ordner wie diesem bleibt es aus.

## macOS {#macos}

1. Lad das [Disk-Image](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-macos-universal.dmg) herunter. Es passt für Apple Silicon und Intel.
2. Öffne es und zieh ArrowLoop im Finder in den Ordner Programme.
3. Öffne ArrowLoop. macOS blockiert es, weil die App nicht von einem registrierten Entwickler signiert ist.
4. Öffne **Systemeinstellungen > Datenschutz & Sicherheit**, scroll nach unten und klick auf **Dennoch öffnen**. Das machst du nur einmal.

## Linux {#linux}

| Nimm | Wenn | Hier bekommst du es |
|---|---|---|
| Installer | Du willst es im App-Menü haben, nur für dich | [Intel/AMD](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64-installer), [ARM](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64-installer) |
| Flatpak | Du willst Updates über deine Softwareverwaltung | [Siehe unten](#flatpak) |
| AppImage | Du willst eine Datei, die alles mitbringt | [Intel/AMD](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64.AppImage), [ARM](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64.AppImage) |
| Einzelne Datei | Du willst das bloße Programm starten | [Intel/AMD](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64), [ARM](https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64) |

Öffne ein Terminal in dem Ordner, in dem die heruntergeladene Datei liegt. Gib dort diese zwei Zeilen ein, mit dem Namen deiner Datei. Die erste macht die Datei ausführbar, die zweite startet sie:

```sh
chmod +x arrowloop-linux-amd64-installer
./arrowloop-linux-amd64-installer
```

Der Installer und die einzelne Datei brauchen WebKitGTK 4.1, unter Debian und Ubuntu das Paket `libwebkit2gtk-4.1-0`. Das AppImage startet unter Ubuntu 22.04 und neueren Distributionen. Hast du den Installer genommen, klickst du zum Entfernen im App-Menü mit der rechten Maustaste auf ArrowLoop und wählst **Deinstallieren**.

### Flatpak {#flatpak}

```sh
flatpak remote-add --user --if-not-exists junkerderprovinz https://junkerderprovinz.github.io/flatpak/junkerderprovinz.flatpakrepo
flatpak install --user junkerderprovinz io.github.junkerderprovinz.arrowloop
```

Auf der [Flatpak-Seite](https://junkerderprovinz.github.io/flatpak/) gibt es einen Knopf, der dasselbe tut.

ArrowLoop erreicht deinen persönlichen Ordner, `/media`, `/run/media` und `/mnt`. Jeden anderen Ordner erlaubst du so:

```sh
flatpak override --user --filesystem=/srv/data io.github.junkerderprovinz.arrowloop
```

[Befehle vor und nach einem Lauf](../reference/commands.md) laufen innerhalb des Flatpaks und sehen die Programme deines Systems nicht.

### Arch Linux und NixOS {#arch-nixos}

- **Arch Linux:** Installier WebKitGTK mit `sudo pacman -S webkit2gtk-4.1` und nimm dann den Installer oder die einzelne Datei.
- **NixOS:** Die einzelne Datei startet dort nicht. Trag `services.flatpak.enable = true;` in deine Konfiguration ein, bau sie neu und nimm das Flatpak. Der [Container](docker.md) geht auch.

## Für deine Zeitpläne laufen lassen {#autostart}

Schließt du das Fenster, beendet sich ArrowLoop, und Aufträge mit Zeitplan warten. So laufen sie weiter:

1. Öffne **Einstellungen > Allgemein** und geh zu **Dieser Rechner**.
2. Schalte **Mit dem System starten** ein. ArrowLoop startet dann ohne Fenster, sobald du dich anmeldest. Du findest es als kleines [Symbol neben der Uhr](#tray), im Infobereich.
3. Schalte **In den Infobereich schließen** ein. Das X blendet das Fenster dann nur aus.

Wie du einen Auftrag gleich beim Start von ArrowLoop laufen lässt, steht unter [Zeitplan](../jobs/schedule.md#start).

## Im Akkubetrieb oder bei getakteter Verbindung warten {#power}

Unter Windows gibt es in **Einstellungen > Allgemein > Dieser Rechner** noch zwei Schalter:

- **Im Akkubetrieb warten**: Läufe nach Zeitplan warten, bis der Laptop am Strom hängt.
- **Bei getakteter Verbindung warten**: Läufe nach Zeitplan warten, solange Windows die Verbindung als getaktet führt. Macht Windows das beim Hotspot deines Handys nicht von allein, öffne in Windows **Einstellungen > Netzwerk und Internet**, klick auf die Eigenschaften des Netzwerks und schalte **Getaktete Verbindung** ein.

Ein Lauf, den du selbst startest, läuft in beiden Fällen.

## Das Symbol im Infobereich {#tray}

Klick auf das Symbol, um zu sehen, was gerade läuft und wie die letzten Läufe waren. Ein Doppelklick öffnet ArrowLoop. Ein Rechtsklick bietet:

| Eintrag | Was er tut |
|---|---|
| **Öffnen** | Öffnet das Fenster. |
| **Sync erzwingen** | Startet alle Aufträge sofort, auch nach **Sync pausieren**. Nur Aufträge, die du einzeln pausiert hast, bleiben aus. |
| **Sync pausieren** | Stoppt laufende Aufträge und hält geplante zurück, bis du auf **Sync fortsetzen** klickst, auch nach einem Neustart. |
| **Beenden** | Beendet ArrowLoop. |

## Updates {#updates}

ArrowLoop aktualisiert sich selbst, außer als Flatpak. Siehe [Updates](../installing.md#updates). Schließt es sich mit einem Fehler, steht der Grund in `errors.log` neben deinen Einstellungen.
