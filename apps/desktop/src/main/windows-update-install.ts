import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const INSTALL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$installer = $env:HAIRUIBO_UPDATE_SETUP
$app = $env:HAIRUIBO_UPDATE_EXE
$directory = Split-Path -Parent $app
$receipt = $env:HAIRUIBO_UPDATE_RESULT
$version = $env:HAIRUIBO_UPDATE_VERSION
$appPid = [int]$env:HAIRUIBO_UPDATE_PID
$process = Get-Process -Id $appPid -ErrorAction SilentlyContinue
if ($process) {
  try { Wait-Process -InputObject $process -Timeout 30 -ErrorAction Stop } catch { exit 1 }
}
$exitCode = -1
try {
  # NSIS reads /D= as the last argument, including spaces in the path.
  $setup = Start-Process -FilePath $installer -ArgumentList @('/S', ('/D=' + $directory)) -Wait -PassThru -WindowStyle Hidden
  $exitCode = $setup.ExitCode
} finally {
  try {
    @{ version = $version; exitCode = $exitCode } | ConvertTo-Json -Compress | Set-Content -LiteralPath $receipt -Encoding UTF8
  } catch { }
  try {
    Remove-Item -LiteralPath $installer -ErrorAction Stop
    Remove-Item -LiteralPath (Split-Path -Parent $installer) -ErrorAction Stop
  } catch { }
  foreach ($key in @('HAIRUIBO_UPDATE_SETUP','HAIRUIBO_UPDATE_EXE','HAIRUIBO_UPDATE_RESULT','HAIRUIBO_UPDATE_VERSION','HAIRUIBO_UPDATE_PID')) {
    [Environment]::SetEnvironmentVariable($key, $null)
  }
  if (Test-Path -LiteralPath $app -PathType Leaf) { Start-Process -FilePath $app -WorkingDirectory $directory }
}
`;

export function windowsUpdateShell(): string | null {
  const shell = join(
    process.env['SystemRoot'] || 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  return existsSync(shell) ? shell : null;
}

export function handOffWindowsUpdate(options: {
  shell: string;
  installer: string;
  executable: string;
  receipt: string;
  version: string;
  parentPid: number;
}): void {
  const child = spawn(
    options.shell,
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(INSTALL_SCRIPT, 'utf16le').toString('base64'),
    ],
    {
      cwd: dirname(options.executable),
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        HAIRUIBO_UPDATE_SETUP: options.installer,
        HAIRUIBO_UPDATE_EXE: options.executable,
        HAIRUIBO_UPDATE_RESULT: options.receipt,
        HAIRUIBO_UPDATE_VERSION: options.version,
        HAIRUIBO_UPDATE_PID: String(options.parentPid),
      },
    },
  );
  child.on('error', () => console.error('[Update] 安装进程未能启动。'));
  child.unref();
}
