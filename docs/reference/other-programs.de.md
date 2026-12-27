# Andere Programme

Ein Skript oder ein Dateimanager kann Aufträge anlegen, und ein Dashboard kann zeigen, wie es deinen Aufträgen geht. Jedes davon meldet sich mit einem Token an.

## Ein anderes Programm Aufträge anlegen lassen {#jobs}

Das geht im Container und mit dem Befehl `arrowloop`, zum Beispiel für [CannonCommander](https://github.com/junkerderprovinz/cannoncommander).

1. Erzeug ein langes zufälliges Token, zum Beispiel mit `openssl rand -hex 32`.
2. Setz es als Variable `ARROWLOOP_API_TOKEN` und starte ArrowLoop neu.
3. Trag dasselbe Token im anderen Programm ein.

Ein Skript schickt das Token im Header `X-ArrowLoop-Token`. In den Beispielen auf dieser Seite steht es in der Variable `TOKEN`:

```bash
curl -X POST http://nas.local:8422/api/jobs \
  -H 'Content-Type: application/json' \
  -H "X-ArrowLoop-Token: $TOKEN" \
  -d '{"name":"Music to backup","left":"/data/Music","right":"/data/Backup/Music","direction":"leftToRight","schedule":"0 3 * * *"}'
```

Der Auftrag nimmt dieselben [Felder](job-file.md#fields) wie in der Auftragsdatei. `state` kannst du weglassen. Die Sicherheitsbremsen sind aus, wenn du sie nicht mitschickst, und `before` und `after` werden verworfen.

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

Homepage, Homarr und ähnliche Dashboards lesen zwei Adressen:

| Adresse | Was sie liefert |
|---|---|
| `/api/fortress/v1/status` | Aufträge, die dich brauchen, aktuelle Läufe und die nächsten Läufe |
| `/api/fortress/v1/log` | Ein Eintrag je Lauf, der älteste zuerst |

```bash
curl -H "Authorization: Bearer $TOKEN" http://nas.local:8422/api/fortress/v1/status
```

Hat ArrowLoop kein Passwort, brauchen beide Adressen kein Token. Das Log kommt seitenweise mit `?after=CURSOR&limit=50`, und `?lang=de` legt die Sprache fest.

## Das Bandbreitenlimit per Skript ändern {#speed}

Mit einem Token für **Alles** setzt du so Upload und Download, bis ArrowLoop neu startet oder du das Limit in den Einstellungen änderst:

```bash
curl -X POST http://nas.local:8422/api/bwlimit \
  -H "Authorization: Bearer $TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"rate":"1M:512k"}'
```
