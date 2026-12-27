# Installieren

ArrowLoop läuft auf einem Server, auf einem Computer und auf einem Android-Handy. Eines davon reicht, um Ordner, Netzwerkfreigaben und Clouds abzugleichen.

## Deine Version wählen {#versions}

| Du hast | Nimm | Gut zu wissen |
|---|---|---|
| Ein NAS oder einen Server mit Docker, Unraid oder TrueNAS | [Den Container](installing/docker.md) | Läuft rund um die Uhr, du öffnest ihn im Browser |
| Einen Computer mit Windows, macOS oder Linux | [Die Desktop-App](installing/desktop.md) | Gleicht ab, solange die App läuft |
| Ein Android-Handy | [Die Android-App](installing/android.md) | Gleicht die Fotos und Ordner des Handys ab |
| Einen Server ohne Docker | [Das einzelne Programm](#binary) | Du baust es selbst |

Ein NAS, das die Fotos eines Handys sammelt, braucht zum Beispiel nur die Android-App, mit dem NAS als Ziel. Hast du ArrowLoop auf beiden, kannst du sie [koppeln](devices/pairing.md) und brauchst keine Netzwerkfreigabe.

## Der erste Start {#first-start}

1. Öffne ArrowLoop. Der Container antwortet auf Port 8422, zum Beispiel unter `http://192.168.1.10:8422`.
2. Die Willkommensseite führt dich zu [deinem ersten Auftrag](first-job.md).
3. Hast du eine Sicherung aus einem anderen ArrowLoop, klick stattdessen auf **Einstellungen wiederherstellen**. Siehe [Sicherung](settings/backup.md).

!!! warning "Jeder, der den Container erreicht, kann ihn benutzen"
    Ein Passwort ist freiwillig. Ohne Passwort lass den Port in deinem eigenen Netz, oder [leg eines fest](settings/security.md#password).

## Updates {#updates}

| Version | So kommt das Update |
|---|---|
| Container | So, wie du ihn installiert hast: `docker compose pull` und dann `docker compose up -d`, oder der Update-Knopf deines NAS |
| Windows, macOS, Linux-Installer, einzelne Datei, AppImage | Von selbst, einmal am Tag |
| Flatpak | `flatpak update` oder deine Softwareverwaltung |
| Android | Google Play, F-Droid oder eine neue APK |

Die Desktop-App lädt eine neue Version im Hintergrund herunter und nutzt sie ab dem nächsten Start. Willst du sie sofort, öffne **Einstellungen > Info** und klick auf **Nach Updates suchen** und dann auf **Jetzt aktualisieren**. Ist die neue Version an ihrem Platz, startet ArrowLoop von selbst neu. Mit **Automatisch aktualisieren** auf derselben Seite schaltest du die tägliche Suche aus.

Im Container sagt dir **Nach Updates suchen**, ob es eine neue Version gibt. Installiert wird sie von außen, wie in der Tabelle beschrieben.

## Das einzelne Programm {#binary}

Du brauchst Git, Go 1.27 und Node.js 24.

```bash
git clone https://github.com/junkerderprovinz/arrowloop
cd arrowloop
npm --prefix web ci
npm --prefix web run build
go build ./cmd/arrowloop
./arrowloop web -config ./arrowloop.json
```

Öffne auf demselben Rechner `http://127.0.0.1:8422`. Die Datei läuft, ohne dass du sonst etwas installierst. Wie du sie als Dienst startest, steht unter [Befehlszeile](reference/cli.md).
