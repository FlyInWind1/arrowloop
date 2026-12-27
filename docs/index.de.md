---
hero:
  claim: Ordner in beide Richtungen abgleichen
  accent: und den Plan sehen, bevor sich etwas bewegt.
  text: ArrowLoop hält zwei Ordner gleich, etwa eine NAS-Freigabe und einen Laptop oder ein Handy und eine WebDAV-Cloud. Es merkt sich, wie beide Ordner nach dem letzten Abgleich aussahen, listet vor einem Lauf jede Änderung auf und legt gelöschte Dateien in einen Papierkorb.
  buttons:
    - { text: Herunterladen, link: "#download", primary: true }
    - { text: Loslegen, link: first-job/ }
    - { text: Im Vergleich, link: comparison/ }
    - { text: Quellcode, link: "https://github.com/junkerderprovinz/arrowloop" }
---
# ArrowLoop

![Die Auftragsliste: fünf Aufträge mit ihren beiden Seiten, ihrem Zeitplan und ihren letzten Läufen.](assets/screenshots/jobs.webp)

ArrowLoop hält zwei Ordner gleich: eine NAS-Freigabe und einen Laptop, ein Handy und eine Cloud, zwei Server in zwei Häusern. Es läuft als Container, als Desktop-App und auf Android.

Die Ordner und Dateien auf diesen Bildern sind erfunden.

## Herunterladen {#download}

