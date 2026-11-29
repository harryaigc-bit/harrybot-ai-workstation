<#
  Assemble a labelled comparison sheet (rows = facial states, columns = sources) for head review.
  Read-only on its inputs. A missing image renders as an explicit "PENDING / MISSING" cell, never silently.

  Spec (JSON): {
    "title": "...", "cellWidth": 520, "cellHeight": 560,
    "rows": [ { "label": "Neutral front",
                "cells": [ { "label": "Reference", "path": "relative/or/absolute.png", "crop": [x, y, w, h] } ] } ]
  }
  Relative paths resolve against the spec file's directory. "crop" is optional, in source pixels.

  Usage: powershell -NoProfile -File scripts/facs/compose-head-comparison.ps1 -Spec <spec.json> -Out <sheet.png>
#>
param(
  [Parameter(Mandatory = $true)][string]$Spec,
  [Parameter(Mandatory = $true)][string]$Out
)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$specPath = (Resolve-Path $Spec).Path
$specDir = Split-Path $specPath -Parent
$config = Get-Content $specPath -Raw -Encoding UTF8 | ConvertFrom-Json
$cellW = if ($config.cellWidth) { [int]$config.cellWidth } else { 520 }
$cellH = if ($config.cellHeight) { [int]$config.cellHeight } else { 560 }
$labelW = 170; $headerH = 64; $captionH = 30; $pad = 8
$columns = [int](@($config.rows) | ForEach-Object { @($_.cells).Count } | Measure-Object -Maximum).Maximum
[int]$sheetW = $labelW + $columns * ($cellW + $pad) + $pad
[int]$sheetH = $headerH + @($config.rows).Count * ($cellH + $captionH + $pad) + $pad

$sheet = New-Object System.Drawing.Bitmap $sheetW, $sheetH
$g = [System.Drawing.Graphics]::FromImage($sheet)
$g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'AntiAlias'; $g.TextRenderingHint = 'AntiAliasGridFit'
$g.Clear([System.Drawing.Color]::FromArgb(245, 245, 245))
$titleFont = New-Object System.Drawing.Font 'Segoe UI', 18, ([System.Drawing.FontStyle]::Bold)
$labelFont = New-Object System.Drawing.Font 'Segoe UI', 12, ([System.Drawing.FontStyle]::Bold)
$captionFont = New-Object System.Drawing.Font 'Segoe UI', 10
$ink = [System.Drawing.Brushes]::Black
$muted = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(110, 110, 110))
$g.DrawString([string]$config.title, $titleFont, $ink, 12, 16)

$missing = @()
$y = $headerH
foreach ($row in $config.rows) {
  $g.DrawString([string]$row.label, $labelFont, $ink, (New-Object System.Drawing.RectangleF 10, ($y + $cellH / 2 - 20), ($labelW - 16), 60))
  $x = $labelW
  foreach ($cell in @($row.cells)) {
    $frame = New-Object System.Drawing.Rectangle $x, $y, $cellW, $cellH
    $g.FillRectangle((New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(133, 133, 133))), $frame)
    $path = [string]$cell.path
    if ($path -and -not [System.IO.Path]::IsPathRooted($path)) { $path = Join-Path $specDir $path }
    if ($path -and (Test-Path -LiteralPath $path)) {
      $img = [System.Drawing.Image]::FromFile((Resolve-Path -LiteralPath $path).Path)
      try {
        $src = if ($cell.crop) { New-Object System.Drawing.Rectangle ([int]$cell.crop[0]), ([int]$cell.crop[1]), ([int]$cell.crop[2]), ([int]$cell.crop[3]) } else { New-Object System.Drawing.Rectangle 0, 0, $img.Width, $img.Height }
        $scale = [Math]::Min($cellW / $src.Width, $cellH / $src.Height)
        $dw = [int]($src.Width * $scale); $dh = [int]($src.Height * $scale)
        $dest = New-Object System.Drawing.Rectangle ($x + [int](($cellW - $dw) / 2)), ($y + [int](($cellH - $dh) / 2)), $dw, $dh
        $g.DrawImage($img, $dest, $src, [System.Drawing.GraphicsUnit]::Pixel)
      } finally { $img.Dispose() }
    } else {
      # An empty path marks a deliberately empty cell (e.g. no reference exists for that state).
      if ($path) { $missing += "$($row.label) / $($cell.label)" }
      $format = New-Object System.Drawing.StringFormat; $format.Alignment = 'Center'; $format.LineAlignment = 'Center'
      $note = if ($path) { "MISSING`n$([System.IO.Path]::GetFileName($path))" } else { 'N/A' }
      $g.DrawString($note, $labelFont, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF $x, $y, $cellW, $cellH), $format)
    }
    $g.DrawString([string]$cell.label, $captionFont, $muted, $x, ($y + $cellH + 6))
    $x += $cellW + $pad
  }
  $y += $cellH + $captionH + $pad
}

$outPath = [System.IO.Path]::GetFullPath($Out)
New-Item -ItemType Directory -Force -Path (Split-Path $outPath -Parent) | Out-Null
$sheet.Save($outPath, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $sheet.Dispose()
Write-Output "Wrote $outPath"
if ($missing.Count -gt 0) { Write-Output ("Missing or pending cells: " + ($missing -join '; ')) }
