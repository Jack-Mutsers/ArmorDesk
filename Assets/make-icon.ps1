# Generates ArmorDesk.ico (16-256 px) next to this script.
Add-Type -AssemblyName System.Drawing
$sizes = 16, 24, 32, 48, 64, 128, 256
$pngs = @()
foreach ($s in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap $s, $s
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = 'AntiAlias'
    $g.Clear([System.Drawing.Color]::Transparent)
    $k = $s / 256.0
    function RR($x, $y, $w, $h, $r) {
        $p = New-Object System.Drawing.Drawing2D.GraphicsPath
        $d = [Math]::Max(1, $r * 2)
        $p.AddArc($x, $y, $d, $d, 180, 90); $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
        $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90); $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
        $p.CloseFigure(); return $p
    }
    # Dark rounded tile backdrop
    $bg = New-Object System.Drawing.Drawing2D.LinearGradientBrush (New-Object System.Drawing.PointF 0, 0), (New-Object System.Drawing.PointF 0, $s), ([System.Drawing.Color]::FromArgb(42, 58, 72)), ([System.Drawing.Color]::FromArgb(23, 33, 43))
    $g.FillPath($bg, (RR (8 * $k) (8 * $k) (240 * $k) (240 * $k) (52 * $k)))
    # Chest plate in gold with a rising bar cut-out
    $gold = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(217, 164, 65))
    $pts = @(56,60, 104,60, 128,82, 152,60, 200,60, 208,112, 184,128, 180,200, 128,216, 76,200, 72,128, 48,112)
    $poly = for ($n = 0; $n -lt $pts.Count; $n += 2) { New-Object System.Drawing.PointF ($pts[$n] * $k), ($pts[$n + 1] * $k) }
    $g.FillPolygon($gold, [System.Drawing.PointF[]]$poly)
    $dark = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(23, 33, 43))
    $g.FillRectangle($dark, 94 * $k, 150 * $k, 16 * $k, 34 * $k)
    $g.FillRectangle($dark, 120 * $k, 128 * $k, 16 * $k, 56 * $k)
    $g.FillRectangle($dark, 146 * $k, 106 * $k, 16 * $k, 78 * $k)
    $g.Dispose()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
    $pngs += , $ms.ToArray()
    $bmp.Dispose()
}
$out = New-Object System.IO.MemoryStream
$w = New-Object System.IO.BinaryWriter $out
$w.Write([UInt16]0); $w.Write([UInt16]1); $w.Write([UInt16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
    $s = $sizes[$i]; $b = if ($s -ge 256) { 0 } else { $s }
    $w.Write([byte]$b); $w.Write([byte]$b); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([UInt16]1); $w.Write([UInt16]32); $w.Write([UInt32]$pngs[$i].Length); $w.Write([UInt32]$offset)
    $offset += $pngs[$i].Length
}
foreach ($p in $pngs) { $w.Write($p) }
[System.IO.File]::WriteAllBytes((Join-Path $PSScriptRoot 'ArmorDesk.ico'), $out.ToArray())
Write-Host "Wrote ArmorDesk.ico"
