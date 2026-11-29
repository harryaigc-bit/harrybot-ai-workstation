param([string]$ReviewRoot='docs/m14/facs-anatomy-refactor-20261106')
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
foreach($au in @('au25','au26','au27')) {
    $canvas=New-Object System.Drawing.Bitmap 1750,1320
    $g=[System.Drawing.Graphics]::FromImage($canvas)
    $font=New-Object System.Drawing.Font 'Arial',12
    $g.Clear([System.Drawing.Color]::White)
    try {
        $values=@(0,25,50,75,100)
        for($column=0;$column -lt 5;$column++) {
            for($row=0;$row -lt 4;$row++) {
                $angle=if($row % 2 -eq 0){0}else{65}
                $mode=if($row -lt 2){'surface'}else{'clay'}
                $label="$($au.ToUpper()) $($values[$column])% | $angle deg | $mode"
                $g.DrawString($label,$font,[System.Drawing.Brushes]::Black,$column*350+5,$row*330+5)
                $source=[System.Drawing.Image]::FromFile((Join-Path $ReviewRoot "$au-$($values[$column])-$angle-$mode.png"))
                try {
                    $dest=New-Object System.Drawing.Rectangle ($column*350),($row*330+30),350,292
                    $crop=if($angle -eq 0){New-Object System.Drawing.Rectangle 365,650,600,500}else{New-Object System.Drawing.Rectangle 420,650,600,500}
                    $g.DrawImage($source,$dest,$crop,[System.Drawing.GraphicsUnit]::Pixel)
                } finally {$source.Dispose()}
            }
        }
        $canvas.Save((Join-Path (Resolve-Path $ReviewRoot) "$au-contact-sheet.png"),[System.Drawing.Imaging.ImageFormat]::Png)
    } finally {$font.Dispose();$g.Dispose();$canvas.Dispose()}
}
