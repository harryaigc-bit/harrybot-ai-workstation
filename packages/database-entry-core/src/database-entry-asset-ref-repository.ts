/**
 * Database Entry Asset Reference Repository (M08-A27 Blocker Fix)
 *
 * Data access layer for DatabaseEntryAssetRef entities in database.db (GLOBAL scope).
 * Stores the relationship between a DatabaseEntry (e.g., Scene Template) and the
 * DatabaseEntry that represents the original asset in the Global catalog.
 *
 * This replaces the previous PUBLISHED_TO t_asset_link write to Project DB,
 * eliminating the cross-DB write inside globalDb.transaction() that violated
 * the "PROJECT DB = READ SOURCE" principle (§44).
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { DatabaseEntryAssetRef, CreateDatabaseEntryAssetRefInput } from './types';

export class DatabaseEntryAssetRefRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_database_entry_asset_ref';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): DatabaseEntryAssetRef {
    return {
      id: row['id'] as string,
      entryId: row['entry_id'] as string,
      assetEntryId: row['asset_entry_id'] as string,
      relationshipType: row['relationship_type'] as string,
      label: (row['label'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findByEntryId(entryId: string): DatabaseEntryAssetRef[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? ORDER BY created_at ASC`)
      .all(entryId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByAssetEntryId(assetEntryId: string): DatabaseEntryAssetRef[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE asset_entry_id = ? ORDER BY created_at ASC`)
      .all(assetEntryId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByEntryIdAndAssetEntryId(
    entryId: string,
    assetEntryId: string,
  ): DatabaseEntryAssetRef | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? AND asset_entry_id = ?`)
      .get(entryId, assetEntryId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  // ---- Create ----

  create(input: CreateDatabaseEntryAssetRefInput): DatabaseEntryAssetRef {
    const id = generateUuid();
    const now = nowIso();
    const relationshipType = input.relationshipType ?? 'REFERENCES';

    // Check for duplicate
    const existing = this.findByEntryIdAndAssetEntryId(input.entryId, input.assetEntryId);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_ASSET_REF_DUPLICATE,
        `Asset reference already exists for entry ${input.entryId} -> asset entry ${input.assetEntryId}`,
      );
    }

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, entry_id, asset_entry_id, relationship_type, label, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(id, input.entryId, input.assetEntryId, relationshipType, input.label ?? null, now, now);

    const result = this.findByEntryIdAndAssetEntryId(input.entryId, input.assetEntryId);
    if (!result) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_ASSET_REF_DUPLICATE,
        `Failed to read back created asset reference for entry ${input.entryId} -> asset entry ${input.assetEntryId}`,
      );
    }
    return result;
  }

  // ---- Delete ----

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByEntryId(entryId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE entry_id = ?`).run(entryId);
  }

  deleteByAssetEntryId(assetEntryId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE asset_entry_id = ?`).run(assetEntryId);
  }
}
