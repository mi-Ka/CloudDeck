# CloudDeck

iCloud als eigene App für Windows und Android. Kein Apple-Produkt.

- **Mail, Kalender, Kontakte:** eigene Oberfläche, einmal mit App-Passwort verbunden
- **Fotos, Drive, Notizen, Erinnerungen, Wo ist?, Pages, Numbers, Keynote:** das originale iCloud.com
  Wer dort Mail, Kalender oder Kontakte anklickt, landet in der eigenen Oberfläche; eine Mail auf der Startseite, „Neue E-Mail“ und „Neues Ereignis“ öffnen sich dort direkt. Online öffnen sie sich nur über Zahnrad > „Auf iCloud.com öffnen“.
- **Karten (nur Windows):** Apples Karten im Web, ohne Anmeldung. Sie beginnen beim eigenen Standort, wenn du ihn erlaubst; er geht dann an Apple. Der Pfeil auf der Karte springt jederzeit dorthin zurück.
  Android braucht sie nicht: Angetippte Adressen und Karten-Links öffnen dort die Karten-App des Handys, die auch navigiert.

**Android:** Fotos, Drive, Notizen, Erinnerungen, Wo ist?, Pages, Numbers, Keynote und die Startseite sind zunächst ausgeblendet, ebenso „Auf iCloud.com öffnen“.
Apple bietet die Anmeldung per Passcode (Passkey) in Apps nicht an. Wer sich mit Passwort anmeldet, blendet sie über „Mehr“ > „iCloud-Dienste mit Anmeldung“ ein.

## Einrichten

