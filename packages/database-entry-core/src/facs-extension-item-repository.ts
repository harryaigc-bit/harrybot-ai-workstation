/**
 * FACS Extension Item Repository (M08-A10)
 *
 * Data access layer for FACSExtensionItem entities in database.db (GLOBAL scope).
 * Provides CRUD and query operations for individual extension items within a set.
 *
 * Repository handles: CRUD, query, mapping
 * Repository does NOT handle: mode validation, Canonical AU existence check, delete business guard
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { FACSExtensionItem } from '@hairuibo/shared-types';
import type { CreateFACSExtensionItemInput, UpdateFACSExtensionItemInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class FACSExtensionItemRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_facs_extension_item';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): FACSExtensionItem {
    return {
      id: row['id'] as string,
      extensionSetId: row['extension_set_id'] as string,
      mode: row['mode'] as 'OVERRIDE' | 'CUSTOM',
      baseAuNumber: row['base_au_number'] as string | null,
      customAuNumber: row['custom_au_number'] as string | null,
      name: row['name'] as string | null,
      laterality: row['laterality'] as string | null,
      facialRegion: row['facial_region'] as string | null,
      intensityDefinition: row['intensity_definition'] as string | null,
      muscleDescription: row['muscle_description'] as string | null,
      visibleDescription: row['visible_description'] as string | null,
      combinationRule: row['combination_rule'] as string | null,
      conflictIncompatibility: row['conflict_incompatibility'] as string | null,
      notes: row['notes'] as string | null,
      sourceMetadata: row['source_metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): FACSExtensionItem | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByExtensionSetId(extensionSetId: string): FACSExtensionItem[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE extension_set_id = ? ORDER BY created_at ASC`)
      .all(extensionSetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByBaseAuNumber(extensionSetId: string, baseAuNumber: string): FACSExtensionItem | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE extension_set_id = ? AND base_au_number = ? AND mode = 'OVERRIDE'`,
      )
      .get(extensionSetId, baseAuNumber) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByCustomAuNumber(extensionSetId: string, customAuNumber: string): FACSExtensionItem | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE extension_set_id = ? AND custom_au_number = ? AND mode = 'CUSTOM'`,
      )
      .get(extensionSetId, customAuNumber) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findOverridesBySet(extensionSetId: string): FACSExtensionItem[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE extension_set_id = ? AND mode = 'OVERRIDE' ORDER BY base_au_number ASC`,
      )
      .all(extensionSetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findCustomsBySet(extensionSetId: string): FACSExtensionItem[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE extension_set_id = ? AND mode = 'CUSTOM' ORDER BY custom_au_number ASC`,
      )
      .all(extensionSetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Create ----

  create(input: CreateFACSExtensionItemInput): FACSExtensionItem {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (
          id, extension_set_id, mode, base_au_number, custom_au_number,
          name, laterality, facial_region, intensity_definition,
          muscle_description, visible_description, combination_rule,
          conflict_incompatibility, notes, source_metadata,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.extensionSetId,
        input.mode,
        input.baseAuNumber ?? null,
        input.customAuNumber ?? null,
        input.name ?? null,
        input.laterality ?? null,
        input.facialRegion ?? null,
        input.intensityDefinition ?? null,
        input.muscleDescription ?? null,
        input.visibleDescription ?? null,
        input.combinationRule ?? null,
        input.conflictIncompatibility ?? null,
        input.notes ?? null,
        input.sourceMetadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in facs-extension-item-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateFACSExtensionItemInput): FACSExtensionItem {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.FACS_EXTENSION_ITEM_NOT_FOUND,
        `FACS Extension Item not found: ${id}`,
      );
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.mode !== undefined) {
      sets.push('mode = ?');
      params.push(input.mode);
    }
    if (input.baseAuNumber !== undefined) {
      sets.push('base_au_number = ?');
      params.push(input.baseAuNumber);
    }
    if (input.customAuNumber !== undefined) {
      sets.push('custom_au_number = ?');
      params.push(input.customAuNumber);
    }
    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.laterality !== undefined) {
      sets.push('laterality = ?');
      params.push(input.laterality);
    }
    if (input.facialRegion !== undefined) {
      sets.push('facial_region = ?');
      params.push(input.facialRegion);
    }
    if (input.intensityDefinition !== undefined) {
      sets.push('intensity_definition = ?');
      params.push(input.intensityDefinition);
    }
    if (input.muscleDescription !== undefined) {
      sets.push('muscle_description = ?');
      params.push(input.muscleDescription);
    }
    if (input.visibleDescription !== undefined) {
      sets.push('visible_description = ?');
      params.push(input.visibleDescription);
    }
    if (input.combinationRule !== undefined) {
      sets.push('combination_rule = ?');
      params.push(input.combinationRule);
    }
    if (input.conflictIncompatibility !== undefined) {
      sets.push('conflict_incompatibility = ?');
      params.push(input.conflictIncompatibility);
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes);
    }
    if (input.sourceMetadata !== undefined) {
      sets.push('source_metadata = ?');
      params.push(input.sourceMetadata);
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
      'Expected defined value (this.findById(id)) in facs-extension-item-repository.ts',
    );
  }

  // ---- Delete ----

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByExtensionSetId(extensionSetId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE extension_set_id = ?`).run(extensionSetId);
  }

  // ---- Count ----

  countByExtensionSetId(extensionSetId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE extension_set_id = ?`)
      .get(extensionSetId) as { count: number } | undefined;
    return row?.count ?? 0;
  }
}
