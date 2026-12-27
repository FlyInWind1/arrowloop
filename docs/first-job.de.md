# Dein erster Auftrag

Ein Auftrag hält zwei Ordner gleich. Dieses Beispiel kopiert jede Nacht einen Ordner Photos von deinem Computer auf ein NAS.

Du brauchst die Adresse deines NAS (hier `nas.local`), den Namen eines freigegebenen Ordners darauf (hier `backup`) und deinen Benutzernamen samt Passwort dort. ArrowLoop muss auf deinem Computer [installiert](installing.md) und geöffnet sein. Läuft es stattdessen auf dem NAS, sieht es die Ordner deines Computers erst, wenn du [die beiden koppelst](devices/pairing.md).

![Die Willkommensseite mit ihren drei Schritten: Ziel hinzufügen oder Ordner wählen, Auftrag anlegen, Vorschau ansehen.](assets/screenshots/welcome.webp)

## Das NAS als Ziel hinzufügen {#target}

Überspring diesen Schritt, wenn beide Ordner auf dem Rechner liegen, auf dem ArrowLoop läuft.

1. Klick auf der Willkommensseite auf **Ziel hinzufügen oder Ordner wählen**.
2. Klick auf **Server** und dann auf **SMB**. So heißt die Netzwerkfreigabe, die fast jedes NAS anbietet.
3. Gib einen Namen wie `NAS` ein, bei **Server** die Adresse deines NAS, und füll **Benutzername** und **Passwort** aus.
4. Klick auf **Verbindung testen**. Steht dort **Verbunden**, klick auf **Speichern**.

Für eine Cloud oder eine andere Art von Speicher siehe [Ziele](storage/targets.md).

## Den Auftrag anlegen {#create}

1. Öffne **Aufträge** und klick auf **Auftrag anlegen**.
2. Klick auf der linken Seite auf das Ordnersymbol, geh zu deinem Ordner Photos und klick auf **Diesen Ordner nehmen**. Läuft ArrowLoop als Docker-Container auf einem Server oder NAS, siehst du hier unter `/data` die Ordner dieses Geräts und nicht die deines Computers.
3. Mach auf der rechten Seite dasselbe: Wähl **NAS**, dann `backup` und dann den Ordner für die Kopien. **Neuer Ordner** legt einen an.
4. Klick auf den Pfeil zwischen den beiden Seiten, bis dort **Nur nach rechts** steht.
5. Lass unter **Was passiert** die Auswahl auf **Nur kopieren**. Damit wird auf dem NAS nie etwas gelöscht.
6. Oben links steht der Name des Auftrags: Photos, wie der Ordner. Willst du einen anderen, klick darauf und überschreib ihn.
7. Klick auf **Speichern**.

![Das Auftragsfenster mit dem Ordner Photos links, dem NAS rechts und dem Pfeil, der auf das NAS zeigt.](assets/screenshots/job-window.webp)

Was du sonst noch wählen kannst, steht in [Richtung und Modus](jobs/modes.md).

## Die Vorschau ansehen {#preview}

1. Klick auf der Seite **Aufträge** beim Auftrag auf **Mehr > Vorschau**.
2. Lies, was kopiert würde. Bis hierhin hat sich nichts bewegt.
3. Klick auf das Häkchen vor einer Datei, die du diesmal auslassen willst.

![Die Vorschau eines Auftrags: jede Datei mit ihren beiden Seiten und der Knopf, der den Lauf startet.](assets/screenshots/preview.webp)

## Den Lauf starten {#run}

Klick auf den Knopf mit der Anzahl der Dateien, zum Beispiel **240 von 240 ausführen**. Der Auftrag zeigt seinen Fortschritt, und nach dem Lauf steht jede Datei im **Verlauf**.

## Jede Nacht laufen lassen {#schedule}

1. Klick beim Auftrag auf **Mehr > Bearbeiten** und öffne den Reiter **Wann**.
2. Wähl neben **Läuft** die Option **Täglich** und stell **Um** auf 03:00.
3. Klick auf **Speichern**.

Um diese Zeit muss ArrowLoop laufen. Auf einem Computer lässt du es am besten [mit dem System starten](installing/desktop.md#autostart). Mehr Möglichkeiten stehen unter [Zeitplan](jobs/schedule.md).