1. Auf [account.apple.com](https://account.apple.com) unter „Anmeldung und Sicherheit“ > „App-spezifische Passwörter“ ein Passwort erstellen.
   Am besten je eines für PC und Handy, dann lässt sich ein Gerät einzeln sperren.
2. In CloudDeck auf „Mail“ gehen und Apple Account, iCloud-Mail-Adresse, Name und App-Passwort eintragen.

**Windows:** `CloudDeck-Windows\CloudDeck.exe` starten. `X` schließt nur das Fenster; Beenden per Rechtsklick auf die Wolke neben der Uhr.
`Strg+1` bis `Strg+9` wechselt den Dienst, `F5` lädt neu.

**Android (ab Version 10):** `CloudDeck.apk` aufs Handy kopieren, antippen, Installation aus dieser Quelle erlauben, Benachrichtigungen erlauben.

## Neue Mails

- **Meldung mit Absender, Betreff und Textanfang:** ein- und ausschalten unter Zahnrad > „Einstellungen“ > „Mitteilungen“. Antippen öffnet die Mail.
  - Android: CloudDeck hält eine Verbindung zu Apples Mailserver offen und meldet neue Mails meist sofort, sonst etwa jede Minute.
    Beendet Android die App im Hintergrund, sieht sie etwa alle 10 Minuten nach. Unter „Mitteilungen“ steht, wann zuletzt geprüft wurde.
    Dort gibt es auch eine Testmeldung und ein Protokoll zur Fehlersuche. Es enthält nur Ablauf und Anzahl, keine Mails, und bleibt auf dem Gerät, bis du es selbst kopierst.
    Gemeldet wird jede Mail nur einmal, wenn sie eintrifft. Android verlangt für die Verbindung einen Dauerhinweis;
    er lässt sich unter „Mitteilungen“ ausblenden, die Meldungen kommen trotzdem.
    Beim ersten Öffnen „im Hintergrund laufen“ erlauben, sonst kommen Meldungen bei ausgeschaltetem Bildschirm später.
  - Windows: Prüfung jede Minute, solange CloudDeck läuft.
- **Zahl** unter Windows: am Taskleisten-Symbol, an der Wolke neben der Uhr und am Mail-Knopf. Prüfung jede Minute, solange CloudDeck läuft.
- **Zahl** unter Android: ungelesene Mails am Mail-Knopf in der App. Unter „Mitteilungen“ lässt sie sich zusätzlich dauerhaft in der Statusleiste anzeigen.
  Am App-Symbol stehen bei Samsung möglichst alle ungelesenen Mails, sonst zählen dort die sichtbaren Meldungen; ob dort eine Zahl oder nur ein Punkt steht, hängt vom Hersteller ab.

## Updates (Android)

Beim ersten Start einmal „Dieser Quelle vertrauen“ erlauben. Danach sucht CloudDeck täglich nach neuen Versionen auf GitHub
und installiert sie, während die App geschlossen ist (ab Android 12 meist ohne Nachfrage, sonst per Benachrichtigung).
Sofort prüfen: „Mehr“ > „Nach Updates suchen“.

Neue Version veröffentlichen: in `android/AndroidManifest.xml` `versionCode` und `versionName` erhöhen, bauen und die APK
als `CloudDeck-<versionCode>.apk` an ein neues GitHub-Release hängen.

## Bedienung

- **Mehrere auswählen:** Windows mit `Strg` oder `Umschalt` und Klick, `Strg+A` für alle geladenen. Handy und Tablet über „Auswählen“.
- **Menü:** Rechtsklick, auf Handy und Tablet lange drücken.
- **Wischen (Handy und Tablet):** nach links für „Löschen“, „Markieren“ und „Mehr“, nach rechts für „Gelesen“ oder „Ungelesen“.
  Ganz durchziehen löscht oder markiert sofort. Lange drücken zeigt eine Vorschau der Mail mit Menü.
- **Aktualisieren (Handy und Tablet):** Mail-Liste am oberen Ende nach unten ziehen, bis der Ladekreis voll ist. Am PC über das Zahnrad.
- **Bilder in Mails** laden automatisch; abschalten unter Zahnrad > „Einstellungen“ > „Ansicht“. Absender können dadurch erkennen, dass du
  ihre Mail geöffnet hast. Im Spam-Ordner bleiben Bilder blockiert.
- **Verschieben:** Mails mit der Maus auf einen Ordner ziehen oder „Bewegen“ wählen. Einzelne Termine lassen sich auf einen anderen Tag oder eine andere Uhrzeit ziehen.
- **Tasten in der Mail-Liste:** Pfeile blättern, `Entf` bewegt in den Papierkorb, `Esc` hebt die Auswahl auf.
- **Neuer Termin:** Doppelklick in den Kalender, auf Handy und Tablet lange auf eine freie Stelle drücken oder `+`.
  Als Ort schlägt CloudDeck zuletzt benutzte Orte und Adressen aus den Kontakten vor.
- **Termine kopieren:** Rechtsklick oder langes Drücken auf den Termin, dann „Ausschneiden“, „Kopieren“ oder „Duplizieren“;
  auf einer freien Stelle „Einsetzen“. Kopien enthalten nie Teilnehmer, damit niemand eine Einladung bekommt.
- **Karten:** Orte in Terminen und Adressen in Kontakten antippen. Erst dann geht der Ort an den Kartendienst. Ohne API-Schlüssel und ohne Anmeldung.
- **Mails filtern:** Der Filterknopf schaltet den zuletzt gewählten Filter ein und aus. „Gefiltert nach“ antippen, um ihn zu ändern.
- **Kategorien, VIP, Markiert:** links unter dem Eingang. Rechtsklick oder langes Drücken auf eine Mail macht den Absender zum VIP
  oder ordnet ihn fest einer Kategorie zu. „Markiert“ zeigt Mails aus allen Ordnern außer Spam und Papierkorb.
- **Jahresansicht:** Tage mit Terminen sind eingefärbt. Klick zeigt die Termine, Doppelklick öffnet den Tag. Auf dem Handy öffnet Antippen den Monat.
- **Blättern:** Mausrad im Monat und Jahr, waagerecht (oder Umschalt + Mausrad) in Tag und Woche, auf Handy und Tablet wischen. Der kleine Monatskalender steht in der Seitenleiste.
- **Termin kürzen oder verlängern (PC):** in Tag und Woche am oberen oder unteren Rand ziehen. Serien und Termine mit Teilnehmern sind davon ausgenommen.
- **Termine suchen:** Lupe oben rechts, sucht in Titel, Ort und Notizen aller eingeblendeten Kalender.
- **Tasten im Kalender:** Strg+1 bis 4 = Tag, Woche, Monat, Jahr; Strg+T = heute; Strg+Umschalt+T = Gehe zu Datum; Strg+F = Suche; Strg+N = neuer Termin; Pfeile blättern.
- **Feiertage** in Deutschland berechnet die App selbst; regionale sind gekennzeichnet. Kalenderwochen und Jahresfarben lassen sich im Zahnrad-Menü umschalten.
- **Geburtstage im Kalender** kommen aus den Kontakten, auch ohne Jahreszahl. Links lassen sie sich ausblenden.
- **Zahnrad:** Aktualisieren, Einstellungen, Kategorien ausblenden, Papierkorb und Spam leeren.
- **Spaltenbreite:** am Rand der Spalte ziehen; Doppelklick stellt die alte Breite wieder her.
- **Entwürfe:** werden beim Schreiben automatisch unter „Entwürfe“ gesichert (mit Anhängen über 3 MB nur beim Schließen).
- **Ordner und Kontaktlisten:** `+` neben der Überschrift; Umbenennen von Ordnern per Rechtsklick.

## Grenzen

- Apple gibt Kategorien und VIP-Liste nicht an andere Apps weiter. CloudDeck sortiert deshalb nach eigenen Regeln;
  das Ergebnis kann von iCloud.com abweichen. VIP und Zuordnungen gelten nur auf dem jeweiligen Gerät.
- Bei Serienterminen lassen sich Zeiten, bei Terminen mit Teilnehmern alle Angaben nur auf iCloud.com ändern
  (Zahnrad > „Auf iCloud.com öffnen“).
- Nur auf iCloud.com: Erinnerungen, Mail-Regeln, Einladungen, Wegzeit und Anhänge im Kalender, Kontaktfotos ändern.
- Der Filter „Nur E-Mails mit Anhängen“ erkennt Anhänge am Aufbau der Mail und kann einzelne übersehen.
- Auf iCloud.com bestimmt weiterhin Apple, wann eine neue Anmeldung nötig ist. Unter Windows merkt sich CloudDeck die Anmeldung auch ohne „Angemeldet bleiben“ (etwa per Passcode) über das Beenden hinaus, verschlüsselt mit dem Windows-Konto. „Abmelden und lokale Daten löschen“ entfernt sie.

## Sicherheit

- Das App-Passwort liegt verschlüsselt auf dem Gerät: Windows-Datenschutz (DPAPI) in `%LOCALAPPDATA%\CloudDeck`, auf Android per Keystore. Es geht nur an Apples Server.
- Damit Ansichten sofort erscheinen, merkt sich CloudDeck auf dem Gerät Kontakte, Termine und die ersten 40 Zeilen des Eingangs (Absender, Betreff, Textanfang).
  Sie liegen genauso verschlüsselt wie das App-Passwort (Windows: `%LOCALAPPDATA%\CloudDeck\stand`). „Konto trennen“ löscht sie.
- `%USERPROFILE%\android-build\clouddeck.keystore` und `clouddeck.pass` aufheben: Nur damit lassen sich Updates über die installierte Android-App legen.

## Neu bauen

Windows braucht in `windows/lib` drei Dateien aus dem NuGet-Paket Microsoft.Web.WebView2: `Microsoft.Web.WebView2.Core.dll`,
`Microsoft.Web.WebView2.WinForms.dll` und `WebView2Loader.dll` (x64). Android braucht JDK 21, Build-Tools 35 und Plattform 35
unter `%USERPROFILE%\android-build` in den Ordnern `jdk`, `build-tools` und `platform`.

    powershell -ExecutionPolicy Bypass -File windows\build.ps1
    powershell -ExecutionPolicy Bypass -File android\build.ps1

`ui` enthält die gemeinsame Oberfläche; nach Änderungen beide Skripte ausführen.
