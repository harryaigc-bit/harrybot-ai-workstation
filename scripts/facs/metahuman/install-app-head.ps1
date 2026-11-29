<#
  Install a built FACS head GLB into the desktop app and synchronise every pin that guards it:
  correctives.json assetSha256, CF01_PRODUCTION_SHA256 (ipc-contracts), the corrective-rule hash (main),
  both packager hashes and the shipped-size assertion. File names keep the legacy CF01 contract names.

  Usage: powershell -NoProfile -File scripts/facs/metahuman/install-app-head.ps1 -Glb <built.glb> [-Revision <label>]
#>
param(
  [Parameter(Mandatory = $true)][string]$Glb,
  [string]$Revision = 'metahuman-candidate-a-v1'
)
$ErrorActionPreference = 'Stop'
$root = Resolve-Path (Join-Path $PSScriptRoot '..\..\..')
$res = Join-Path $root 'apps\desktop\resources\facs-head'

function Edit-Text([string]$Path, [string]$Pattern, [string]$Replacement) {
  $text = [IO.File]::ReadAllText($Path)
  if (-not [regex]::IsMatch($text, $Pattern)) { throw "pattern not found in ${Path}: $Pattern" }
  [IO.File]::WriteAllText($Path, [regex]::Replace($text, $Pattern, $Replacement))
}

Copy-Item -LiteralPath $Glb -Destination (Join-Path $res 'CF01_FACS_ART_HEAD_Production.glb') -Force
$glbHash = (Get-FileHash (Join-Path $res 'CF01_FACS_ART_HEAD_Production.glb') -Algorithm SHA256).Hash.ToLower()
$glbSize = (Get-Item (Join-Path $res 'CF01_FACS_ART_HEAD_Production.glb')).Length

$rules = Join-Path $res 'correctives.json'
Edit-Text $rules '"assetRevision": "[^"]*"' ('"assetRevision": "' + $Revision + '"')
Edit-Text $rules '"assetSha256": "[0-9a-f]{64}"' ('"assetSha256": "' + $glbHash + '"')
$ruleHash = (Get-FileHash $rules -Algorithm SHA256).Hash.ToLower()

Edit-Text (Join-Path $root 'packages\ipc-contracts\src\facs-runtime.ts') "(CF01_PRODUCTION_SHA256 =\s*)'[0-9a-f]{64}'" "`$1'$glbHash'"
$pkg = Join-Path $root 'apps\desktop\scripts\package-desktop.cjs'
Edit-Text $pkg "('CF01_FACS_ART_HEAD_Production\.glb':\s*)'[0-9a-f]{64}'" "`$1'$glbHash'"
Edit-Text $pkg "('correctives\.json':\s*)'[0-9a-f]{64}'" "`$1'$ruleHash'"
Edit-Text (Join-Path $root 'apps\desktop\src\main\ipc\production-head.ts') "'[0-9a-f]{64}'" "'$ruleHash'"
Edit-Text (Join-Path $root 'apps\desktop\src\main\ipc\production-head.test.ts') '(bytes\.byteLength\)\.toBe\()\d+(\))' "`${1}$glbSize`$2"

[pscustomobject]@{ glbSha256 = $glbHash; glbBytes = $glbSize; rulesSha256 = $ruleHash; revision = $Revision }
