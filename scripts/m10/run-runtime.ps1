$ErrorActionPreference = 'Stop'
$taskRoot = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
Set-Location -LiteralPath $taskRoot
$nativePath = node -e "const r=require('module').createRequire(process.cwd()+'/apps/desktop/package.json');const fs=require('fs'),p=require('path');console.log(p.join(p.dirname(fs.realpathSync(r.resolve('better-sqlite3/package.json'))),'build/Release/better_sqlite3.node'));"
$nativePath = [IO.Path]::GetFullPath($nativePath)
if (-not $nativePath.StartsWith($taskRoot + [IO.Path]::DirectorySeparatorChar, [StringComparison]::OrdinalIgnoreCase)) { throw 'Native target outside M10 worktree.' }
$nodeBinary = Join-Path $taskRoot '.tmp/m10/native/abi137.node'
$electronBinary = Join-Path $taskRoot '.tmp/m10/native/abi130.node'
if (-not (Test-Path -LiteralPath $nodeBinary) -or -not (Test-Path -LiteralPath $electronBinary)) { throw 'Provision both isolated native binaries first.' }
$env:TEMP = Join-Path $taskRoot '.tmp/m10/temp'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:TSX_DISABLE_CACHE = '1'
$env:PSModulePath = 'C:/WINDOWS/system32/WindowsPowerShell/v1.0/Modules'
$runtimeExit = 1
try {
  Copy-Item -LiteralPath $nodeBinary -Destination $nativePath
  node --import ./packages/portfolio-production/node_modules/tsx/dist/loader.mjs scripts/m10/prepare-runtime.mjs
  if ($LASTEXITCODE -ne 0) { throw 'Runtime seed failed.' }
  Copy-Item -LiteralPath $electronBinary -Destination $nativePath
  node scripts/m10/runtime-driver.mjs
  $runtimeExit = $LASTEXITCODE
} finally {
  Copy-Item -LiteralPath $nodeBinary -Destination $nativePath
}
exit $runtimeExit
