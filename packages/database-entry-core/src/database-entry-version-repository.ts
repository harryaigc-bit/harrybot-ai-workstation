/**
 * Database Entry Version Repository (M08-A07)
 *
 * Data access layer for DatabaseEntryVersion entities.
 * Versions are immutable — each modification creates a new version row.
 * The version chain tracks the full history of an entry's content changes.
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { DatabaseEntryVersion, CreateDatabaseEntryVersionInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class DatabaseEntryVersionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_database_entry_version';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): DatabaseEntryVersion {
    return {
      id: row['id'] as string,
      entryId: row['entry_id'] as string,
      versionNumber: row['version_number'] as number,
      checksum: row['checksum'] as string,
      sourceVersion: row['source_version'] as string | null,
      createdAt: row['created_at'] as string,
      createdBy: row['created_by'] as string | null,
      source: row['source'] as string | null,
      metadata: row['metadata'] as string | null,
    };
  }

  // ---- Find ----

  findById(id: string): DatabaseEntryVersion | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByEntryId(entryId: string): DatabaseEntryVersion[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? ORDER BY version_number DESC`)
      .all(entryId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findLatestByEntryId(entryId: string): DatabaseEntryVersion | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE entry_id = ? ORDER BY version_number DESC LIMIT 1`,
      )
      .get(entryId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByEntryIdAndVersion(entryId: string, versionNumber: number): DatabaseEntryVersion | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? AND version_number = ?`)
      .get(entryId, versionNumber) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByChecksum(checksum: string): DatabaseEntryVersion[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE checksum = ? ORDER BY created_at DESC`)
      .all(checksum) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  getVersionCount(entryId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE entry_id = ?`)
      .get(entryId) as { count: number };
    return row.count;
  }

  // ---- Create ----

  create(input: CreateDatabaseEntryVersionInput): DatabaseEntryVersion {
    const id = generateUuid();
    const now = nowIso();

    // Get next version number for this entry
    const latestVersion = this.findLatestByEntryId(input.entryId);
    const nextVersionNumber = latestVersion ? latestVersion.versionNumber + 1 : 1;

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, entry_id, version_number, checksum, source_version, created_at, created_by, source, metadata)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.entryId,
        nextVersionNumber,
        input.checksum,
        input.sourceVersion ?? null,
        now,
        input.createdBy ?? null,
        input.source ?? null,
        input.metadata ?? null,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in database-entry-version-repository.ts',
    );
  }

  // ---- Delete ----

  deleteByEntryId(entryId: string): number {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE entry_id = ?`).run(entryId);
    return result.changes;
  }

  deleteById(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
    return result.changes > 0;
  }
}
