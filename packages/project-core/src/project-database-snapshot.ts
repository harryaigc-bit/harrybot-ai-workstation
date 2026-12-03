import type Database from 'better-sqlite3';
import { copyFileSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { BackupService, DatabaseClient, DATABASE_SCOPES } from '@hairuibo/database';
import type { ILogger } from '@hairuibo/logger';
import { assertDefined } from '@hairuibo/shared-types';

/** Use SQLite's online backup even when the caller has no connection. */
export async function snapshotProjectDatabase(
  sourcePath: string,
  targetPath: string,
  sourceDb?: Database.Database,
  logger?: ILogger,
): Promise<void> {
  const client =
    sourceDb === undefined
      ? new DatabaseClient({
          scope: DATABASE_SCOPES.PROJECT,
          directoryPath: dirname(sourcePath),
          readonly: true,
          logger,
        })
      : undefined;
  try {
    client?.connect();
    const db = sourceDb ?? assertDefined(client, 'Snapshot source connection missing').getDb();
    const databases = db.prepare('PRAGMA database_list').all() as { name: string; file: string }[];
    const main = databases.find((database) => database.name === 'main');
    const canonical = (path: string): string => {
      const resolved = realpathSync.native(path);
      return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    };
    if (!main?.file || canonical(main.file) !== canonical(sourcePath)) {
      throw new Error('Snapshot connection does not match the source database file');
    }
    // SQLite on Windows cannot create a backup at every long project path
    // that the filesystem can write. Stage it under a short private directory.
    const temp = resolve(tmpdir());
    const staging = mkdtempSync(join(temp, 'hrb-db-'));
    try {
      const backup = await new BackupService(logger).createBackup(sourcePath, staging, {
        type: 'manual',
        db,
        logger,
      });
      copyFileSync(backup.filePath, targetPath);
    } finally {
      if (dirname(staging) === temp && basename(staging).startsWith('hrb-db-')) {
        rmSync(staging, { recursive: true, force: true });
      }
    }
  } finally {
    client?.dispose();
  }
}
