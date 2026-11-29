/**
 * FACS Extension Set Repository (M08-A10)
 *
 * Data access layer for FACSExtensionSet entities in database.db (GLOBAL scope).
 * Provides CRUD, query, and archive operations for FACS Extension Sets.
 *
 * Repository handles: CRUD, query, mapping
 * Repository does NOT handle: default uniqueness, Canonical validation, delete business guard, resolved merge
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { FACSExtensionSet } from '@hairuibo/shared-types';
import type { CreateFACSExtensionSetInput, UpdateFACSExtensionSetInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class FACSExtensionSetRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_facs_extension_set';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): FACSExtensionSet {
    return {
      id: row['id'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      isDefault: row['is_default'] as number,
      status: row['status'] as string,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      archivedAt: row['archived_at'] as string | null,
    };
  }

  // ---- Find ----

  findById(id: string): FACSExtensionSet | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByName(name: string): FACSExtensionSet | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE name = ?`).get(name) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findAll(): FACSExtensionSet[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} ORDER BY created_at ASC`)
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findActive(): FACSExtensionSet[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE status = 'ACTIVE' ORDER BY created_at ASC`)
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findArchived(): FACSExtensionSet[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE status = 'ARCHIVED' ORDER BY created_at ASC`)
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findDefault(): FACSExtensionSet | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE is_default = 1 AND status = 'ACTIVE'`)
      .get() as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  // ---- Create ----

  create(input: CreateFACSExtensionSetInput): FACSExtensionSet {
    // Check for name conflict
    const existing = this.findByName(input.name);
    if (existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NAME_CONFLICT,
        `FACS Extension Set with name "${input.name}" already exists`,
      );
    }

    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, name, description, is_default, status, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)
      `,
      )
      .run(
        id,
        input.name,
        input.description ?? null,
        input.isDefault ?? 0,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in facs-extension-set-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateFACSExtensionSetInput): FACSExtensionSet {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NOT_FOUND,
        `FACS Extension Set not found: ${id}`,
      );
    }

    // Check name conflict if changing
    if (input.name !== undefined && input.name !== existing.name) {
      const conflict = this.findByName(input.name);
      if (conflict) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_SET_NAME_CONFLICT,
          `FACS Extension Set with name "${input.name}" already exists`,
        );
      }
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
    }
    if (input.isDefault !== undefined) {
      sets.push('is_default = ?');
      params.push(input.isDefault);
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
      'Expected defined value (this.findById(id)) in facs-extension-set-repository.ts',
    );
  }

  // ---- Archive ----

  archive(id: string): void {
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET status = 'ARCHIVED', archived_at = ?, updated_at = ? WHERE id = ?`,
      )
      .run(now, now, id);
  }

  // ---- Delete (hard delete, use with caution) ----

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  // ---- Default Management ----

  /** Clear all default flags (set is_default=0 for all sets) */
  clearAllDefaults(): void {
    this.db
      .prepare(`UPDATE ${this.tableName} SET is_default = 0, updated_at = ? WHERE is_default = 1`)
      .run(nowIso());
  }

  /** Set a specific set as default */
  setDefault(id: string): void {
    this.db
      .prepare(`UPDATE ${this.tableName} SET is_default = 1, updated_at = ? WHERE id = ?`)
      .run(nowIso(), id);
  }

  /** Clear default flag for a specific set */
  clearDefault(id: string): void {
    this.db
      .prepare(`UPDATE ${this.tableName} SET is_default = 0, updated_at = ? WHERE id = ?`)
      .run(nowIso(), id);
  }

  // ---- Count ----

  countActive(): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE status = 'ACTIVE'`)
      .get() as { count: number } | undefined;
    return row?.count ?? 0;
  }
}
