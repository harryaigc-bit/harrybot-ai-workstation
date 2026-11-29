import Database from 'better-sqlite3';
import { installWorldMapV2Schema } from './schema';
import { RevisionStore } from './revision-store';
/** Trusted Main paths only; isolated entry, never a production database locator. */
export function openStandaloneWorldMapDatabase(
  filename: string,
  root: string,
  nativeBinding?: string,
): { db: Database.Database; store: RevisionStore; close: () => void } {
  const db = new Database(filename, nativeBinding ? { nativeBinding } : {});
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = FULL');
    installWorldMapV2Schema(db);
    return { db, store: new RevisionStore(db, root), close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