Jeder Link holt die neueste Version. Was sich geändert hat, steht in den [Release Notes](https://github.com/junkerderprovinz/arrowloop/releases/latest).

<div class="al-downloads">
  <div class="al-downloads__row">
    <p class="al-downloads__platform">Windows</p>
    <div class="al-downloads__links">
      <a class="md-button md-button--primary" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-amd64-installer.exe" aria-label="Installer für Windows">Installer</a>
      <a class="md-button" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-amd64-portable.exe" aria-label="Portable Version für Windows">Portabel</a>
    </div>
    <p class="al-downloads__note">ARM:
      <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-arm64-installer.exe" aria-label="Installer für Windows auf ARM">Installer</a>,
      <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-windows-arm64-portable.exe" aria-label="Portable Version für Windows auf ARM">portabel</a></p>
  </div>
  <div class="al-downloads__row">
    <p class="al-downloads__platform">macOS</p>
    <div class="al-downloads__links">
      <a class="md-button md-button--primary" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-macos-universal.dmg" aria-label="Disk-Image für macOS">Disk-Image</a>
      <a class="md-button" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-macos-universal.zip" aria-label="App für macOS als Zip">Zip</a>
    </div>
    <p class="al-downloads__note">Für Intel und Apple Silicon</p>
  </div>
  <div class="al-downloads__row">
    <p class="al-downloads__platform">Linux</p>
    <div class="al-downloads__links">
      <a class="md-button md-button--primary" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64-installer" aria-label="Installer für Linux">Installer</a>
      <a class="md-button" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64.AppImage" aria-label="AppImage für Linux">AppImage</a>
      <a class="md-button" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64.flatpak" aria-label="Flatpak für Linux">Flatpak</a>
      <a class="md-button" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-amd64" aria-label="Einzelne Datei für Linux">Einzelne Datei</a>
    </div>
    <p class="al-downloads__note">ARM:
      <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64-installer" aria-label="Installer für Linux auf ARM">Installer</a>,
      <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64.AppImage" aria-label="AppImage für Linux auf ARM">AppImage</a>,
      <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64.flatpak" aria-label="Flatpak für Linux auf ARM">Flatpak</a>,
      <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-linux-arm64" aria-label="Einzelne Datei für Linux auf ARM">einzelne Datei</a></p>
  </div>
  <div class="al-downloads__row">
    <p class="al-downloads__platform">Android</p>
    <div class="al-downloads__links">
      <a class="md-button md-button--primary" href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-arm64.apk" aria-label="APK für Android">APK</a>
      <a class="md-button" href="https://play.google.com/store/apps/details?id=arrowloop.halleluja.design">Google Play</a>
      <a class="md-button" href="https://f-droid.org/packages/arrowloop.halleluja.design/">F-Droid</a>
    </div>
    <p class="al-downloads__note">Eine APK ist die Installationsdatei für Android. Ältere Handys mit 32 Bit:
      <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-armv7.apk" aria-label="APK für Android auf ARM mit 32 Bit">armv7-APK</a>.
      Chromebooks mit Intel oder AMD:
      <a href="https://github.com/junkerderprovinz/arrowloop/releases/latest/download/arrowloop-android-x86_64.apk" aria-label="APK für Android auf x86_64">x86_64-APK</a>.</p>
  </div>
  <div class="al-downloads__row">
    <p class="al-downloads__platform">Docker</p>
    <div class="al-downloads__links">
      <a class="md-button md-button--primary" href="https://hub.docker.com/r/junkerderprovinz/arrowloop">Docker Hub</a>
      <a class="md-button" href="https://raw.githubusercontent.com/junkerderprovinz/arrowloop/main/compose.yaml">Compose-Datei</a>
    </div>
    <p class="al-downloads__note"><code>junkerderprovinz/arrowloop</code></p>
  </div>
  <div class="al-downloads__row">
    <p class="al-downloads__platform">Unraid</p>
    <div class="al-downloads__links">
      <a class="md-button md-button--primary" href="https://ca.unraid.net/apps/arrowloop-04rvnbl1yv3wn1">Community Applications</a>
      <a class="md-button" href="https://raw.githubusercontent.com/junkerderprovinz/unraid-apps/main/arrowloop/arrowloop.xml" aria-label="Vorlage für Unraid">Vorlage</a>
    </div>
  </div>
  <div class="al-downloads__row">
    <p class="al-downloads__platform">NAS-Systeme</p>
    <div class="al-downloads__links">
      <a class="md-button" href="https://mos-official.net/apps.html?search=ArrowLoop">MOS</a>
      <a class="md-button" href="https://apps.truenas.com/catalog/arrowloop_community/">TrueNAS</a>
      <a class="md-button" href="https://github.com/junkerderprovinz/zimaos-apps#install">ZimaOS und CasaOS</a>
      <a class="md-button" href="https://github.com/junkerderprovinz/umbrel-apps#install">umbrelOS</a>
    </div>
  </div>
</div>

Welche Version zu dir passt, steht unter [Installieren](installing.md).

## Zuerst den Plan sehen {#preview}

![Die Vorschau eines Auftrags: jede Änderung mit Richtung und Grund und ein Knopf, der sie zählt.](assets/screenshots/preview.webp)

Die Vorschau listet jede Änderung mit Richtung und Grund auf. Nimm das Häkchen weg, wo du etwas nicht willst, und starte dann den Lauf.

[Dein erster Auftrag](first-job.md) · [Die Vorschau](jobs/preview.md)

## Fünf Arten abzugleichen {#modes}

![Die fünf Modi als Bilder: Beide Wege, Spiegeln, Verschieben, Nur kopieren und Einmal kopieren.](assets/screenshots/tab-what.webp)

Ein Auftrag kann in beide Richtungen abgleichen, einen Ordner spiegeln, Dateien vom Handy verschieben oder nur kopieren. Er läuft nach Zeitplan, bei jeder Änderung oder wenn du auf den Knopf drückst.

[Richtung und Modus](jobs/modes.md) · [Zeitplan](jobs/schedule.md) · [Welche Dateien er nimmt](jobs/files.md)

## Dein Speicher, egal welcher {#storage}

![Die Karte Ziel hinzufügen mit einer Kachel für jede Art von Speicher.](assets/screenshots/target-kinds.webp)

Lokale Ordner, SFTP, SMB, WebDAV, S3, Nextcloud und die übrigen Dienste, die [rclone](https://rclone.org) beherrscht. Zwei gekoppelte Geräte finden sich über das Internet, ohne dass du einen Port öffnest.

[Ein Ziel hinzufügen](storage/targets.md) · [Zwei Geräte koppeln](devices/pairing.md)

## Nichts geht verloren {#safety}

![Der Papierkorb: Dateien, die ein Auftrag entfernt hat, jede mit einem Knopf zum Zurücklegen.](assets/screenshots/trash.webp)

Was ein Auftrag löscht, kommt in einen Papierkorb. Haben beide Seiten eine Datei geändert, behältst du beide Fassungen, bis du dich entscheidest.

[Was deine Dateien schützt](safety.md) · [Konflikte](jobs/conflicts.md) · [Papierkorb und alte Fassungen](jobs/trash.md)

!!! warning "Ohne Passwort kann jeder die Oberfläche benutzen, der sie erreicht"
    Ein Passwort ist freiwillig. Ohne Passwort sollte ArrowLoop nur in deinem Heimnetz erreichbar sein. Richte im Router also keine Portfreigabe dafür ein, oder [leg ein Passwort fest](settings/security.md#password).
