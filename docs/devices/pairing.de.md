# Geräte koppeln

Gekoppelte ArrowLoops sehen gegenseitig ihre Aufträge und können Ordner miteinander abgleichen, ohne Server oder Cloud dazwischen. Das geht mit dem Container, der Desktop-App und der Handy-App.

!!! warning "Gekoppelte Geräte vertrauen einander"
    Ein gekoppeltes Gerät kann die ganze Oberfläche der anderen öffnen und dort fast alles ändern. Kopple nur Geräte, die dir gehören.

## Zwei Geräte koppeln {#words}

1. Öffne auf dem ersten Gerät **Einstellungen > Kopplung** und klick auf **Phrase erstellen**. Es erscheinen zwölf Wörter.
2. Öffne auf dem anderen Gerät dieselbe Seite, klick auf **Phrase eingeben** und füg die Wörter ein.
3. Klick auf **Koppeln**. Die Geräte finden sich in ein paar Sekunden.

Ist das andere Gerät ein Handy, musst du die Wörter nicht abtippen. Scann den QR-Code neben den Wörtern mit der Kamera des Handys und kopier den Text, der erscheint. Öffne dann in ArrowLoop **Einstellungen > Kopplung**, tipp auf **Phrase eingeben**, füg ihn ein und tipp auf **Koppeln**.

![Die Seite Kopplung: drei Schritte, die alles erklären, und darunter Phrase erstellen und Phrase eingeben.](../assets/screenshots/pairing.webp)

![Das Fenster mit den zwölf Wörtern und dem QR-Code.](../assets/screenshots/pairing-words.webp)

Jedes weitere Gerät kommt mit denselben Wörtern dazu. **Phrase zeigen** zeigt sie noch einmal.

