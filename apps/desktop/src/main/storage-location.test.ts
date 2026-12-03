import { afterEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { resolveAppUserDataPath } from './storage-location';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveAppUserDataPath', () => {
  it('prefers HAIRUIBO_AGENT_USER_DATA override over portable mode', () => {
    const base = makeTempDir('hrb-loc-env-');
    const exePath = join(base, 'app', 'Hairuibo.exe');
    const envDir = join(base, 'isolated-profile');
    const res = resolveAppUserDataPath({
      envUserData: ` ${envDir} `,
      isPackaged: true,
      exePath,
      defaultUserData: join(base, 'system-userdata'),
    });
    expect(res).toEqual({
      userDataPath: resolve(envDir),
      mode: 'env',
      softwareDir: resolve(base, 'app'),
    });
  });

  it('uses <exeDir>/user-data and creates it in packaged builds', () => {
    const base = makeTempDir('hrb-loc-portable-');
    const softwareDir = join(base, 'Hairuibo');
    mkdirSync(softwareDir, { recursive: true });
    const res = resolveAppUserDataPath({
      isPackaged: true,
      exePath: join(softwareDir, 'Hairuibo.exe'),
      defaultUserData: join(base, 'system-userdata'),
    });
    expect(res.mode).toBe('portable');
    expect(res.softwareDir).toBe(resolve(softwareDir));
    expect(res.userDataPath).toBe(resolve(softwareDir, 'user-data'));
    expect(existsSync(res.userDataPath)).toBe(true);
  });

  it('honors custom userDataDir from storage-location.json relative to softwareDir', () => {
    const base = makeTempDir('hrb-loc-json-');
    const softwareDir = join(base, 'Hairuibo');
    mkdirSync(softwareDir, { recursive: true });
    writeFileSync(
      join(softwareDir, 'storage-location.json'),
      JSON.stringify({ userDataDir: join('..', 'Hairuibo-Data') }),
      'utf8',
    );
    const res = resolveAppUserDataPath({
      isPackaged: true,
      exePath: join(softwareDir, 'Hairuibo.exe'),
      defaultUserData: join(base, 'system-userdata'),
    });
    expect(res.mode).toBe('portable');
    expect(res.userDataPath).toBe(resolve(base, 'Hairuibo-Data'));
    expect(existsSync(res.userDataPath)).toBe(true);
  });

  it('normalizes Windows-style separators in configured relative paths', () => {
    const base = makeTempDir('hrb-loc-win-path-');
    const softwareDir = join(base, 'Hairuibo');
    mkdirSync(softwareDir, { recursive: true });
    writeFileSync(
      join(softwareDir, 'storage-location.json'),
      JSON.stringify({ userDataDir: '..\\Hairuibo-Data' }),
      'utf8',
    );
    const res = resolveAppUserDataPath({
      isPackaged: true,
      exePath: join(softwareDir, 'Hairuibo'),
      defaultUserData: join(base, 'system-userdata'),
    });
    expect(res.mode).toBe('portable');
    expect(res.userDataPath).toBe(resolve(base, 'Hairuibo-Data'));
  });

  it('falls back to system default userData when not packaged', () => {
    const base = makeTempDir('hrb-loc-dev-');
    const softwareDir = join(base, 'dev-electron');
    const defaultUserData = join(base, 'AppData', '@hairuibo', 'desktop');
    const res = resolveAppUserDataPath({
      isPackaged: false,
      exePath: join(softwareDir, 'electron.exe'),
      defaultUserData,
    });
    expect(res).toEqual({
      userDataPath: resolve(defaultUserData),
      mode: 'system',
      softwareDir: resolve(softwareDir),
    });
  });
});
