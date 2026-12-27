# CloudDeck

iCloud als eigene App für Windows und Android. Kein Apple-Produkt.

- **Mail, Kalender, Kontakte:** eigene Oberfläche, einmal mit App-Passwort verbunden
- **Fotos, Drive, Notizen, Erinnerungen, Wo ist?, Pages, Numbers, Keynote:** das originale iCloud.com

## Einrichten

1. Auf [account.apple.com](https://account.apple.com) unter „Anmeldung und Sicherheit“ > „App-spezifische Passwörter“ ein Passwort erstellen.
   Am besten je eines für PC und Handy, dann lässt sich ein Gerät einzeln sperren.
2. In CloudDeck auf „Mail“ gehen und Apple Account, iCloud-Mail-Adresse, Name und App-Passwort eintragen.

**Windows:** `CloudDeck-Windows\CloudDeck.exe` starten. `X` schließt nur das Fenster; Beenden per Rechtsklick auf die Wolke neben der Uhr.
`Strg+1` bis `Strg+9` wechselt den Dienst, `F5` lädt neu.

**Android (ab Version 10):** `CloudDeck.apk` aufs Handy kopieren, antippen, Installation aus dieser Quelle erlauben, Benachrichtigungen erlauben.

## Zahl der neuen Mails

- Windows: am Taskleisten-Symbol, an der Wolke neben der Uhr und am Mail-Knopf. Prüfung jede Minute, solange CloudDeck läuft.
- Android: in der Statusleiste und am Mail-Knopf. Geöffnet jede Minute, im Hintergrund frühestens alle 15 Minuten (Vorgabe von Android).
  Ob auch am App-Symbol eine Zahl oder nur ein Punkt steht, hängt vom Hersteller ab.

## Updates (Android)

Beim ersten Start einmal „Dieser Quelle vertrauen“ erlauben. Danach sucht CloudDeck täglich nach neuen Versionen auf GitHub
und installiert sie, während die App geschlossen ist (ab Android 12 meist ohne Nachfrage, sonst per Benachrichtigung).
Sofort prüfen: „Mehr“ > „Nach Updates suchen“.

Neue Version veröffentlichen: in `android/AndroidManifest.xml` `versionCode` und `versionName` erhöhen, bauen und die APK
als `CloudDeck-<versionCode>.apk` an ein neues GitHub-Release hängen.

## Grenzen

- E-Mails werden als reiner Text verfasst; Entwürfe werden nicht gespeichert.
- Bei Serienterminen lassen sich Zeiten, bei Terminen mit Teilnehmern alle Angaben nur auf iCloud.com ändern
  (Symbol mit dem Pfeil oben links).
- Auf iCloud.com bestimmt weiterhin Apple, wann eine neue Anmeldung nötig ist.

## Sicherheit

- Das App-Passwort liegt verschlüsselt auf dem Gerät: Windows-Datenschutz (DPAPI) in `%LOCALAPPDATA%\CloudDeck`, auf Android per Keystore. Es geht nur an Apples Server.
- `%USERPROFILE%\android-build\clouddeck.keystore` und `clouddeck.pass` aufheben: Nur damit lassen sich Updates über die installierte Android-App legen.

## Neu bauen

Windows braucht in `windows/lib` drei Dateien aus dem NuGet-Paket Microsoft.Web.WebView2: `Microsoft.Web.WebView2.Core.dll`,
`Microsoft.Web.WebView2.WinForms.dll` und `WebView2Loader.dll` (x64). Android braucht JDK 21, Build-Tools 35 und Plattform 35
unter `%USERPROFILE%\android-build` in den Ordnern `jdk`, `build-tools` und `platform`.

    powershell -ExecutionPolicy Bypass -File windows\build.ps1
    powershell -ExecutionPolicy Bypass -File android\build.ps1

`ui` enthält die gemeinsame Oberfläche; nach Änderungen beide Skripte ausführen.
