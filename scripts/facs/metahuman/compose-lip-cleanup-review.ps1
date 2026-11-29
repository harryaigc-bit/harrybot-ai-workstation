param([string]$Before='docs/m14/facs-anatomy-refactor-20261106', [string]$After='docs/m14/facs-lip-cleanup-20261106')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$canvas=New-Object Drawing.Bitmap 1600,760
$g=[Drawing.Graphics]::FromImage($canvas)
$font=New-Object Drawing.Font 'Arial',12
$g.Clear([Drawing.Color]::White)
$cases=@(@(0,0,'clay'),@(0,65,'clay'),@(100,0,'surface'),@(100,65,'surface'))
try {
  for($row=0;$row -lt 2;$row++) {
    $folder=if($row -eq 0){$Before}else{$After}
    $label=if($row -eq 0){'Before'}else{'After'}
    for($col=0;$col -lt 4;$col++) {
      $value,$angle,$mode=$cases[$col]
      $g.DrawString("$label | AU25 $value% | $angle deg | $mode",$font,[Drawing.Brushes]::Black,$col*400+5,$row*380+5)
      $im=[Drawing.Image]::FromFile((Join-Path (Resolve-Path $folder) "au25-$value-$angle-$mode.png"))
      try {
        $dest=New-Object Drawing.Rectangle ($col*400),($row*380+30),400,333
        $crop=if($angle -eq 0){New-Object Drawing.Rectangle 365,650,600,500}else{New-Object Drawing.Rectangle 420,650,600,500}
        $g.DrawImage($im,$dest,$crop,[Drawing.GraphicsUnit]::Pixel)
      } finally {$im.Dispose()}
    }
  }
  $canvas.Save((Join-Path (Resolve-Path $After) 'before-after.png'),[Drawing.Imaging.ImageFormat]::Png)
} finally {$font.Dispose();$g.Dispose();$canvas.Dispose()}
