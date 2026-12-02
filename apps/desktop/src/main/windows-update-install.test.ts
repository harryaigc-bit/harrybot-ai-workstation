import { spawn } from 'node:child_process';
import type { SpawnOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { prepareWindowsUpdate } from './windows-update-install';

vi.mock('node:child_process', () => ({ spawn: vi.fn() }));

const directories: string[] = [];
afterEach(() => {
  vi.clearAllMocks();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'windows-update-handoff-test-'));
  directories.push(directory);
  const child = Object.assign(new EventEmitter(), {
    kill: vi.fn(),
    unref: vi.fn(),
  });
  vi.mocked(spawn).mockReturnValueOnce(child as unknown as ReturnType<typeof spawn>);
  const result = prepareWindowsUpdate({
    shell: 'powershell.exe',
    installer: join(directory, 'setup.exe'),
    executable: join(directory, 'Hairuibo.exe'),
    receipt: join(directory, 'receipt.json'),
    version: '0.1.125',
    parentPid: process.pid,
    sha256: 'a'.repeat(64),
  });
  const options = vi.mocked(spawn).mock.calls.at(-1)?.[2] as SpawnOptions;
  const worker = Buffer.from(options.env!['HAIRUIBO_UPDATE_COMMAND']!, 'base64').toString('utf16le');
  const config = JSON.parse(Buffer.from(/^\$encodedConfig = '([^']+)'/u.exec(worker)![1]!, 'base64').toString('utf8'));
  return {
    child,
    result,
    ready: config.ready as string,
    commit: config.commit as string,
  };
}

it('keeps the helper referenced until it is ready and only commits when the app quits', async () => {
  const handoff = fixture();
  expect(handoff.child.unref).not.toHaveBeenCalled();
  expect(existsSync(handoff.commit)).toBe(false);
  handoff.child.emit('exit', 0);
  writeFileSync(handoff.ready, 'ready');
  const armed = await handoff.result;
  expect(handoff.child.unref).toHaveBeenCalledOnce();
  expect(existsSync(handoff.commit)).toBe(false);
  armed.commit();
  expect(existsSync(handoff.commit)).toBe(true);
});

it('rejects a helper that exits before it confirms readiness', async () => {
  const handoff = fixture();
  handoff.child.emit('exit', 1);
  await expect(handoff.result).rejects.toThrow('did not become ready');
  expect(handoff.child.unref).not.toHaveBeenCalled();
  expect(existsSync(handoff.commit)).toBe(false);
});

it('cancels the helper and clears its markers when the app stays open', async () => {
  const handoff = fixture();
  writeFileSync(handoff.ready, 'ready');
  const armed = await handoff.result;
  armed.cancel();
  expect(handoff.child.kill).toHaveBeenCalledOnce();
  expect(existsSync(handoff.ready)).toBe(false);
  expect(existsSync(handoff.commit)).toBe(false);
});
