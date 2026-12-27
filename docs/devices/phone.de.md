# Auf dem Handy

Die Android-App führt die Aufträge auf dem Handy selbst aus. Das meiste funktioniert wie im Browser. Auf dieser Seite steht, was anders ist.

![Die Handy-App: die Übersicht, die Aufträge, von denen einer läuft, und die Vorschau eines Auftrags.](../assets/screenshots/phone-jobs.webp)

**Übersicht**, **Aufträge**, **Konflikte** und **Verlauf** stehen in der Leiste. Das Zahnrad oben öffnet die Einstellungen mit **Papierkorb**, **Anomalien** und **Ziele**. Halt einen Auftrag gedrückt, um ihn in der Liste zu verschieben.

## Aufträge im Hintergrund laufen lassen {#background}

Android legt Apps schlafen. Zwei Schalter halten deine Aufträge pünktlich:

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
2. Wähl für die eine Seite `DCIM/Camera` auf dem Handy und für die andere dein NAS oder deine Cloud.
3. Stell die Richtung zum NAS hin ein, dann kommt nichts auf das Handy zurück.
4. Wähl im Reiter **Wann** die **Echtzeit**. Dann startet ein neues Foto den Auftrag, auch bei geschlossener App.

Willst du Platz schaffen, nimm **Verschieben** und halt neue Fotos eine Weile zurück, siehe [Modi](../jobs/modes.md#move).

## Ordner anderer Apps {#apps}

- **Ordner aus einer App hinzufügen** unter **Einstellungen > Allgemein** nimmt Ordner, die andere Apps in der Dateiauswahl von Android anbieten. Sie erscheinen in einem Ziel namens **Apps**.
- Ordner in `Android/data` brauchen Root oder Shizuku. Beides richtest du in der Karte **Root und Shizuku** ein. Danach findest du die Ordner in einem Ziel namens **Android**. Mit Shizuku kann ArrowLoop sie nur lesen.

## Tasker und MacroDroid {#tasker}

Eine Automatisierungs-App kann einen Auftrag starten, zum Beispiel wenn du nach Hause kommst.

1. Füg in **MacroDroid** die Aktion **Tasker/Locale Plugin** hinzu und wähl ArrowLoop. In **Tasker** fügst du die Aktion **Plugin** hinzu, wählst ArrowLoop und tippst auf den Stift.
2. Tipp auf einen Auftrag oder auf **Alle Aufträge**.

```text
Trigger      Wifi SSID transition: connected to "Home"
Constraints  Power connected
Action       Tasker/Locale Plugin: ArrowLoop, Start Photos
```

So ein Start zählt wie einer von dir, die Regeln für Akku und Netz weiter oben halten ihn also nicht auf. **Alle Aufträge** lässt pausierte Aufträge aus. Ein einzelner Auftrag startet auch, wenn er pausiert ist.

Schalte die **Hintergrundaktivität** ein, sonst verzögert Android den Start vielleicht. Hast du ArrowLoop neu installiert, öffne jede Aktion einmal und wähl den Auftrag noch einmal aus.
