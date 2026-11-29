$ErrorActionPreference = 'Stop'
$repo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../..'))
$manifestPath = Join-Path $repo 'docs/m14/facs-reference-fit-20261105/cleanup-20261105-manifest.json'
$manifest = Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json
if ($manifest.status -ne 'planned') { throw 'Cleanup manifest is not in planned state.' }
if (Get-Process blender,electron -ErrorAction SilentlyContinue) { throw 'Close test processes before staging.' }
$destination = [IO.Path]::GetFullPath((Join-Path $repo '.tmp/m14/facs-cleanup-pending-20261105'))
if (Test-Path -LiteralPath $destination) { throw 'Destination already exists.' }
$assetRoot = [IO.Path]::GetFullPath($manifest.assetRoot)
$tmpRoot = [IO.Path]::GetFullPath($manifest.tmpRoot)
if ($assetRoot -ne 'D:\hairuibo-3d-assets\facs-head\metahuman-multiview' -or
    $tmpRoot -ne [IO.Path]::GetFullPath((Join-Path $repo '.tmp/m14'))) { throw 'Unexpected scope.' }
$protected = @(
    (Join-Path $repo 'apps/desktop/resources/facs-head/CF01_FACS_ART_HEAD_Production.glb'),
    (Join-Path $repo 'docs/m14/facs-photo-reference/asian-neutral-reference-v1.png'),
    'D:\hairuibo-3d-assets\facs-head\metahuman-v1\20261104-r2\MH_FacsHead_A_hair.blend'
)
foreach ($revision in $manifest.retainedRevisionDirectories) {
    $protected += @(Get-ChildItem -LiteralPath (Join-Path $assetRoot $revision) -Recurse -File |
        Where-Object { $_.Extension -in @('.blend','.glb') } | Select-Object -ExpandProperty FullName)
}
$hashes = @($protected | ForEach-Object { Get-FileHash -LiteralPath $_ -Algorithm SHA256 } | Select-Object Path,Hash)
$moves = @()
foreach ($entry in $manifest.files) {
    $source = [IO.Path]::GetFullPath($entry.path)
    if ($source.StartsWith($assetRoot+'\', [StringComparison]::OrdinalIgnoreCase)) {
        $relative = Join-Path 'model-revisions' $source.Substring($assetRoot.Length+1)
    } elseif ($source.StartsWith($tmpRoot+'\', [StringComparison]::OrdinalIgnoreCase)) {
        $relative = Join-Path 'old-test-models' $source.Substring($tmpRoot.Length+1)
    } else { throw "Out-of-scope source: $source" }
    $item = Get-Item -LiteralPath $source
    if ($item.PSIsContainer -or $item.Length -ne $entry.bytes) { throw "Changed file: $source" }
    $moves += [pscustomobject]@{ source=$source; target=[IO.Path]::GetFullPath((Join-Path $destination $relative)); bytes=$item.Length }
}
$profileRoot = [IO.Path]::GetFullPath((Join-Path $tmpRoot 'electron-runtime'))
foreach ($entry in $manifest.profiles) {
    $source = [IO.Path]::GetFullPath($entry)
    if ([IO.Path]::GetDirectoryName($source) -ne $profileRoot -or [IO.Path]::GetFileName($source) -notlike 'facs-audit-*') {
        throw "Invalid profile: $source"
    }
    $moves += [pscustomobject]@{ source=$source; target=[IO.Path]::GetFullPath((Join-Path $destination ('isolated-profiles/'+[IO.Path]::GetFileName($source)))); bytes=$null }
}
# Validate every resolved source and target, including ancestors, before moving.
foreach ($move in $moves) {
    if (-not $move.target.StartsWith($destination+'\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Target escape.' }
    $item = Get-Item -LiteralPath $move.source
    $cursor = $item
    while ($null -ne $cursor) {
        if ($cursor.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Reparse point: $($cursor.FullName)" }
        $cursor = $cursor.Parent
    }
    if ($item.PSIsContainer -and @(Get-ChildItem -LiteralPath $item.FullName -Recurse -Attributes ReparsePoint).Count) {
        throw 'Nested reparse point.'
    }
}
$manifest | Add-Member protectedHashes $hashes
$manifest | Add-Member stagingDirectory $destination
$manifest | Add-Member moves $moves
$manifest.status = 'staging'
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $manifestPath
foreach ($move in $moves) {
    New-Item -ItemType Directory -Force -Path ([IO.Path]::GetDirectoryName($move.target)) | Out-Null
    Move-Item -LiteralPath $move.source -Destination $move.target
}
foreach ($hash in $hashes) {
    if ((Get-FileHash -LiteralPath $hash.Path -Algorithm SHA256).Hash -ne $hash.Hash) { throw "Protected artifact changed: $($hash.Path)" }
}
foreach ($move in $moves) {
    if ((Test-Path -LiteralPath $move.source) -or -not (Test-Path -LiteralPath $move.target)) { throw 'Incomplete staging.' }
}
$manifest.status = 'staged-awaiting-user-deletion'
$manifest | Add-Member stagedAt (Get-Date).ToString('o')
$manifest | Add-Member freeBytesAfterStaging (Get-PSDrive D).Free
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $manifestPath
[pscustomobject]@{status=$manifest.status;directory=$destination;modelFiles=$manifest.files.Count;profiles=$manifest.profiles.Count;GiB=[math]::Round($manifest.plannedBytes/1GB,2);protectedHashesVerified=$hashes.Count} | ConvertTo-Json -Compress
