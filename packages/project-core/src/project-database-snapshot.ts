import type Database from 'better-sqlite3';
import { copyFileSync, realpathSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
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
    const backup = await new BackupService(logger).createBackup(sourcePath, dirname(targetPath), {
      type: 'manual',
      db,
      logger,
    });
    try {
      copyFileSync(backup.filePath, targetPath);
    } finally {
      rmSync(backup.filePath, { force: true });
      rmSync(backup.metadataPath, { force: true });
    }
  } finally {
    client?.dispose();
  }
}
