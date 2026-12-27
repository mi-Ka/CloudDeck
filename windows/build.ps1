param([switch]$Test, [string]$OutDir)
# Baut CloudDeck.exe mit dem in Windows enthaltenen C#-Compiler. Kein SDK noetig.
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$lib = Join-Path $here 'lib'
$out = if ($OutDir) { $OutDir } else { Join-Path (Split-Path $here) "CloudDeck-Windows" }
$ico = Join-Path $here 'app.ico'
New-Item -ItemType Directory -Force $out | Out-Null

if (-not (Test-Path $ico)) {
    Add-Type -AssemblyName System.Drawing
    $images = foreach ($n in 16, 24, 32, 48, 256) {
        $bmp = New-Object Drawing.Bitmap $n, $n
        $g = [Drawing.Graphics]::FromImage($bmp)
        $g.SmoothingMode = 'AntiAlias'
        $g.ScaleTransform($n / 108, $n / 108)
        $p = New-Object Drawing.Drawing2D.GraphicsPath
        foreach ($a in @(2, 2, 180), @(58, 2, 270), @(58, 58, 0), @(2, 58, 90)) { $p.AddArc($a[0], $a[1], 48, 48, $a[2], 90) }
        $p.CloseFigure()
        $blue = New-Object Drawing.SolidBrush ([Drawing.Color]::FromArgb(0, 98, 204))
        $g.FillPath($blue, $p)
        $w = [Drawing.Brushes]::White
        $g.FillEllipse($w, 20, 46, 32, 32); $g.FillEllipse($w, 34, 28, 40, 40)
        $g.FillEllipse($w, 60, 44, 34, 34); $g.FillRectangle($w, 36, 54, 41, 24)
        $g.Dispose()
        $ms = New-Object IO.MemoryStream
        $bmp.Save($ms, [Drawing.Imaging.ImageFormat]::Png)
        $bmp.Dispose()
        [pscustomobject]@{ Size = $n; Data = $ms.ToArray() }
    }
    $fs = [IO.File]::Create($ico)
    $bw = New-Object IO.BinaryWriter $fs
    $bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]$images.Count)
    $offset = 6 + 16 * $images.Count
    foreach ($i in $images) {
        $b = [byte]($i.Size % 256)
        $bw.Write($b); $bw.Write($b); $bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]32)
        $bw.Write([uint32]$i.Data.Length); $bw.Write([uint32]$offset)
        $offset += $i.Data.Length
    }
    foreach ($i in $images) { $bw.Write([byte[]]$i.Data) }
    $bw.Dispose()
}

& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ `
    "/out:$out\CloudDeck.exe" "/win32icon:$ico" "/win32manifest:$here\app.manifest" `
    /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll `
    "/r:$lib\Microsoft.Web.WebView2.Core.dll" "/r:$lib\Microsoft.Web.WebView2.WinForms.dll" $(if ($Test) { "/define:TEST" }) `
    /r:System.Security.dll /r:System.Web.Extensions.dll "$here\CloudDeck.cs" "$here\Net.cs" "$here\Bridge.cs" "$here\Preview.cs" "$here\Session.cs"
if ($LASTEXITCODE) { throw "Kompilieren fehlgeschlagen ($LASTEXITCODE)" }
Copy-Item "$lib\*.dll" $out -Force
New-Item -ItemType Directory -Force "$out\ui" | Out-Null
Copy-Item "$(Split-Path $here)\ui\*" "$out\ui" -Force
Copy-Item "$here\app.config" "$out\CloudDeck.exe.config" -Force
"Fertig: $out\CloudDeck.exe"
