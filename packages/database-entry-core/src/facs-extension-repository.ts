/**
 * FACS Extension Repository
 *
 * Data access layer for FACSExtension entities in database.db (GLOBAL scope).
 * Provides CRUD and soft-delete operations for FACS extension definitions.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { FACSExtension, CreateFACSExtensionInput, UpdateFACSExtensionInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class FACSExtensionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_facs_extension';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): FACSExtension {
    return {
      id: row['id'] as string,
      baseAuNumber: row['base_au_number'] as string | null,
      name: row['name'] as string,
      description: row['description'] as string | null,
      contentJson: row['content_json'] as string | null,
      isBuiltIn: row['is_built_in'] as number,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): FACSExtension | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByBaseAuNumber(baseAuNumber: string): FACSExtension[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE base_au_number = ? AND deleted_at IS NULL ORDER BY sort_order ASC`,
      )
      .all(baseAuNumber) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findAll(): FACSExtension[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY sort_order ASC`)
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Create ----

  create(input: CreateFACSExtensionInput): FACSExtension {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, base_au_number, name, description, content_json, is_built_in, sort_order, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.baseAuNumber,
        input.name,
        input.description ?? null,
        input.contentJson ?? null,
        input.isBuiltIn ?? 0,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in facs-extension-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateFACSExtensionInput): FACSExtension {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_NOT_FOUND,
        `FACS Extension not found: ${id}`,
      );
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.baseAuNumber !== undefined) {
      sets.push('base_au_number = ?');
      params.push(input.baseAuNumber);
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
      'Expected defined value (this.findById(id)) in facs-extension-repository.ts',
    );
  }

  // ---- Soft Delete ----

  softDelete(id: string): void {
    const now = nowIso();
    this.db
      .prepare(`UPDATE ${this.tableName} SET deleted_at = ?, updated_at = ? WHERE id = ?`)
      .run(now, now, id);
  }
}
