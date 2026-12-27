# Datenträger

Melde eine USB-Festplatte an, dann findet ein Auftrag sie wieder, auch wenn sie unter einem anderen Laufwerksbuchstaben zurückkommt.

![Die Karte Datenträger: jeder angemeldete Datenträger mit seinem Namen und ob er angeschlossen ist.](../assets/screenshots/drives.webp)

## Einen Datenträger anmelden {#register}

1. Steck den Datenträger an und öffne **Einstellungen > Ziele**.
2. Klick auf **Datenträger anmelden**.
3. Wähl ihn unter **Wo er gerade liegt**, prüf das Feld **Name** und klick auf **Speichern**.
4. Wähl den Datenträger in einem Auftrag unter **Ordner wählen** und dann einen Ordner darauf, zum Beispiel `Music`.

ArrowLoop legt eine kleine Kennungsdatei auf den Datenträger.

## Wenn der Datenträger fehlt {#missing}

Der Auftrag wartet. Hat er seinen Termin verpasst, läuft er innerhalb einer Minute, nachdem du den Datenträger angesteckt hast.

## Einen Datenträger entfernen {#remove}

**Löschen** nimmt den Datenträger von der Liste und entfernt die Kennungsdatei. Deine Dateien bleiben, aber Aufträge, die den Datenträger nutzen, finden ihn dann nicht mehr.

In der Auftragsdatei: `"right": "volume:<id>/Music"`. Den Anfang davon bekommst du mit **Auftragspfad kopieren** in der Zeile des Datenträgers. Siehe [Auftragsdatei](../reference/job-file.md#fields).
