# Andere Programme

Ein Skript oder ein Dateimanager kann Aufträge anlegen, und ein Dashboard kann zeigen, wie es deinen Aufträgen geht.

## Ein anderes Programm Aufträge anlegen lassen {#jobs}

Ein anderes Programm wie [CannonCommander](https://github.com/junkerderprovinz/cannoncommander) kann Aufträge anlegen, wenn ArrowLoop als Container oder als [einzelnes Programm](../installing.md#binary) läuft. Mit der Desktop-App geht es nicht.

1. Erzeug ein langes zufälliges Token, zum Beispiel mit `openssl rand -hex 32`.
2. Gib es ArrowLoop als Umgebungsvariable `ARROWLOOP_API_TOKEN` und starte neu:
    - Compose: unter `environment:` die Zeile `ARROWLOOP_API_TOKEN: "dein-token"`, dann `docker compose up -d`
    - Unraid: das Feld in der erweiterten Ansicht der Vorlage
    - Einzelnes Programm: vorher im Terminal `export ARROWLOOP_API_TOKEN=dein-token`
3. Trag dasselbe Token im anderen Programm ein.

Ein Skript schickt das Token im Header `X-ArrowLoop-Token`. Die Beispiele hier sind für ein Terminal unter Linux oder macOS. Leg das Token vorher mit `TOKEN=dein-token` ab und ersetz `nas.local` durch die Adresse deines ArrowLoop:

```bash
curl -X POST http://nas.local:8422/api/jobs \
  -H 'Content-Type: application/json' \
  -H "X-ArrowLoop-Token: $TOKEN" \
  -d '{"name":"Music to backup","left":"/data/Music","right":"/data/Backup/Music","direction":"leftToRight","schedule":"0 3 * * *"}'
```

Der Auftrag nimmt dieselben [Felder](job-file.md#fields) wie in der Auftragsdatei. `state` kannst du weglassen. Die Sicherheitsbremsen sind aus, wenn du sie nicht mitschickst, und `before` und `after` werden verworfen.

Jede Seite ist ein Ordner oder ein Ziel, das du in ArrowLoop gespeichert hast. Den Einstellungsordner von ArrowLoop und einen Server, der mit seinen Angaben direkt in der Seite steht, nimmt es mit diesem Token nicht an.

| Antwort | Bedeutung |
|---|---|
| `201` | Der Auftrag ist gespeichert. |
| `400` | Der Auftrag hat einen Fehler. Die Antwort sagt, welchen. |
| `401` | Das Token ist falsch oder öffnet diese Adresse nicht. |
| `409` | Einen Auftrag mit diesem Namen gibt es schon. Er bleibt, wie er ist. |

!!! warning
    Dieses Token kann nur die Auftragsliste lesen und Aufträge anlegen. Ein so angelegter Auftrag kann trotzdem Dateien löschen, zum Beispiel mit `"mode": "mirror"`. Bewahr es so sicher auf wie ein Passwort.

## Ein API-Token erstellen {#token}

Für alles andere erstellst du ein Token in ArrowLoop.

1. Öffne **Einstellungen > Sicherheit** und geh zu **API-Tokens**.
2. Klick auf **Token erstellen** und gib ihm einen Namen.
3. Wähl die **Rechte**: **Status und Log** für ein Dashboard, **Alles** für die ganze API.
4. Wähl unter **Gültig für**, wie lange es gilt, und klick auf **Erstellen**.
5. Kopier das Token. ArrowLoop zeigt es nur einmal.

Schick es als `Authorization: Bearer <token>`. **Widerrufen** beendet es.

## Den Status auf einem Dashboard zeigen {#status}

Homepage, Homarr und ähnliche Dashboards können zwei Adressen lesen. Häng sie an die deines ArrowLoop an, wie im Beispiel unter der Tabelle:

| Adresse | Was sie liefert |
|---|---|
| `/api/fortress/v1/status` | Aufträge, die dich brauchen, aktuelle Läufe und die nächsten Läufe |
| `/api/fortress/v1/log` | Ein Eintrag je Lauf, der älteste zuerst |

```bash
curl -H "Authorization: Bearer $TOKEN" http://nas.local:8422/api/fortress/v1/status
```

Den Header brauchst du nur, wenn ArrowLoop ein Passwort hat. In `TOKEN` steht dann ein [API-Token](#token) und nicht das `ARROWLOOP_API_TOKEN` von oben.

Das Log kommt in Seiten mit 50 Einträgen, mit `?limit=200` sind es bis zu 200. Am Ende steht unter `next` ein Wert, etwa `120.4`. Mit `?after=120.4` bekommst du die Einträge danach. `?lang=de` legt die Sprache fest.

## Das Bandbreitenlimit per Skript ändern {#speed}

Dafür brauchst du ein Token für **Alles**. Die erste Zahl ist der Upload, die zweite der Download. `1M` ist ein Megabyte pro Sekunde, `512k` die Hälfte davon. Das Limit gilt, bis ArrowLoop neu startet, du es in den Einstellungen änderst oder dort ein Tagesplan umschaltet:

```bash
curl -X POST http://nas.local:8422/api/bwlimit \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"rate":"1M:512k"}'
```
