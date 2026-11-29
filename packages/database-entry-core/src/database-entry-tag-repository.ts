/**
 * Database Entry Tag Repository
 *
 * Data access layer for DatabaseEntryTag entities in database.db (GLOBAL scope).
 * Provides tag CRUD and query operations for catalog entries.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { DatabaseEntryTag, CreateDatabaseEntryTagInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class DatabaseEntryTagRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_database_entry_tag';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): DatabaseEntryTag {
    return {
      id: row['id'] as string,
      entryId: row['entry_id'] as string,
      tag: row['tag'] as string,
      namespace: row['namespace'] as string,
      createdAt: row['created_at'] as string,
    };
  }

  // ---- Find ----

  findByEntryId(entryId: string): DatabaseEntryTag[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? ORDER BY namespace ASC, tag ASC`)
      .all(entryId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByTag(tag: string, namespace = 'default'): DatabaseEntryTag[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE tag = ? AND namespace = ? ORDER BY entry_id ASC`,
      )
      .all(tag, namespace) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByNamespace(namespace: string): DatabaseEntryTag[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE namespace = ? ORDER BY tag ASC, entry_id ASC`)
      .all(namespace) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByEntryIdAndTag(
    entryId: string,
    tag: string,
    namespace = 'default',
  ): DatabaseEntryTag | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? AND tag = ? AND namespace = ?`)
      .get(entryId, tag, namespace) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  // ---- Find entry IDs by tags (for search) ----

  findEntryIdsByTags(tags: readonly string[], namespace = 'default'): string[] {
    if (tags.length === 0) return [];
    const placeholders = tags.map(() => '?').join(', ');
    const rows = this.db
      .prepare(
        `SELECT DISTINCT entry_id FROM ${this.tableName} WHERE tag IN (${placeholders}) AND namespace = ?`,
      )
      .all(...tags, namespace) as Record<string, unknown>[];
    return rows.map((r) => r['entry_id'] as string);
  }

  // ---- Create ----

  create(input: CreateDatabaseEntryTagInput): DatabaseEntryTag {
    const id = generateUuid();
    const now = nowIso();
    const namespace = input.namespace ?? 'default';

    // Check for duplicate
    const existing = this.findByEntryIdAndTag(input.entryId, input.tag, namespace);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_TAG_DUPLICATE,
        `Tag "${input.tag}" already exists for entry ${input.entryId} in namespace "${namespace}"`,
      );
    }

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, entry_id, tag, namespace, created_at)
        VALUES (?, ?, ?, ?, ?)
      `,
      )
      .run(id, input.entryId, input.tag, namespace, now);

    return assertDefined(
      this.findByEntryIdAndTag(input.entryId, input.tag, namespace),
      'Expected defined value (this.findByEntryIdAndTag(input.entryId, input.tag, namesp...) in database-entry-tag-repository.ts',
    );
  }

  // ---- Delete ----

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByEntryId(entryId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE entry_id = ?`).run(entryId);
  }

  deleteByEntryIdAndTag(entryId: string, tag: string, namespace = 'default'): void {
    this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE entry_id = ? AND tag = ? AND namespace = ?`)
      .run(entryId, tag, namespace);
  }

  // ---- Batch operations ----

  replaceTagsForEntry(
    entryId: string,
    tags: readonly Omit<CreateDatabaseEntryTagInput, 'entryId'>[],
  ): DatabaseEntryTag[] {
    // Delete all existing tags for this entry
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE entry_id = ?`).run(entryId);

    // Insert new tags
    const result: DatabaseEntryTag[] = [];
    for (const t of tags) {
      const namespace = t.namespace ?? 'default';
      const id = generateUuid();
      const now = nowIso();
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (id, entry_id, tag, namespace, created_at) VALUES (?, ?, ?, ?, ?)`,
        )
        .run(id, entryId, t.tag, namespace, now);
      result.push({
        id,
        entryId,
        tag: t.tag,
        namespace,
        createdAt: now,
      });
    }
    return result;
  }
}
