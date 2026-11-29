param([string]$BeforeDirectory,[string]$AfterDirectory,[string]$OutputPath)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$canvas=New-Object System.Drawing.Bitmap 900,1060
$graphics=[System.Drawing.Graphics]::FromImage($canvas)
$graphics.Clear([System.Drawing.Color]::White)
$font=New-Object System.Drawing.Font 'Microsoft YaHei UI',14
try {
    for($row=0;$row -lt 2;$row++) {
        $angle=if($row -eq 0){-35}else{35}
        $cropX=if($row -eq 0){190}else{735}
        for($column=0;$column -lt 2;$column++) {
            $directory=if($column -eq 0){$BeforeDirectory}else{$AfterDirectory}
            $label=if($column -eq 0){'Before / 修改前'}else{'After / 修改后'}
            $graphics.DrawString($label,$font,[System.Drawing.Brushes]::Black,$column*450+10,$row*530+3)
            $source=[System.Drawing.Image]::FromFile((Join-Path $directory "temple-$angle-surface.png"))
            try {
                $destination=New-Object System.Drawing.Rectangle ($column*450),($row*530+30),450,500
                $crop=New-Object System.Drawing.Rectangle $cropX,280,450,500
                $graphics.DrawImage($source,$destination,$crop,[System.Drawing.GraphicsUnit]::Pixel)
            } finally {$source.Dispose()}
        }
    }
    $canvas.Save($OutputPath,[System.Drawing.Imaging.ImageFormat]::Png)
} finally {$font.Dispose();$graphics.Dispose();$canvas.Dispose()}
