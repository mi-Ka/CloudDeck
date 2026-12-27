# Baut CloudDeck.apk direkt mit JDK + Android-Build-Tools (ohne Gradle / Android Studio).
# Erwartet unter $Tools: jdk\, build-tools\, platform\ (jeweils der entpackte Paketinhalt).
param([string]$Tools = "$env:USERPROFILE\android-build")
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$env:JAVA_HOME = "$Tools\jdk"
$env:PATH = "$Tools\jdk\bin;$env:PATH"
$bt = "$Tools\build-tools"; $jar = "$Tools\platform\android.jar"
$work = Join-Path ([IO.Path]::GetTempPath()) "clouddeck-$PID"
New-Item -ItemType Directory -Force "$work\gen", "$work\classes", "$work\dex" | Out-Null

function Invoke-Tool([string]$exe, [string[]]$arguments) {
    & $exe @arguments
    if ($LASTEXITCODE) { throw "$exe fehlgeschlagen ($LASTEXITCODE)" }
}
try {
    Invoke-Tool "$bt\aapt2.exe" @('compile', '--dir', "$here\res", '-o', "$work\res.zip")
    Invoke-Tool "$bt\aapt2.exe" @('link', '-I', $jar, '-A', "$(Split-Path $here)\ui", '--manifest', "$here\AndroidManifest.xml", '--java', "$work\gen", '-o', "$work\app.apk", "$work\res.zip")
    $src = @(Get-ChildItem "$here\src", "$work\gen" -Recurse -Filter *.java | ForEach-Object FullName)
    Invoke-Tool 'javac' (@('-encoding', 'UTF-8', '-source', '11', '-target', '11', '-nowarn', '-Xlint:-options', '-cp', $jar, '-d', "$work\classes") + $src)
    $classes = @(Get-ChildItem "$work\classes" -Recurse -Filter *.class | ForEach-Object FullName)
    Invoke-Tool "$bt\d8.bat" (@('--release', '--min-api', '29', '--lib', $jar, '--output', "$work\dex") + $classes)
    Invoke-Tool 'jar' @('uf', "$work\app.apk", '-C', "$work\dex", 'classes.dex')
    Invoke-Tool "$bt\zipalign.exe" @('-f', '-p', '4', "$work\app.apk", "$work\aligned.apk")

    # Der Schluessel liegt ausserhalb von Dropbox. Fuer Updates auf dem Handy muss er erhalten bleiben.
    $ks = "$Tools\clouddeck.keystore"; $pw = "$Tools\clouddeck.pass"
    if (-not (Test-Path $ks)) {
        [IO.File]::WriteAllText($pw, [guid]::NewGuid().ToString('N'))
        Invoke-Tool 'keytool' @('-genkeypair', '-keystore', $ks, '-storepass:file', $pw, '-alias', 'clouddeck', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '10000', '-dname', 'CN=CloudDeck')
    }
    $apk = Join-Path (Split-Path $here) 'CloudDeck.apk'
    Invoke-Tool "$bt\apksigner.bat" @('sign', '--ks', $ks, '--ks-pass', "file:$pw", '--v4-signing-enabled', 'false', '--out', $apk, "$work\aligned.apk")
    Invoke-Tool "$bt\apksigner.bat" @('verify', '--verbose', $apk)
    "Fertig: $apk"
} finally {
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
