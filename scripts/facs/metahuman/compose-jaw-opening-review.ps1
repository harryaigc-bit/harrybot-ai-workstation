param([string]$ReviewRoot,[string]$OutputPath,[string]$Prefix='mh-jaw-wide-installed-final')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$canvas=New-Object System.Drawing.Bitmap 1500,560
$g=[System.Drawing.Graphics]::FromImage($canvas)
$font=New-Object System.Drawing.Font 'Microsoft YaHei UI',12
$g.Clear([System.Drawing.Color]::White)
try {
    $values=@(0,25,50,75,100)
    for($column=0;$column -lt $values.Count;$column++) {
        $directory=Join-Path $ReviewRoot "$Prefix-$($values[$column])"
        for($row=0;$row -lt 2;$row++) {
            $name=if($row -eq 0){'temple-0-surface.png'}else{'temple-65-clay.png'}
            $label=if($row -eq 0){"AU26 $($values[$column])% / front"}else{"AU26 $($values[$column])% / 65 deg clay"}
            $g.DrawString($label,$font,[System.Drawing.Brushes]::Black,$column*300+5,$row*280+2)
            $source=[System.Drawing.Image]::FromFile((Join-Path $directory $name))
            try {
                $dest=New-Object System.Drawing.Rectangle ($column*300),($row*280+30),300,250
                $crop=if($row -eq 0){New-Object System.Drawing.Rectangle 400,700,540,450}else{New-Object System.Drawing.Rectangle 370,650,600,500}
                $g.DrawImage($source,$dest,$crop,[System.Drawing.GraphicsUnit]::Pixel)
            } finally {$source.Dispose()}
        }
    }
    $canvas.Save($OutputPath,[System.Drawing.Imaging.ImageFormat]::Png)
} finally {$font.Dispose();$g.Dispose();$canvas.Dispose()}
