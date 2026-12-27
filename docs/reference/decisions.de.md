# Wie ein Lauf entscheidet

Ein Lauf vergleicht drei Dinge: die linke Seite, die rechte Seite und das, worauf sich beide zuletzt geeinigt haben. Hier steht, was er bei einem Auftrag in beide Richtungen daraus macht.

## Was mit einer Datei passiert {#table}

| Links | Rechts | Was der Lauf macht |
|---|---|---|
| unverändert | unverändert | nichts |
| geändert | unverändert | kopiert sie nach rechts |
| unverändert | geändert | kopiert sie nach links |
| gelöscht | unverändert | löscht sie rechts |
| unverändert | gelöscht | löscht sie links |
| geändert | gelöscht | kopiert sie zurück nach rechts |
| gelöscht | geändert | kopiert sie zurück nach links |
| geändert | geändert | [Konflikt](../jobs/conflicts.md): behält beide Fassungen |
| neu | nicht da | kopiert sie nach rechts |
| nicht da | neu | kopiert sie nach links |
| neu | neu, gleicher Inhalt | nichts |
| neu | neu, anderer Inhalt | Konflikt: behält beide Fassungen |
| gelöscht | gelöscht | nichts |

Eine Änderung schlägt eine Löschung. Beispiel: Du löschst `Budget.xlsx` auf dem Laptop, während jemand die Datei auf dem NAS bearbeitet. Der nächste Lauf bringt die bearbeitete Datei zurück auf den Laptop.

Bei einem Konflikt behält die neuere Fassung den Namen. Die ältere bleibt auf beiden Seiten daneben liegen, etwa als `Budget.conflict-left-20260114-093000.xlsx`.

Einseitige Aufträge folgen ihrem [Modus](../jobs/modes.md).

## Umbenannte Dateien {#renames}

Benennst du eine Datei um oder verschiebst sie in einen anderen Ordner, wird sie auf der anderen Seite ebenfalls umbenannt und nicht noch einmal kopiert. ArrowLoop erkennt sie an der MD5-Prüfsumme wieder, einem kurzen Fingerabdruck ihres Inhalts. Den muss der Speicher liefern, auf dem du sie umbenannt hast. Ein Ordner auf dem Rechner, S3 und Google Drive tun das, SMB, FTP und Dropbox nicht. Ohne Prüfsumme wird die Datei unter dem neuen Namen kopiert und die alte gelöscht. Das Ergebnis ist dasselbe und dauert länger.

## Zwei Namen für eine Datei {#names}

- **Akzente und Umlaute**: macOS kann `Müller.txt` anders speichern als Windows und Linux. Für ArrowLoop ist beides dieselbe Datei.
- **Groß- und Kleinschreibung**: Kann eine Seite `Photo.jpg` und `photo.jpg` nicht unterscheiden, gelten beide im ganzen Auftrag als ein Name. Liegen auf der anderen Seite beide Dateien, wird keine abgeglichen, und der Lauf nennt sie. Benenn eine davon um. Siehe [Groß- und Kleinschreibung](../jobs/conflicts.md#case).

## Was nicht mitkommt {#not-carried}

| Was | Was passiert |
|---|---|
| Symbolische Links in einem lokalen Ordner | Der Lauf nennt sie und lässt sie liegen, außer der Auftrag [behält Links](../jobs/files.md#links). |
| Windows-Junctions, Sockets, Pipes und Geräte | Der Lauf nennt sie und lässt sie liegen. |
| Harte Links | Jeder Name kommt als eigene Datei an. |
| Leere Ordner | Sie bleiben zurück, außer **Leere Ordner mitnehmen** ist eingeschaltet. |

S3 und andere Bucket-Speicher haben keine echten Ordner, deshalb kommen leere Ordner dort nie an. Bei S3 kannst du das ändern: Öffne **Einstellungen > Ziele**, klick beim Ziel auf **Bearbeiten** und schalte unter **Weitere Einstellungen** den Schalter **Leere Ordner markieren** ein.
