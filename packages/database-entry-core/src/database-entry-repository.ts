/**
 * Database Entry Repository
 *
 * Data access layer for DatabaseEntry entities in database.db (GLOBAL scope).
 * Provides CRUD, filtering, search, and soft-delete operations.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  DatabaseEntry,
  CreateDatabaseEntryInput,
  UpdateDatabaseEntryInput,
  DatabaseEntryListFilter,
  DatabaseEntrySearchQuery,
  DatabaseEntryVersionInfo,
  DatabaseEntrySourceIdentity,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class DatabaseEntryRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_database_entry';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): DatabaseEntry {
    return {
      id: row['id'] as string,
      entryType: (row['entry_type'] as string) || (row['category'] as string),
      category: row['category'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      contentJson: row['content_json'] as string | null,
      sourceIdentity:
        (row['source_identity'] as DatabaseEntrySourceIdentity | null) ?? 'USER_CREATED',
      sourceType: row['source_type'] as string | null,
      sourceVersion: row['source_version'] as string | null,
      sourceFingerprint: row['source_fingerprint'] as string | null,
      isBuiltIn: row['is_built_in'] as number,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string, includeDeleted = false): DatabaseEntry | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? ${includeDeleted ? '' : 'AND deleted_at IS NULL'}`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByName(name: string): DatabaseEntry | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE name = ? AND deleted_at IS NULL`)
      .get(name) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByCategory(category: string): DatabaseEntry[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE category = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(category) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- List with filter ----

  list(filter: DatabaseEntryListFilter): { entries: DatabaseEntry[]; total: number } {
    const conditions: string[] = ['deleted_at IS NULL'];
    const params: unknown[] = [];

    if (filter.entryType) {
      conditions.push('entry_type = ?');
      params.push(filter.entryType);
    }
    if (filter.category) {
      conditions.push('category = ?');
      params.push(filter.category);
    }
    if (filter.nameContains) {
      conditions.push('name LIKE ?');
      params.push(`%${filter.nameContains}%`);
    }
    if (filter.isBuiltIn !== undefined) {
      conditions.push('is_built_in = ?');
      params.push(filter.isBuiltIn);
    }

    const whereClause = conditions.join(' AND ');

    const countRow = this.db
      .prepare(`SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${whereClause}`)
      .get(...params) as { total: number };

    const limitClause = filter.limit !== undefined ? ' LIMIT ?' : filter.offset ? ' LIMIT -1' : '';
    const offsetClause = filter.offset ? ` OFFSET ?` : '';
    const dataParams = [...params];
    if (filter.limit !== undefined) dataParams.push(filter.limit);
    if (filter.offset) dataParams.push(filter.offset);

    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE ${whereClause} ORDER BY sort_order ASC, name ASC${limitClause}${offsetClause}`,
      )
      .all(...dataParams) as Record<string, unknown>[];

    return {
      entries: rows.map((r) => this.mapRow(r)),
      total: countRow.total,
    };
  }

  // ---- Search (text search across name, description, category) ----

  search(query: DatabaseEntrySearchQuery): { entries: DatabaseEntry[]; total: number } {
    const conditions: string[] = [
      'deleted_at IS NULL',
      '(name LIKE ? OR description LIKE ? OR category LIKE ?)',
    ];
    const searchPattern = `%${query.text}%`;
    const params: unknown[] = [searchPattern, searchPattern, searchPattern];

    if (query.entryType) {
      conditions.push('entry_type = ?');
      params.push(query.entryType);
    }
    if (query.category) {
      conditions.push('category = ?');
      params.push(query.category);
    }
    // M08-A25: Tag search with AND semantics (all tags must match)
    // Uses EXISTS subquery to avoid JOIN duplicates
    if (query.tags && query.tags.length > 0) {
      for (const tag of query.tags) {
        conditions.push(
          `EXISTS (SELECT 1 FROM t_database_entry_tag WHERE entry_id = ${this.tableName}.id AND tag = ?)`,
        );
        params.push(tag);
      }
    }

    const whereClause = conditions.join(' AND ');
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    const countRow = this.db
      .prepare(`SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${whereClause}`)
      .get(...params) as { total: number };

    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE ${whereClause} ORDER BY sort_order ASC, name ASC LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as Record<string, unknown>[];

    return {
      entries: rows.map((r) => this.mapRow(r)),
      total: countRow.total,
    };
  }

  // ---- Create ----

  create(input: CreateDatabaseEntryInput): DatabaseEntry {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, entry_type, category, name, description, content_json, source_identity, source_type, source_version, source_fingerprint, is_built_in, sort_order, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.entryType || input.category,
        input.category,
        input.name,
        input.description ?? null,
        input.contentJson ?? null,
        input.sourceIdentity ?? 'USER_CREATED',
        input.sourceType ?? null,
        input.sourceVersion ?? null,
        input.sourceFingerprint ?? null,
        input.isBuiltIn ?? 0,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in database-entry-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateDatabaseEntryInput): DatabaseEntry {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_NOT_FOUND,
        `DatabaseEntry not found: ${id}`,
      );
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.category !== undefined) {
      sets.push('category = ?');
      params.push(input.category);
    }
    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
    }
    if (input.contentJson !== undefined) {
      sets.push('content_json = ?');
      params.push(input.contentJson);
    }
    if (input.sourceIdentity !== undefined) {
      sets.push('source_identity = ?');
      params.push(input.sourceIdentity);
    }
    if (input.sourceType !== undefined) {
      sets.push('source_type = ?');
      params.push(input.sourceType);
    }
    if (input.sourceVersion !== undefined) {
      sets.push('source_version = ?');
      params.push(input.sourceVersion);
    }
    if (input.sourceFingerprint !== undefined) {
      sets.push('source_fingerprint = ?');
      params.push(input.sourceFingerprint);
    }
    if (input.isBuiltIn !== undefined) {
      sets.push('is_built_in = ?');
      params.push(input.isBuiltIn);
    }
    if (input.sortOrder !== undefined) {
      sets.push('sort_order = ?');
      params.push(input.sortOrder);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
    }

    if (sets.length === 0) {
      return existing;
    }

    sets.push('updated_at = ?');
    params.push(now);
    params.push(id);

    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in database-entry-repository.ts',
    );
  }

  // ---- Soft Delete ----

  softDelete(id: string): void {
    const now = nowIso();
    this.db
      .prepare(`UPDATE ${this.tableName} SET deleted_at = ?, updated_at = ? WHERE id = ?`)
      .run(now, now, id);
  }

  // ---- Hard Delete ----

  hardDelete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  // ---- Version/Source ----

  getVersionInfo(id: string): DatabaseEntryVersionInfo | null {
    const row = this.db
      .prepare(
        `SELECT id, source_identity, source_type, source_version, source_fingerprint, updated_at FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`,
      )
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      id: row['id'] as string,
      sourceIdentity:
        (row['source_identity'] as DatabaseEntrySourceIdentity | null) ?? 'USER_CREATED',
      sourceType: row['source_type'] as string | null,
      sourceVersion: row['source_version'] as string | null,
      sourceFingerprint: row['source_fingerprint'] as string | null,
      updatedAt: row['updated_at'] as string,
    };
  }
}
