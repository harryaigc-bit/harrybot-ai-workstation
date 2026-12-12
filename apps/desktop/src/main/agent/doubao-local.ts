import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { z } from 'zod';

export const binding = z
  .object({
    profile: z.string().min(1),
    exe: z.string().min(1),
    cli: z.string().min(1),
    id: z.string().uuid(),
  })
  .strict();
export type Binding = z.infer<typeof binding>;
export function doubaoHome(): string {
  const root = process.env['LOCALAPPDATA'];
  if (process.platform !== 'win32' || !root) throw new Error('仅支持本机 Windows 用户。');
  return join(root, 'Harrybot', 'Doubao');
}
export function tokenPath(b: Binding): string {
  return join(b.profile, 'doubao-local', b.id + '.dpapi');
}

// Only a current-user DPAPI blob is persisted. Never put a token in argv or a plugin archive.
export function protect(value: string, encrypt: boolean): Promise<string> {
  const ps = join(
    process.env['SystemRoot'] ?? 'C:\\Windows',
    'System32',
    'WindowsPowerShell',
    'v1.0',
    'powershell.exe',
  );
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$v=[Console]::In.ReadToEnd()',
    '$user=[System.Security.Cryptography.DataProtectionScope]::CurrentUser',
    encrypt
      ? '$b=[System.Text.Encoding]::ASCII.GetBytes($v)'
      : '$b=[Convert]::FromBase64String($v)',
    encrypt
      ? '$r=[System.Security.Cryptography.ProtectedData]::Protect($b,$null,$user)'
      : '$r=[System.Security.Cryptography.ProtectedData]::Unprotect($b,$null,$user)',
    encrypt
      ? '[Console]::Write([Convert]::ToBase64String($r))'
      : '[Console]::Write([System.Text.Encoding]::ASCII.GetString($r))',
  ].join('\n');
  return new Promise((resolve, reject) => {
    const child = execFile(
      ps,
      ['-NoProfile', '-NonInteractive', '-Command', script],
      { windowsHide: true, timeout: 12000, encoding: 'utf8' },
      (error, out) => {
        if (error || !out) reject(new Error('Windows 密钥保护不可用。'));
        else resolve(out);
      },
    );
    child.stdin?.on('error', reject);
    child.stdin?.end(value);
  });
}
