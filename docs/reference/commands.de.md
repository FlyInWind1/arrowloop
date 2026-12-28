# Befehle vor und nach einem Lauf

Ein Auftrag kann einen Befehl ausführen, bevor er startet, und einen weiteren, wenn er fertig ist. So sicherst du zum Beispiel eine Datenbank vorher in eine Datei, hältst einen Dienst an oder bindest ein Laufwerk ein.

## Einen Befehl hinzufügen {#add}

Befehle lassen sich nur in die [Auftragsdatei](job-file.md#edit) schreiben. Die Oberfläche zeigt sie im Reiter **Wann** des Auftrags und lässt sie, wie sie sind.

1. Beende ArrowLoop und öffne `arrowloop.json`. Mit einem Passwort ist die Datei verschlüsselt: Hol dir dann vor dem Beenden die [lesbare Kopie](job-file.md#readable).
2. Trag beim Auftrag `before`, `after` oder beides ein:

    ```json
    {
      "name": "Database",
      "left": "/srv/dump",
      "right": "nas:backup/dump",
      "state": "state/database.db",
      "before": "pg_dump -U app app > /srv/dump/app.sql",
      "after": "/usr/local/bin/report.sh"
    }
    ```

3. Starte ArrowLoop.

Im Beispiel speichert `before` eine PostgreSQL-Datenbank in den Ordner, den der Auftrag kopiert.

!!! warning
    Ein Befehl läuft mit allen Rechten, die ArrowLoop hat. Lass niemand anderen in `arrowloop.json` schreiben.

## Was wann passiert {#when}

| | `before` | `after` |
|---|---|---|
| Läuft | bevor die beiden Seiten verglichen werden | nach jedem Lauf, ob gut oder schlecht |
| Wenn er fehlschlägt | startet der Lauf nicht | zählt der Lauf als fehlgeschlagen |
| Zeitlimit | 15 Minuten | 15 Minuten |

Der Lauf zeigt die letzten Zeilen, die ein fehlgeschlagener Befehl ausgegeben hat. Befehle laufen über `sh -c`, unter Windows über `cmd /C`. Im Container laufen sie innerhalb des Containers. Dort gibt es nur die Grundwerkzeuge von Debian, also kein `pg_dump` und kein `docker`. Das Beispiel oben gilt für ArrowLoop als einzelnes Programm auf dem Server.

Unter Windows folgt ein Befehl mit mehreren Zeilen den Regeln einer `.cmd`-Datei. Eine Variable für `for` schreibst du deshalb `%%i`. In der Auftragsdatei steht jeder `\` doppelt, etwa `D:\\Tools\\fertig.cmd`.

## Was ein Befehl weiß {#variables}

ArrowLoop gibt dem Befehl Angaben zum Lauf in Variablen mit. Wo der Name des Auftrags stehen soll, schreibst du `$ARROWLOOP_JOB`, unter Windows `%ARROWLOOP_JOB%`.

| Variable | Was drinsteht |
|---|---|
| `ARROWLOOP_JOB` | Der Name des Auftrags |
| `ARROWLOOP_LEFT`, `ARROWLOOP_RIGHT` | Die beiden Seiten |
| `ARROWLOOP_RESULT` | `ok`, `failed` oder `stopped` |
| `ARROWLOOP_ERROR` | Warum der Lauf fehlgeschlagen ist |
| `ARROWLOOP_COPIED`, `ARROWLOOP_MOVED`, `ARROWLOOP_DELETED` | Anzahl der Dateien |
| `ARROWLOOP_CONFLICTS`, `ARROWLOOP_SKIPPED` | Konflikte und zurückgestellte Dateien |

`before` kennt nur `ARROWLOOP_JOB`, `ARROWLOOP_LEFT` und `ARROWLOOP_RIGHT`.

Unter Windows gehört ein Ordner in Anführungszeichen, also `"%ARROWLOOP_LEFT%"`. Ohne sie bricht der Befehl ab, wenn im Ordnernamen ein `&` steht, in einem Block wie `if ... ( ... )` auch bei einer `)`. In `ARROWLOOP_JOB` und `ARROWLOOP_ERROR` ersetzt ArrowLoop Zeichen wie `&`, `|` und `%` durch `_`. Runde Klammern in `ARROWLOOP_ERROR` werden zu eckigen.

## Gut zu wissen {#limits}

- Ein Auftrag, den du in der Oberfläche duplizierst, beginnt ohne Befehle.
- Importierst du selbst eine Einstellungsdatei, behält jeder Auftrag, den es auf diesem Rechner schon gibt, die Befehle, die hier bei ihm stehen. Aus der Datei kommt kein Befehl mit.
- Spielt eine andere App wie BombVault eine Sicherung zurück, kommen die Befehle mit, solange dieses ArrowLoop die Sicherung erstellt hat und sein Einstellungsordner noch derselbe ist. Nach einer Neuinstallation oder bei der Sicherung eines anderen Geräts bleiben sie weg, und ein Auftrag, der welche hatte, kommt pausiert zurück.
