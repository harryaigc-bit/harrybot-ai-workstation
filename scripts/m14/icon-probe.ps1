# Reads the icon Windows really shows for an executable, a shortcut or a live window, saves it as a PNG and
# prints a JSON summary (turquoise centre, dark-blue body, transparent corner, centring of the artwork).
#   icon-probe.ps1 -Path <exe|lnk> -Out <png>
#   icon-probe.ps1 -Hwnd <window handle> -Out <png>      (what the taskbar / Alt+Tab show for that window)
param(
  [string]$Path,
  [long]$Hwnd = 0,
  [Parameter(Mandatory = $true)][string]$Out,
  [int]$Size = 0
)
Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class IconWin {
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll", EntryPoint = "GetClassLongPtr")] public static extern IntPtr GetClassLongPtr(IntPtr h, int index);
  [DllImport("shell32.dll", CharSet = CharSet.Unicode)] public static extern uint ExtractIconEx(string file, int index, IntPtr[] large, IntPtr[] small, uint count);
  [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr h);
}
"@

$icon = $null
if ($Hwnd -ne 0) {
  $handle = [IconWin]::SendMessage([IntPtr]$Hwnd, 0x7F, [IntPtr]1, [IntPtr]::Zero) # WM_GETICON, ICON_BIG
  if ($handle -eq [IntPtr]::Zero) { $handle = [IconWin]::SendMessage([IntPtr]$Hwnd, 0x7F, [IntPtr]2, [IntPtr]::Zero) }
  if ($handle -eq [IntPtr]::Zero) { $handle = [IconWin]::GetClassLongPtr([IntPtr]$Hwnd, -14) }
  if ($handle -eq [IntPtr]::Zero) { throw 'the window has no icon' }
  $icon = [System.Drawing.Icon]::FromHandle($handle)
} else {
  $target = $Path
  if ($Path.EndsWith('.lnk')) {
    $link = (New-Object -ComObject WScript.Shell).CreateShortcut($Path)
    $target = $link.IconLocation.Split(',')[0]
  }
  $icon = [System.Drawing.Icon]::ExtractAssociatedIcon($target)
}
$bitmap = $icon.ToBitmap()
$bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png)
$w = $bitmap.Width; $h = $bitmap.Height
$centre = $bitmap.GetPixel([int]($w / 2), [int]($h / 2))
$corner = $bitmap.GetPixel(0, 0)
$minX = $w; $maxX = -1; $minY = $h; $maxY = -1; $blue = 0; $teal = 0
for ($y = 0; $y -lt $h; $y++) {
  for ($x = 0; $x -lt $w; $x++) {
    $p = $bitmap.GetPixel($x, $y)
    if ($p.A -gt 128) {
      if ($x -lt $minX) { $minX = $x }; if ($x -gt $maxX) { $maxX = $x }
      if ($y -lt $minY) { $minY = $y }; if ($y -gt $maxY) { $maxY = $y }
      if ($p.R -lt 50 -and $p.G -lt 90 -and $p.B -gt 60 -and $p.B -lt 140) { $blue++ }
      if ($p.R -lt 70 -and $p.G -gt 120 -and $p.B -gt 120) { $teal++ }
    }
  }
}
[pscustomobject]@{
  width = $w; height = $h
  centre = @($centre.R, $centre.G, $centre.B, $centre.A)
  corner = @($corner.R, $corner.G, $corner.B, $corner.A)
  darkBluePixels = $blue; turquoisePixels = $teal
  marginLeft = $minX; marginRight = ($w - 1 - $maxX); marginTop = $minY; marginBottom = ($h - 1 - $maxY)
} | ConvertTo-Json -Compress