!!! warning
    Wer die zwölf Wörter hat, kommt in deine Gruppe. Bewahr sie so sicher auf wie ein Passwort. Läuft ArrowLoop auf einem Server oder NAS, [setz dort ein Passwort](../settings/security.md#password). Sonst kann jeder die Wörter lesen, der die Seite öffnet.

Zeigt ein Gerät **Noch nicht erreicht**, prüf beide Uhren. Sie dürfen höchstens zwei Minuten auseinanderliegen.

## Mit einem Ordner auf einem anderen Gerät abgleichen {#share}

Beispiel: Der Laptop sichert `Documents` auf den Desktop-Rechner.

1. Öffne auf dem Desktop-Rechner **Einstellungen > Ziele** und klick auf **Ordner freigeben**.
2. Füll **Name** aus, wähl den **Ordner** und den **Zugriff**:

    | Zugriff | Was die anderen dürfen |
    |---|---|
    | **Nur lesen** | Dateien aus dem Ordner kopieren. |
    | **Lesen und schreiben** | Darin auch Dateien anlegen, ändern und löschen. |

3. Öffne auf dem Laptop **Einstellungen > Ziele**, klick auf **Server**, denn dort stehen auch die gekoppelten Geräte, und dann auf **Gekoppeltes Gerät**.
4. Wähl das Gerät, dann unter **Freigegebener Ordner** den Ordner, und klick auf **Speichern**.
5. Leg einen Auftrag an, mit `Documents` auf der einen Seite und diesem Ziel auf der anderen.

Ist das andere Gerät aus, schlägt der Lauf fehl und sagt das auch. Der nächste Lauf, der es erreicht, holt alles nach.

**Entfernen** beim freigegebenen Ordner beendet den Zugriff sofort. Die Dateien darin bleiben.

!!! note
    So ein Auftrag läuft auch nach Zeitplan, solange ArrowLoop auf beiden Geräten läuft. Der Browser darf dabei geschlossen sein. Über die [Befehlszeile](../reference/cli.md) läuft er nicht.

## Zwischen zwei Orten abgleichen {#relay}

Gekoppelte Geräte finden sich im Internet über ein Relay, einen Server, der Nachrichten zwischen ihnen weiterreicht. Einrichten musst du nichts: ParleyPort, das kostenlose Relay des Projekts, ist von Anfang an eingeschaltet.

Dateien nehmen den ersten Weg, der klappt:

1. direkt im selben Netz,
2. direkt zwischen den beiden Orten über eine verschlüsselte Verbindung, die ArrowLoop selbst aufbaut (Yggdrasil),
3. über das Relay.

ParleyPort überträgt bis zu 5 MB/s und 2 GB am Tag für alle deine Geräte zusammen. Dateien, die direkt gehen, zählen nicht mit.

Zwischen deinen Geräten ist alles verschlüsselt. Das Relay kann nichts davon lesen. Es sieht, für welches Gerät eine Nachricht ist, ihre Größe und Uhrzeit und die IP-Adressen.

Bei einem Server oder NAS ohne ArrowLoop bringst du beide Enden in ein privates Netz, zum Beispiel mit Tailscale, NetBird oder WireGuard. Dann [fügst du den Server](../storage/targets.md) mit seiner Adresse in diesem Netz hinzu. Du kannst auch das [eingebaute VPN](../storage/vpn.md) nehmen.

## Ein eigenes Relay nutzen {#own-relay}

Dein eigenes Relay hat kein Limit. Du wählst es in der Karte **Relay** unter **Einstellungen > Kopplung**:

| Auswahl | Was du brauchst |
|---|---|
| **ParleyPort** | Nichts. |
| **Selbstgehostet** | Ein ParleyPort auf deinem Server, von außen erreichbar. Gib seine Adresse einmal ein, die anderen Geräte übernehmen sie. |
| **Diese Instanz** | Ein ArrowLoop-Server, der von außen erreichbar ist. Die anderen wechseln von selbst dorthin. |

**Infos & Einrichtung** in der Karte zeigt die Schritte, den Docker-Befehl und was du prüfen kannst, wenn das Relay nicht antwortet.

## Ein Gerät entfernen {#remove}

Öffne **Einstellungen > Kopplung** und klick in der Karte **Instanzen** neben dem Gerät auf **Entfernen**. Es verliert auf jedem Gerät den Zugang und vergisst die Wörter. Deine Dateien bleiben.

Wer die Wörter noch kennt, kann wieder beitreten. Ist ein Gerät verloren gegangen oder gestohlen worden, klick auf allen anderen auf **Gruppe verlassen**, erstell eine neue Phrase und kopple sie noch einmal.

Mit **Gruppe verlassen** nimmst du auch das Gerät, an dem du sitzt, aus der Gruppe.

## Andere Apps in deiner Festung {#fortress}

BombVault, KnightLoader und andere Apps derselben Familie können sich mit ArrowLoop eine Phrase teilen. Zusammen sind sie deine Festung. Eine andere App, die deine zwölf Wörter hat, gehört dazu.

- **Andere Apps der Festung zeigen** listet sie auf, mit einem Schalter je Berechtigung: Aufträge sehen und starten, einen Auftrag anlegen, eine Sicherung holen und so weiter.
- Am Anfang ist alles erlaubt, außer eine Sicherung zurückzuspielen. Das ersetzt deine Einstellungen, deshalb schaltest du es selbst ein.
- Eine andere App der Festung kann auch die ganze Oberfläche von ArrowLoop öffnen, sogar von außerhalb deines Netzes. Ohne Passwort ist sie sofort drin. Willst du das nicht, [setz ein Passwort](../settings/security.md#password).
- Hat ArrowLoop ein Passwort, sind die Sicherungen damit verschlüsselt, die andere Apps holen.
- Nach einer Neuinstallation kann eine App wie BombVault deine Einstellungen zurückspielen. Tritt der Festung wieder bei, schalte für diese App **Eine Sicherung zurückspielen** ein und starte es dann dort. Ist die Sicherung verschlüsselt, steht in ArrowLoop in der **Übersicht**, dass sie angekommen ist. Klick dort auf **Einstellungen wiederherstellen** und gib das ArrowLoop-Passwort ein, das beim Erstellen der Sicherung galt. Bis dahin ändert sich nichts. Das X löscht die Sicherung nur in ArrowLoop, die andere App behält ihre Kopie.
- **Festung beitreten** erscheint, solange ArrowLoop nicht gekoppelt ist. Gib dort die zwölf Wörter ein, die dir eine App der Festung zeigt. Ist ArrowLoop schon gekoppelt, klick vorher auf **Gruppe verlassen**.
- **Festung verlassen** nimmt ArrowLoop heraus. Deine Kopplung bleibt, außer du bist über **Festung beitreten** hineingekommen.

Das alles findest du in der Karte **Festung** unter **Einstellungen > Kopplung**, auf dem Handy unter **Einstellungen > Anbindungen**.
