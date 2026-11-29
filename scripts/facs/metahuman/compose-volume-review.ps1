param([string]$BeforeDirectory,[string]$AfterDirectory,[string]$OutputPath,[switch]$Surface)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$canvas=New-Object System.Drawing.Bitmap 1312,1260
$graphics=[System.Drawing.Graphics]::FromImage($canvas)
$graphics.Clear([System.Drawing.Color]::White)
$font=New-Object System.Drawing.Font 'Microsoft YaHei UI',14
try {
    for($row=0;$row -lt 2;$row++) {
        $angle=if($row -eq 0){65}else{-35}
        for($column=0;$column -lt 2;$column++) {
            $directory=if($column -eq 0){$BeforeDirectory}else{$AfterDirectory}
            $label=if($column -eq 0){'Before / 修改前'}else{'After / 修改后'}
            $graphics.DrawString($label,$font,[System.Drawing.Brushes]::Black,$column*656+10,$row*630+3)
            $file=if($Surface){if($row -eq 0){'reference-portrait.png'}else{'temple-65-surface.png'}}else{"temple-$angle-clay.png"}
            $source=[System.Drawing.Image]::FromFile((Join-Path $directory $file))
            try {
                $destination=New-Object System.Drawing.Rectangle ($column*656),($row*630+30),656,600
                $graphics.DrawImage($source,$destination)
            } finally {$source.Dispose()}
        }
    }
    $canvas.Save($OutputPath,[System.Drawing.Imaging.ImageFormat]::Png)
} finally {$font.Dispose();$graphics.Dispose();$canvas.Dispose()}
