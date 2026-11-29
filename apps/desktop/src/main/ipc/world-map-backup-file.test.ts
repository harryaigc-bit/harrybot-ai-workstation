/**
 * CR-08 L3 — the backup file of an overwritten map (Main process).
 *
 * `saveBackupFile` is exercised with a fake chooser and the real filesystem (a private temporary
 * directory); the two filesystem faults that cannot happen on demand (a file that cannot be read back
 * and one that reads back different) are injected at the `readFile` seam. `electronBackupChooser` is
 * exercised against a mocked native dialog.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fsHooks = vi.hoisted(() => ({ readFile: null as null | (() => Promise<Buffer>) }));
const dialogMock = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
  getAllWindows: vi.fn(),
  getPath: vi.fn(),
}));

vi.mock('node:fs/promises', async () => {
  const actual = await vi.importActual<typeof import('node:fs/promises')>('node:fs/promises');
  return {
    ...actual,
    readFile: ((...args: Parameters<typeof actual.readFile>) =>
      fsHooks.readFile !== null
        ? fsHooks.readFile()
        : actual.readFile(...args)) as typeof actual.readFile,
  };
});

vi.mock('electron', () => ({
  BrowserWindow: { getAllWindows: dialogMock.getAllWindows },
  app: { getPath: dialogMock.getPath },
  dialog: { showSaveDialog: dialogMock.showSaveDialog },
}));

import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  backupFileNameFor,
  electronBackupChooser,
  saveBackupFile,
  type BackupFileChooser,
} from './world-map-backup-file';

const PACKAGE_TEXT = JSON.stringify({
  packageFormat: 'hairuibo-world-map',
  content: { map: { name: '王国地图' }, spatialObjects: [{ id: 'a' }, { id: 'b' }] },
});

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'cr08-l3-backup-'));
  fsHooks.readFile = null;
  dialogMock.showSaveDialog.mockReset();
  dialogMock.getAllWindows.mockReset().mockReturnValue([]);
  dialogMock.getPath.mockReset().mockReturnValue(dir);
});
afterEach(() => {
  fsHooks.readFile = null;
  rmSync(dir, { recursive: true, force: true });
});

const chooseFile = (name: string): BackupFileChooser => vi.fn(async () => join(dir, name));

async function failureOf(promise: Promise<unknown>): Promise<HairuiboError> {
  try {
    await promise;
  } catch (e) {
    if (e instanceof HairuiboError) return e;
    throw e;
  }
  throw new Error('expected a HairuiboError');
}

describe('CR-08 L3: backupFileNameFor', () => {
  it('stamps the name (local time, to the second) and keeps it recognisable and importable', () => {
    const when = new Date(2026, 2, 5, 7, 8, 9);
    expect(backupFileNameFor('realm.hairuibo-map.json', when)).toBe(
      'realm-backup-20260305-070809.hairuibo-map.json',
    );
    expect(backupFileNameFor('realm.json', when)).toBe(
      'realm-backup-20260305-070809.hairuibo-map.json',
    );
    expect(backupFileNameFor('', when)).toBe('world-map-backup-20260305-070809.hairuibo-map.json');
  });

  it('two backups made a second apart never share a default name', () => {
    const a = backupFileNameFor('realm', new Date(2026, 0, 1, 0, 0, 0));
    const b = backupFileNameFor('realm', new Date(2026, 0, 1, 0, 0, 1));
    expect(a).not.toBe(b);
  });
});

describe('CR-08 L3: saveBackupFile', () => {
  it('1. writes the package byte for byte, reads it back and reports a file NAME and its size', async () => {
    const choose = chooseFile('realm-backup.hairuibo-map.json');
    const outcome = await saveBackupFile(choose, {
      suggestedName: 'realm-backup-x.hairuibo-map.json',
      content: PACKAGE_TEXT,
    });
    expect(outcome).toEqual({
      status: 'SAVED',
      fileName: 'realm-backup.hairuibo-map.json',
      bytes: Buffer.byteLength(PACKAGE_TEXT, 'utf8'),
    });
    expect(readFileSync(join(dir, 'realm-backup.hairuibo-map.json'), 'utf8')).toBe(PACKAGE_TEXT);
    expect(choose).toHaveBeenCalledWith({
      title: expect.any(String),
      defaultFileName: 'realm-backup-x.hairuibo-map.json',
    });
  });

  it('2. a cancelled dialog writes nothing and claims nothing', async () => {
    const outcome = await saveBackupFile(
      vi.fn(async () => null),
      { suggestedName: 'x.hairuibo-map.json', content: PACKAGE_TEXT },
    );
    expect(outcome).toEqual({ status: 'CANCELLED' });
    expect(readdirSync(dir)).toEqual([]);
  });

  it('3. a location that cannot be written fails with a message that says the backup is NOT saved', async () => {
    const error = await failureOf(
      saveBackupFile(
        vi.fn(async () => join(dir, 'no-such-folder', 'backup.hairuibo-map.json')),
        { suggestedName: 'x.hairuibo-map.json', content: PACKAGE_TEXT },
      ),
    );
    expect(error.code).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED);
    expect(error.message).toContain('备份尚未保存');
    expect(readdirSync(dir)).toEqual([]);
  });

  it('3. a file that cannot be read back is not reported as saved', async () => {
    fsHooks.readFile = async () => {
      throw new Error('EIO');
    };
    const error = await failureOf(
      saveBackupFile(chooseFile('a.hairuibo-map.json'), {
        suggestedName: 'x.hairuibo-map.json',
        content: PACKAGE_TEXT,
      }),
    );
    expect(error.code).toBe(WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED);
    expect(error.message).toContain('备份尚未保存');
  });

  it('3. a file that reads back different from what was written is not reported as saved', async () => {
    fsHooks.readFile = async () => Buffer.from('truncated');
    const error = await failureOf(
      saveBackupFile(chooseFile('b.hairuibo-map.json'), {
        suggestedName: 'x.hairuibo-map.json',
        content: PACKAGE_TEXT,
      }),
    );
    expect(error.message).toContain('不一致');
    expect(error.message).toContain('备份尚未保存');
  });

  it('keeps non-ASCII content intact (the size is the UTF-8 byte count, not the character count)', async () => {
    const outcome = await saveBackupFile(chooseFile('zh.hairuibo-map.json'), {
      suggestedName: 'x',
      content: PACKAGE_TEXT,
    });
    expect(outcome.status === 'SAVED' && outcome.bytes > PACKAGE_TEXT.length).toBe(true);
    expect(
      JSON.parse(readFileSync(join(dir, 'zh.hairuibo-map.json'), 'utf8')).content.map.name,
    ).toBe('王国地图');
  });

  it('the chosen location is the user’s decision: an existing file there is replaced only because the dialog confirmed it', async () => {
    writeFileSync(join(dir, 'old.hairuibo-map.json'), 'previous content');
    await saveBackupFile(chooseFile('old.hairuibo-map.json'), {
      suggestedName: 'x',
      content: PACKAGE_TEXT,
    });
    expect(readFileSync(join(dir, 'old.hairuibo-map.json'), 'utf8')).toBe(PACKAGE_TEXT);
  });
});

describe('CR-08 L3: electronBackupChooser', () => {
  const request = { title: 'Save', defaultFileName: 'realm-backup.hairuibo-map.json' };
  const sender = { id: 'window-contents' };

  it('asks the native save dialog for a JSON file, with the overwrite confirmation, owned by the asking window', async () => {
    const owner = { isDestroyed: () => false, webContents: sender };
    dialogMock.getAllWindows.mockReturnValue([
      { isDestroyed: () => false, webContents: {} },
      owner,
    ]);
    dialogMock.showSaveDialog.mockResolvedValue({
      canceled: false,
      filePath: join(dir, 'picked.json'),
    });
    expect(await electronBackupChooser(sender)(request)).toBe(join(dir, 'picked.json'));
    const [window, options] = dialogMock.showSaveDialog.mock.calls[0]!;
    expect(window).toBe(owner);
    expect(options.title).toBe('Save');
    expect(options.defaultPath).toBe(join(dir, 'realm-backup.hairuibo-map.json'));
    expect(options.filters).toEqual([{ name: expect.any(String), extensions: ['json'] }]);
    expect(options.properties).toContain('showOverwriteConfirmation');
  });

  it('works without a known owner window', async () => {
    dialogMock.showSaveDialog.mockResolvedValue({ canceled: false, filePath: join(dir, 'p.json') });
    expect(await electronBackupChooser(sender)(request)).toBe(join(dir, 'p.json'));
    expect(dialogMock.showSaveDialog).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Save' }),
    );
  });

  it('a cancelled dialog, or an answer without a path, is "no location"', async () => {
    for (const answer of [
      { canceled: true },
      { canceled: true, filePath: join(dir, 'ignored.json') },
      { canceled: false },
      { canceled: false, filePath: '' },
      { canceled: false, filePath: 5 },
    ]) {
      dialogMock.showSaveDialog.mockResolvedValue(answer);
      expect(await electronBackupChooser(sender)(request)).toBeNull();
    }
  });
});
