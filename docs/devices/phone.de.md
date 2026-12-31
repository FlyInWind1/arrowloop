# Auf dem Handy

Die Android-App führt die Aufträge auf dem Handy selbst aus. Das meiste funktioniert wie im Browser. Auf dieser Seite steht, was anders ist.

![Die Handy-App: die Übersicht, die Aufträge, von denen einer läuft, und die Vorschau eines Auftrags.](../assets/screenshots/phone-jobs.webp)

**Übersicht**, **Aufträge**, **Konflikte** und **Verlauf** stehen in der Leiste. Das Zahnrad oben öffnet die Einstellungen. Dort findest du auch **Papierkorb**, **Anomalien**, **Ziele** und **Instanzen**. Halt einen Auftrag gedrückt, um ihn in der Liste zu verschieben.

## Aufträge im Hintergrund laufen lassen {#background}

Android legt Apps schlafen. So bleiben deine Aufträge pünktlich:

1. Tipp auf das Zahnrad und dann auf **Allgemein**.
2. Schalte unter **Dieses Telefon** die **Hintergrundaktivität** ein. Das schaltet die Akkuoptimierung für ArrowLoop aus.
3. Gibt es einen Knopf **Hintergrundregeln des Handys**, tipp darauf und erlaub ArrowLoop dort. Handys von Xiaomi, OnePlus, OPPO, vivo, Huawei, Samsung und Asus haben solche Regeln.
4. Schalte auch **Dateizugriff** und **Benachrichtigungen** ein.

Android weckt ArrowLoop etwa alle 15 Minuten. Öfter läuft ein Zeitplan bei geschlossener App also nicht.

![Die Einstellungen auf dem Handy: die Liste, Allgemein mit den Schaltern dieses Telefons und Ziele.](../assets/screenshots/phone-settings.webp)

## Akku sparen {#battery}

Unter **Einstellungen > Synchronisation** in der Karte **Akku und Ladung**:

- **Nur beim Laden**: Automatische Läufe warten auf das Ladegerät.
- **Nicht unter dieser Ladung**: Automatische Läufe warten, solange der Akku unter diesem Prozentwert liegt und das Handy nicht lädt.

Ein Lauf, den du selbst startest, läuft immer.

Die [monatliche Prüfung deiner Dateien](../safety.md#monthly-check) läuft nur, während das Handy lädt und im WLAN ist, egal was hier eingestellt ist.

## Das Netz wählen {#network}

Jeder Auftrag hat eine eigene Regel, in seinem Fenster **Bearbeiten** unter **Übertragung**:

| Einstellung | Was sie tut |
|---|---|
| **Mobile Daten** | Aus: Automatische Läufe warten auf ein WLAN. |
| **Roaming** | Aus: Automatische Läufe warten, solange du im Ausland bist. |
| **WLANs** | **Nur bestimmte**: Automatische Läufe starten nur in den WLANs, die du nennst. Dafür braucht es den Standortzugriff. |

Die Einstellungen erscheinen, wenn eine Seite des Auftrags ein Ziel ist.

## Deine Fotos sichern {#photos}

1. Tipp unter **Aufträge** auf den Plus-Knopf und leg einen Auftrag an.
2. Wähl für die eine Seite `DCIM/Camera` auf dem Handy und für die andere dein NAS oder deine Cloud. Fehlt es in der Auswahl, füg es zuerst über das Zahnrad unter **Ziele** [hinzu](../storage/targets.md).
3. Tipp auf den Pfeil zwischen den beiden Ordnern, bis er zum NAS zeigt. Dann kommt nichts auf das Handy zurück. Lass **Nur kopieren** im Reiter **Was passiert** stehen: Fotos, die du auf dem Handy löschst, bleiben dann auf dem NAS.
4. Wähl im Reiter **Wann** die **Echtzeit**. Dann startet ein neues Foto den Auftrag, auch bei geschlossener App.

Willst du Platz schaffen, nimm im Reiter **Was passiert** stattdessen **Verschieben**. Frei wird der Platz, sobald du den Papierkorb von ArrowLoop auf dem Handy leerst. Mit **Neue Dateien zurückhalten** im Reiter **Gelöschtes** bleiben neue Fotos noch eine Weile auf dem Handy, siehe [Modi](../jobs/modes.md#move).

## Ordner anderer Apps {#apps}

- **Ordner aus einer App hinzufügen** unter **Einstellungen > Allgemein** nimmt Ordner, die andere Apps in der Dateiauswahl von Android anbieten. Sie erscheinen in einem Ziel namens **Apps**.
- Ordner in `Android/data` sperrt Android für andere Apps. ArrowLoop kommt nur auf zwei Wegen hinein: mit Root, wenn dein Handy für vollen Zugriff freigeschaltet ist, oder mit der Zusatz-App Shizuku, dann nur zum Lesen. Beides richtest du dort in der Karte **Root und Shizuku** ein. Danach findest du die Ordner in einem Ziel namens **Android**.

## Die App sperren {#lock}

1. Hat dein Handy noch keine Displaysperre, richte in Android eine ein, zum Beispiel eine PIN.
2. Öffne in ArrowLoop **Einstellungen > Allgemein** und schalte unter **Dieses Telefon** den Schalter **App sperren** ein.
3. Bestätige mit Fingerabdruck, Gesicht oder PIN.

Warst du länger als eine Minute weg, fragt ArrowLoop beim Zurückkommen wieder danach. Deine Aufträge laufen weiter, während die App gesperrt ist.

Unter **Einstellungen > Aussehen** wählst du mit **Anmeldebildschirm** das Bild, das die gesperrte App zeigt. Tipp darauf und blättere mit den Pfeilen, bis dir eins gefällt. ArrowLoop übernimmt es sofort.

## Tasker und MacroDroid {#tasker}

Eine Automatisierungs-App kann einen Auftrag starten, zum Beispiel wenn du nach Hause kommst.

1. Füg in **MacroDroid** die Aktion **Tasker/Locale Plugin** hinzu und wähl ArrowLoop. In **Tasker** fügst du die Aktion **Plugin** hinzu, wählst ArrowLoop und tippst auf den Stift.
2. ArrowLoop zeigt dir, welche App fragt. Ist es die, aus der du kommst, tipp auf einen Auftrag oder auf **Alle Aufträge**. Ab dann darf diese App starten, was du ausgewählt hast.

So sieht es in MacroDroid aus, wenn `Photos` starten soll, sobald das Handy im WLAN „Home“ ist und lädt:

```text
Trigger      Wifi SSID transition: connected to "Home"
Constraints  Power connected
Action       Tasker/Locale Plugin: ArrowLoop, Start Photos
```

So ein Start zählt wie einer von dir, die Regeln für Akku und Netz weiter oben halten ihn also nicht auf. **Alle Aufträge** lässt pausierte Aufträge aus. Ein einzelner Auftrag startet auch, wenn er pausiert ist.

Schalte die **Hintergrundaktivität** ein, sonst verzögert Android den Start vielleicht. Hast du ArrowLoop neu installiert, öffne jede Aktion einmal und wähl den Auftrag noch einmal aus.

Willst du all diesen Apps die Erlaubnis zum Starten wieder nehmen, öffne **Einstellungen > Allgemein** und tipp in der Karte **Dieses Telefon** auf **Erlaubnis zum Starten zurücknehmen**. Die Aktionen starten dann nichts mehr, bis du den Auftrag darin neu auswählst.
