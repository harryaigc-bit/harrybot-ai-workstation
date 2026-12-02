import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

// Launch outside the Electron process job so the worker can outlive the app.
const LAUNCH_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$shell = New-Object -ComObject Shell.Application
$hwnd = 0
$desktop = $shell.Windows().FindWindowSW(0,0,8,[ref]$hwnd,1)
if (!$desktop) { throw 'The Windows desktop shell is unavailable' }
$arguments = '-NoLogo -NoProfile -NonInteractive -EncodedCommand ' + $env:HAIRUIBO_UPDATE_COMMAND
$desktop.Document.Application.ShellExecute($env:HAIRUIBO_UPDATE_SHELL, $arguments, $env:TEMP, 'open', 0)
`;

const INSTALL_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$config = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($encodedConfig)) | ConvertFrom-Json
$installer = $config.installer
$app = $config.executable
$directory = Split-Path -Parent $app
$receipt = $config.receipt
$version = $config.version
$ready = $config.ready
$commit = $config.commit
try {
  $process = Get-Process -Id $config.parentPid
  # Acquire the process handle before the application is allowed to exit.
  $null = $process.Handle
  [IO.File]::WriteAllText($ready, 'ready')
  $deadline = [DateTime]::UtcNow.AddSeconds(30)
  while (!$process.WaitForExit(200)) {
    if ([DateTime]::UtcNow -ge $deadline -or !(Test-Path -LiteralPath $ready -PathType Leaf)) { exit 1 }
  }
  if (!(Test-Path -LiteralPath $commit -PathType Leaf)) { exit 1 }
} finally {
  Remove-Item -LiteralPath $ready,$commit -Force -ErrorAction SilentlyContinue
}
$exitCode = -1
try {
  # NSIS reads /D= as the last argument, including spaces in the path.
  $stream = [IO.File]::Open($installer, 'Open', 'Read', 'Read')
  try {
    $hash = (Get-FileHash -InputStream $stream -Algorithm SHA256).Hash
    if ($hash -ne $config.sha256) { throw 'Update installer checksum mismatch' }
    $setup = Start-Process -FilePath $installer -ArgumentList @('/S', ('/D=' + $directory)) -Wait -PassThru -WindowStyle Hidden
    $exitCode = $setup.ExitCode
  } finally { $stream.Dispose() }
} finally {
  try {
    @{ version = $version; exitCode = $exitCode } | ConvertTo-Json -Compress | Set-Content -LiteralPath $receipt -Encoding UTF8
  } catch { }
  try {
    Remove-Item -LiteralPath $installer -ErrorAction Stop
    Remove-Item -LiteralPath (Split-Path -Parent $installer) -ErrorAction Stop
  } catch { }
  [Environment]::SetEnvironmentVariable('HAIRUIBO_AGENT_USER_DATA', $config.userData)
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

export interface WindowsUpdateHandoff {
  commit(): void;
  cancel(): void;
}

export async function prepareWindowsUpdate(options: {
  shell: string;
  installer: string;
  executable: string;
  receipt: string;
  version: string;
  parentPid: number;
  sha256: string;
}): Promise<WindowsUpdateHandoff> {
  const marker = join(dirname(options.installer), randomUUID());
  const ready = marker + '.ready';
  const commit = marker + '.commit';
  const encodedConfig = Buffer.from(JSON.stringify({
    ...options,
    ready,
    commit,
    userData: process.env['HAIRUIBO_AGENT_USER_DATA'] || null,
  })).toString('base64');
  const command = `$encodedConfig = '${encodedConfig}'\n${INSTALL_SCRIPT}`;
  const child = spawn(
    options.shell,
    [
      '-NoLogo',
      '-NoProfile',
      '-NonInteractive',
      '-EncodedCommand',
      Buffer.from(LAUNCH_SCRIPT, 'utf16le').toString('base64'),
    ],
    {
      cwd: tmpdir(),
      stdio: 'ignore',
      windowsHide: true,
      env: {
        ...process.env,
        HAIRUIBO_UPDATE_SHELL: options.shell,
        HAIRUIBO_UPDATE_COMMAND: Buffer.from(command, 'utf16le').toString('base64'),
      },
    },
  );
  let failed = false;
  child.on('error', () => { failed = true; });
  child.once('exit', (code) => { if (code !== 0) failed = true; });
  const cancel = (): void => {
    child.kill();
    for (const file of [ready, commit]) {
      try { rmSync(file, { force: true }); } catch {
        // Each attempt has its own markers, so a leftover file cannot commit a retry.
      }
    }
  };
  const deadline = Date.now() + 10_000;
  while (!failed && Date.now() < deadline) {
    if (existsSync(ready)) {
      child.unref();
      return {
        commit: () => {
          if (failed) throw new Error('The update helper exited before commit');
          writeFileSync(commit, '', { flag: 'wx' });
        },
        cancel,
      };
    }
    await delay(40);
  }
  cancel();
  throw new Error('The update helper did not become ready');
}
