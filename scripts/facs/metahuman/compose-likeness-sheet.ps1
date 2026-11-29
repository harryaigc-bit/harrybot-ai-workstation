<#
  Eye-aligned likeness sheet: reference photo | earlier in-app head | new in-app head | new head over the photo (50%).
  Every image is scaled so the pupils match the reference (pupils at (545,535) and (782,535), IPD 237 px).

  Usage: powershell -NoProfile -File scripts/facs/metahuman/compose-likeness-sheet.ps1 -Old <png> -New <png> -Out <png>
         [-OldPupils 1255,1566,772] [-NewPupils 1255,1566,772]   (left x, right x, y of the pupils in each capture)
#>
param([Parameter(Mandatory = $true)][string]$Old, [Parameter(Mandatory = $true)][string]$New, [Parameter(Mandatory = $true)][string]$Out,
      [double[]]$OldPupils = @(1255, 1566, 772), [double[]]$NewPupils = @(1255, 1566, 772))
Add-Type -AssemblyName System.Drawing
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..\..')
$refPath = Join-Path $root 'docs\m14\facs-photo-reference\asian-neutral-reference-v1.png'
# Crop in reference pixels around the pupil midpoint (663.5, 535): 2.6 IPD wide, 3.2 IPD tall.
$x0 = 663.5 - 1.3 * 237; $y0 = 535 - 1.25 * 237; $cwRef = 2.6 * 237; $chRef = 3.2 * 237
$cw = 480; $ch = [int]($cw * $chRef / $cwRef); $top = 30
function Src($p) { $s = ($p[1] - $p[0]) / 237.0; $cx = ($p[0] + $p[1]) / 2
  New-Object System.Drawing.RectangleF ($cx + ($x0 - 663.5) * $s), ($p[2] + ($y0 - 535) * $s), ($cwRef * $s), ($chRef * $s) }
$imRef = [System.Drawing.Image]::FromFile($refPath); $imOld = [System.Drawing.Image]::FromFile($Old); $imNew = [System.Drawing.Image]::FromFile($New)   # PowerShell names are case-insensitive: keep these apart from $Old/$New
$bmp = New-Object System.Drawing.Bitmap (4 * $cw), ($ch + $top)
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::White); $g.InterpolationMode = 'HighQualityBicubic'
$font = New-Object System.Drawing.Font 'Microsoft YaHei', 12
$cells = @(@($imRef, (Src @(545, 782, 535)), 'Reference photo'), @($imOld, (Src $OldPupils), 'Candidate A (in app)'),
           @($imNew, (Src $NewPupils), 'Round 2 (in app)'), @($imRef, (Src @(545, 782, 535)), 'Round 2 over photo (50%)'))
for ($i = 0; $i -lt 4; $i++) {
  $dst = New-Object System.Drawing.RectangleF ($i * $cw), $top, $cw, $ch
  $g.DrawImage($cells[$i][0], $dst, $cells[$i][1], 'Pixel')
  $g.DrawString($cells[$i][2], $font, [System.Drawing.Brushes]::Black, ($i * $cw + 6), 5)
}
$ia = New-Object System.Drawing.Imaging.ImageAttributes; $cm = New-Object System.Drawing.Imaging.ColorMatrix; $cm.Matrix33 = 0.5; $ia.SetColorMatrix($cm)
$r = Src $NewPupils
$g.DrawImage($imNew, (New-Object System.Drawing.Rectangle (3 * $cw), $top, $cw, $ch), $r.X, $r.Y, $r.Width, $r.Height, 'Pixel', $ia)
$pen = New-Object System.Drawing.Pen ([System.Drawing.Color]::FromArgb(150, 0, 200, 255)), 1
foreach ($k in 0, 0.76, 1.14) { $y = [float]($top + (535 + $k * 237 - $y0) * $ch / $chRef); $g.DrawLine($pen, 0, $y, 4 * $cw, $y) }
$bmp.Save($Out); $g.Dispose(); $imRef.Dispose(); $imOld.Dispose(); $imNew.Dispose()
