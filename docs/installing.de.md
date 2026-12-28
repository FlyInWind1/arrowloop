# Installieren

ArrowLoop läuft auf einem Server, auf einem Computer und auf einem Android-Handy. Eines davon reicht, um Ordner, Netzwerkfreigaben und Clouds abzugleichen.

## Deine Version wählen {#versions}

| Du hast | Nimm | Gut zu wissen |
|---|---|---|
| Ein NAS oder einen Server mit Docker, Unraid oder TrueNAS | [Den Container](installing/docker.md) | Läuft rund um die Uhr, du öffnest ihn im Browser |
| Einen Computer mit Windows, macOS oder Linux | [Die Desktop-App](installing/desktop.md) | Gleicht ab, solange die App läuft |
| Ein Android-Handy | [Die Android-App](installing/android.md) | Gleicht die Fotos und Ordner des Handys ab |
| Einen Server ohne Docker | [Das einzelne Programm](#binary) | Kein fertiger Download, du baust es aus dem Quellcode |

Soll dein NAS nur die Fotos deines Handys sammeln, reicht die Android-App auf dem Handy, mit dem NAS als Ziel. Läuft ArrowLoop auf beiden, kannst du sie [koppeln](devices/pairing.md) und brauchst keine Netzwerkfreigabe.

## Der erste Start {#first-start}

1. Öffne ArrowLoop. Beim Container gibst du im Browser die Adresse deines Servers mit `:8422` dahinter ein, zum Beispiel `http://192.168.1.10:8422`.
2. Die Willkommensseite führt dich zu [deinem ersten Auftrag](first-job.md).
3. Hast du eine Sicherung aus einem anderen ArrowLoop, klick stattdessen auf **Einstellungen wiederherstellen**. Siehe [Sicherung](settings/backup.md).

!!! warning "Jeder, der den Container erreicht, kann ihn benutzen"
    Ein Passwort ist freiwillig. Ohne Passwort sollte ArrowLoop nur in deinem Heimnetz erreichbar sein. Richte im Router also keine Portfreigabe dafür ein, oder [leg ein Passwort fest](settings/security.md#password).

## Updates {#updates}

| Version | So kommt das Update |
|---|---|
| Container | Auf dem Server im Ordner mit der `compose.yaml`: `docker compose pull` und dann `docker compose up -d`. Oder der Update-Knopf deines NAS. |
| Windows, macOS, Linux-Installer, einzelne Datei, AppImage | Von selbst, einmal am Tag |
| Flatpak | `flatpak update` oder deine Softwareverwaltung |
| Android | Google Play, F-Droid oder eine neue APK |

Die Desktop-App lädt eine neue Version im Hintergrund herunter und nutzt sie ab dem nächsten Start. Willst du sie sofort, öffne **Einstellungen > Info** und klick auf **Nach Updates suchen** und dann auf **Jetzt aktualisieren**. Ist die neue Version an ihrem Platz, startet ArrowLoop von selbst neu. Willst du die tägliche Suche nicht, schalte auf derselben Seite **Automatisch aktualisieren** aus.

Jede Version von ArrowLoop trägt eine Signatur, und die Desktop-App installiert nur Versionen, die sie haben. Fehlt sie, behält ArrowLoop deine Version und sagt es dir, wenn du auf **Jetzt aktualisieren** klickst. Siehe [Einem Update fehlt die Signatur](troubleshooting.md#unsigned).

Im Container sagt dir **Nach Updates suchen**, ob es eine neue Version gibt. Installieren kannst du sie nicht in ArrowLoop selbst, sondern so, wie es in der Tabelle steht.

## Das einzelne Programm {#binary}

Für einen Server ohne Docker baust du das Programm aus dem Quellcode. Installier dafür Git, Go 1.27 und Node.js 24 und gib dann im Terminal ein:

```bash
git clone https://github.com/junkerderprovinz/arrowloop
cd arrowloop
npm --prefix web ci
npm --prefix web run build
go build ./cmd/arrowloop
./arrowloop web -config ./arrowloop.json
```

Öffne auf demselben Rechner `http://127.0.0.1:8422`. Hat er keinen Bildschirm, starte ArrowLoop mit `-addr 0.0.0.0:8422` und öffne von deinem Computer aus seine IP-Adresse, zum Beispiel `http://192.168.1.10:8422`. Setz dort als Erstes ein [Passwort](settings/security.md#password). Das fertige Programm ist die Datei `arrowloop`. Zum Laufen braucht sie Git, Go und Node.js nicht mehr. Wie du sie als Dienst startest, steht unter [Befehlszeile](reference/cli.md).
