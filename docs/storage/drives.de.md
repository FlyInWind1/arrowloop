# Datenträger

Melde eine USB-Festplatte an, dann findet ein Auftrag sie wieder, auch wenn sie unter einem anderen Laufwerksbuchstaben zurückkommt.

![Die Karte Datenträger: jeder angemeldete Datenträger mit seinem Namen und ob er angeschlossen ist.](../assets/screenshots/drives.webp)

## Einen Datenträger anmelden {#register}

1. Steck den Datenträger an das Gerät an, auf dem ArrowLoop läuft, und öffne **Einstellungen > Ziele**.
2. Klick auf **Datenträger anmelden**.
3. Wähl ihn unter **Wo er gerade liegt**, prüf das Feld **Name** und klick auf **Speichern**.
4. Wähl den Datenträger in einem Auftrag unter **Ordner wählen** und dann einen Ordner darauf, zum Beispiel `Music`.

ArrowLoop legt eine kleine Kennungsdatei auf den Datenträger.

Nur wenn du Aufträge [als Datei](../reference/job-file.md#fields) schreibst: Klick in der Zeile des Datenträgers auf **Auftragspfad kopieren**. Füg das Kopierte als eine Seite des Auftrags ein und häng den Ordner an, zum Beispiel `"right": "volume:<id>/Music"`. Statt `<id>` steht dort die Kennung deines Datenträgers.

## Wenn der Datenträger fehlt {#missing}

Der Auftrag wartet. Hat er seinen Termin verpasst, läuft er innerhalb einer Minute, nachdem du den Datenträger angesteckt hast.

## Einen Datenträger entfernen {#remove}

**Löschen** nimmt den Datenträger von der Liste und entfernt die Kennungsdatei. Deine Dateien bleiben, aber Aufträge, die den Datenträger nutzen, finden ihn dann nicht mehr.
