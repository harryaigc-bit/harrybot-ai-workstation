import { EventEmitter } from 'node:events';
import type { ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { ColabCliService } from './colab-cli-service';
const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});
function fixture(openExternal?: (url: string) => Promise<void>) {
  const directory = mkdtempSync(join(tmpdir(), 'colab-output-'));
  directories.push(directory);
  const child = Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    stdin: null,
  });
  const service = new ColabCliService({
    userDataDir: directory,
    connectMirror() {},
    onStateChanged() {},
    spawnProcess: (() => child as unknown as ChildProcess) as typeof spawn,
    pollIntervalMs: 1,
    ...(openExternal ? { openExternal } : {}),
  });
  return { service, child };
}

it('retains only the last 65536 characters of stdout and stderr after 8MiB per stream', async () => {
  const { service, child } = fixture();
  const result = service['runCommand']('test', [], { ignoreStdin: true });
  for (let i = 0; i < 512; i++) {
    child.stdout.emit('data', 'a'.repeat(16 * 1024));
    child.stderr.emit('data', 'b'.repeat(16 * 1024));
  }
  child.stdout.emit('data', 'stdout-tail');
  child.stderr.emit('data', 'stderr-tail');
  child.emit('close', 0);
  const output = await result;
  expect(output.stdout.length).toBe(65536);
  expect(output.stderr.length).toBe(65536);
  expect(output.combined.length).toBe(131073);
  expect(output.stdout.endsWith('stdout-tail')).toBe(true);
  expect(output.stderr.endsWith('stderr-tail')).toBe(true);
});

it('discards stale SSH stderr while keeping the latest diagnostic within 65536 characters', async () => {
  const { service, child } = fixture();
  service['cliInvocation'] = { command: 'colab', prefixArgs: [], displayPath: 'colab' };
  service['environment'] = { ...service['environment'], sshPath: 'ssh' };
  const failure = vi.spyOn(
    service as unknown as {
      createGuidedFailure(text: string, code: number | null, context?: unknown): Error;
    },
    'createGuidedFailure',
  );
  const attempt = service['startSshTunnelAttempt']('test', 18188, 8188, '/test/key', {
    aborted: false,
    child: null,
    continueDriveAuth: null,
  });
  child.stderr.emit('data', 'backend rejected accelerator\n');
  for (let i = 0; i < 512; i++) child.stderr.emit('data', 'x'.repeat(16 * 1024));
  child.stderr.emit('data', '\nConnection refused');
  child.emit('close', 1);
  await expect(attempt).rejects.toThrow();
  expect(service.view().errorGuide?.kind).not.toBe('QUOTA_DENIED');
  const diagnostic = failure.mock.calls[0]![0];
  expect(diagnostic.length).toBe(65536);
  expect(diagnostic.endsWith('Connection refused')).toBe(true);
});

it('keeps a closed stdin pipe from escaping the child lifecycle', async () => {
  const { service, child } = fixture();
  const stdin = Object.assign(new EventEmitter(), { end: vi.fn() });
  Object.assign(child, { stdin });
  const result = service['runCommand']('colab', ['drivemount']);
  expect(() =>
    stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' })),
  ).not.toThrow();
  child.stderr.emit('data', 'Connection was lost');
  child.emit('close', 1);
  await expect(result).resolves.toMatchObject({ code: 1, stderr: 'Connection was lost' });
});

it('accepts a Drive link that arrives after the authorization header and continues once', async () => {
  const openExternal = vi.fn(async () => undefined);
  const { service, child } = fixture(openExternal);
  const input = Object.assign(new EventEmitter(), { writable: true, write: vi.fn() });
  Object.assign(child, { stdin: input });
  service['cliInvocation'] = { command: 'colab', prefixArgs: [], displayPath: 'colab' };
  const op = { aborted: false, child: null, continueDriveAuth: null };
  service['activeOperation'] = op;
  const mount = service['mountDriveWithInteractiveSupport']('test', op);
  child.stdout.emit('data', 'Google Drive Authorization needed.\n');
  child.stdout.emit('data', 'https://accounts.google.com/o/oauth2/auth?state=mock\n');
  child.stdout.emit('data', 'Press Enter after you have granted access... ');
  expect(service.view().driveAuthUrl).toBe('https://accounts.google.com/o/oauth2/auth?state=mock');
  expect(openExternal).toHaveBeenCalledTimes(1);
  await service.handle({ op: 'CONTINUE_DRIVE_AUTH' });
  await expect(service.handle({ op: 'CONTINUE_DRIVE_AUTH' })).rejects.toThrow(
    '当前没有等待继续的 Google Drive 授权。',
  );
  expect(input.write).toHaveBeenCalledExactlyOnceWith('\n');
  child.stdout.emit('data', '\nMounted at /content/drive\n');
  child.emit('close', 0);
  await expect(mount).resolves.toBeUndefined();
});
