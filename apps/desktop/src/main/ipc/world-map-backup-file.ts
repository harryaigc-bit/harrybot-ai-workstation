/**
 * World Map backup file (CR-08 L3) — Main process only.
 *
 * When an import overwrites a map, the replaced content comes back as a complete 1.1.0 package
 * (`replacedBackup`). This module turns such a package into a durable file the user chose:
 *
 *   - the native save dialog and the filesystem stay inside Main (the Renderer sends package TEXT and
 *     receives a status and a file NAME — never a path, never a handle);
 *   - the dialog confirms before replacing an existing file (`showOverwriteConfirmation`), and the
 *     default name carries a time stamp, so a backup never replaces another file unnoticed;
 *   - "saved" is reported only after the bytes were written, flushed and READ BACK identical;
 *   - a cancelled dialog is a normal outcome (nothing written, nothing claimed); any write problem
 *     is an error that says the backup has NOT been saved.
 */

import { open, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { BrowserWindow, app, dialog } from 'electron';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';

export interface BackupSaveInput {
  /** The default file name offered by the dialog (a hint, not a path). */
  readonly suggestedName: string;
  /** The package JSON text, written byte for byte. */
  readonly content: string;
}

export type BackupSaveOutcome =
  | { readonly status: 'SAVED'; readonly fileName: string; readonly bytes: number }
  | { readonly status: 'CANCELLED' };

export interface BackupDialogRequest {
  readonly title: string;
  readonly defaultFileName: string;
}

/** Shows the save dialog; resolves the chosen path, or null when the user cancelled. */
export type BackupFileChooser = (request: BackupDialogRequest) => Promise<string | null>;

/** `<map>-backup-YYYYMMDD-HHMMSS.hairuibo-map.json`: unique per second, recognisable, importable as is. */
export function backupFileNameFor(fileNameHint: string, now: Date): string {
  const stem = fileNameHint.replace(/\.hairuibo-map\.json$/i, '').replace(/\.json$/i, '');
  const two = (n: number): string => String(n).padStart(2, '0');
  const stamp =
    `${now.getFullYear()}${two(now.getMonth() + 1)}${two(now.getDate())}` +
    `-${two(now.getHours())}${two(now.getMinutes())}${two(now.getSeconds())}`;
  return `${stem.length > 0 ? stem : 'world-map'}-backup-${stamp}.hairuibo-map.json`;
}

function notSaved(reason: string): HairuiboError {
  return new HairuiboError(
    WORLD_MAP_ERROR_CODES.MAP_EXPORT_FAILED,
    `无法保存备份文件：${reason}。备份尚未保存，请换一个位置后重试`,
    {},
  );
}

/**
 * Ask where to save, write the package there and verify it. Resolves CANCELLED when the user
 * cancelled the dialog; throws a HairuiboError (backup NOT saved) when the file could not be
 * written or does not read back identical.
 */
export async function saveBackupFile(
  choose: BackupFileChooser,
  input: BackupSaveInput,
): Promise<BackupSaveOutcome> {
  const chosen = await choose({
    title: '保存被覆盖地图的备份',
    defaultFileName: input.suggestedName,
  });
  if (chosen === null) return { status: 'CANCELLED' };

  const data = Buffer.from(input.content, 'utf8');
  try {
    const handle = await open(chosen, 'w');
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
  } catch {
    throw notSaved('写入失败');
  }
  let written: Buffer;
  try {
    written = await readFile(chosen);
  } catch {
    throw notSaved('保存后无法读取文件进行校验');
  }
  if (!written.equals(data)) throw notSaved('保存后的文件与备份内容不一致');
  return { status: 'SAVED', fileName: basename(chosen), bytes: data.byteLength };
}

/** The real chooser: the native save dialog, owned by the window that asked when it is known. */
export function electronBackupChooser(sender: unknown): BackupFileChooser {
  return async (request) => {
    const owner = BrowserWindow.getAllWindows().find(
      (window) => !window.isDestroyed() && window.webContents === sender,
    );
    const options = {
      title: request.title,
      defaultPath: join(app.getPath('documents'), request.defaultFileName),
      filters: [{ name: 'WorldMap package (JSON)', extensions: ['json'] }],
      properties: ['showOverwriteConfirmation' as const],
    };
    const result =
      owner !== undefined
        ? await dialog.showSaveDialog(owner, options)
        : await dialog.showSaveDialog(options);
    if (result.canceled || typeof result.filePath !== 'string' || result.filePath === '')
      return null;
    return result.filePath;
  };
}
