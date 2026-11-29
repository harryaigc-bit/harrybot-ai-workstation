import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  checkNativeDatabase,
  describeNativeStatus,
  reportNativeDatabase,
} from './native-database-check';

const ABI_ERROR =
  "The module 'C:/app/better_sqlite3.node'\nwas compiled against a different Node.js version using\nNODE_MODULE_VERSION 137. This version of Node.js requires\nNODE_MODULE_VERSION 130. Please try re-compiling or re-installing";

const made: string[] = [];
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('native database addon check', () => {
  it('is ok when the addon loads (the real addon of this runtime)', () => {
    expect(checkNativeDatabase()).toMatchObject({ ok: true, mismatch: false });
  });

  it('recognises a wrong-ABI addon and extracts both ABI numbers', () => {
    const status = checkNativeDatabase(() => {
      throw new Error(ABI_ERROR);
    });
    expect(status).toMatchObject({ ok: false, mismatch: true, abi: [137, 130] });
    const text = describeNativeStatus(status, 'Electron 33 ABI 130');
    expect(text).toContain('ABI 137, this runtime needs 130');
    expect(text).toContain('pnpm native:electron');
    expect(text).toContain('No user data was changed');
  });

  it('an unrelated load failure is not called an ABI mismatch', () => {
    const status = checkNativeDatabase(() => {
      throw new Error('Cannot find module better-sqlite3');
    });
    expect(status).toMatchObject({ ok: false, mismatch: false });
    expect(describeNativeStatus(status, 'x')).toContain('could not be loaded');
  });

  it('writes the real reason to the console and to <logs>/startup-diagnostics.log (and only that)', () => {
    const logs = mkdtempSync(join(tmpdir(), 'native-check-'));
    made.push(logs);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const status = checkNativeDatabase(() => {
      throw new Error(ABI_ERROR);
    });
    reportNativeDatabase(logs, status, 'Electron 33 ABI 130');
    expect(error).toHaveBeenCalledTimes(1);
    const written = readFileSync(join(logs, 'startup-diagnostics.log'), 'utf8');
    expect(written).toContain('NODE_MODULE_VERSION 137');
    expect(written).toContain('Electron 33 ABI 130');
  });

  it('logs a healthy start without the error channel', () => {
    const logs = mkdtempSync(join(tmpdir(), 'native-check-'));
    made.push(logs);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    reportNativeDatabase(logs, checkNativeDatabase(), 'Node');
    expect(error).not.toHaveBeenCalled();
    expect(readFileSync(join(logs, 'startup-diagnostics.log'), 'utf8')).toContain('addon OK');
  });
});
