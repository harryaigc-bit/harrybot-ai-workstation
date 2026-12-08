import Database from 'better-sqlite3';
import { RevisionStore } from './revision-store';
export function openReadOnlyWorldMapDatabase(
  filename: string,
  root: string,
): { db: Database.Database; store: RevisionStore; close: () => void } {
  const db = new Database(filename, { readonly: true, fileMustExist: true });
  try {
    return { db, store: new RevisionStore(db, root), close: () => db.close() };
  } catch (error) {
    db.close();
    throw error;
  }
}
