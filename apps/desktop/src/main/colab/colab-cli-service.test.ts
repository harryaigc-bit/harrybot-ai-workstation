import { EventEmitter } from 'node:events';
import type { ChildProcess, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { ColabCliService } from './colab-cli-service';
const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'colab-output-'));
  directories.push(directory);
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: null });
  const service = new ColabCliService({ userDataDir: directory, connectMirror() {}, onStateChanged() {},
    spawnProcess: (() => child as unknown as ChildProcess) as typeof spawn, pollIntervalMs: 1 });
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
  const failure = vi.spyOn(service as unknown as { createGuidedFailure(text: string, code: number | null, context?: unknown): Error }, 'createGuidedFailure');
  const attempt = service['startSshTunnelAttempt']('test', 18188, 8188, '/test/key',
    { aborted: false, child: null, continueDriveAuth: null });
  child.stderr.emit('data', 'backend rejected accelerator\n');
  for (let i = 0; i < 512; i++) child.stderr.emit('data', 'x'.repeat(16 * 1024));
  child.stderr.emit('data', '\nConnection refused');
  child.emit('close', 1);
  await expect(attempt).rejects.toThrow();
  expect(service.view().errorGuide?.kind).not.toBe('QUOTA_DENIED');
  const diagnostic = failure.mock.calls[0]![0] as string;
  expect(diagnostic.length).toBe(65536);
  expect(diagnostic.endsWith('Connection refused')).toBe(true);
});
