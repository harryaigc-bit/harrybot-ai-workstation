/**
 * Action Repository (M08-A13)
 *
 * Data access layer for Action entities in database.db (GLOBAL scope).
 * Provides CRUD, search by category/mode/bodyPart, and soft-delete operations.
 *
 * M08-A13 Architecture Fix:
 * - bodyParts: t_action_body_part is the SINGLE SOURCE OF TRUTH
 * - t_action.body_parts JSON column is DEPRECATED (retained in migration for compat, not read/written)
 * - Action.bodyParts populated from join table at read time
 * - Asset reference CRUD removed (consolidated to ActionAssetReferenceRepository)
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { Action, ActionMode, ActionBodyPart } from '@hairuibo/shared-types';
import type { CreateActionInput, UpdateActionInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action';
  private readonly bodyPartTableName = 't_action_body_part';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  /**
   * Map a DB row to an Action domain object.
   * bodyParts is populated from the t_action_body_part join table (single source of truth).
   * The deprecated t_action.body_parts JSON column is NOT read.
   */
  private mapRow(row: Record<string, unknown>, bodyParts: readonly ActionBodyPart[] = []): Action {
    return {
      id: row['id'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      category: row['category'] as string | null,
      bodyRegion: row['body_region'] as string | null,
      contentJson: row['content_json'] as string | null,
      isBuiltIn: row['is_built_in'] as number,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      // M08-A13 fields
      entryId: row['entry_id'] as string | null,
      mode: ((row['mode'] as string) || 'SINGLE') as ActionMode,
      bodyParts, // From t_action_body_part join table (single source of truth)
      emotionContext: row['emotion_context'] as string | null,
      promptDescription: row['prompt_description'] as string | null,
    };
  }

  /**
   * Query body parts for a single action from the join table.
   */
  private getBodyPartsForAction(actionId: string): ActionBodyPart[] {
    const rows = this.db
      .prepare(
        `SELECT body_part FROM ${this.bodyPartTableName} WHERE action_id = ? ORDER BY body_part ASC`,
      )
      .all(actionId) as Record<string, unknown>[];
    return rows.map((r) => r['body_part'] as ActionBodyPart);
  }

  /**
   * Batch-load body parts for multiple actions (avoids N+1 for list queries).
   * Returns a Map<actionId, ActionBodyPart[]>.
   */
  private batchLoadBodyParts(actionIds: readonly string[]): Map<string, ActionBodyPart[]> {
    const result = new Map<string, ActionBodyPart[]>();
    if (actionIds.length === 0) return result;

    // Initialize empty arrays for all IDs
    for (const id of actionIds) {
      result.set(id, []);
    }

    // Batch query with IN clause
    const placeholders = actionIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT action_id, body_part FROM ${this.bodyPartTableName} WHERE action_id IN (${placeholders}) ORDER BY body_part ASC`,
      )
      .all(...actionIds) as Record<string, unknown>[];

    for (const row of rows) {
      const actionId = row['action_id'] as string;
      const bodyPart = row['body_part'] as ActionBodyPart;
      assertDefined(
        result.get(actionId),
        'Expected defined value (result.get(actionId)) in action-repository.ts',
      ).push(bodyPart);
    }

    return result;
  }

  // ---- Find ----

  findById(id: string): Action | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    if (!row) return null;
    const bodyParts = this.getBodyPartsForAction(id);
    return this.mapRow(row, bodyParts);
  }

  findByName(name: string): Action | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE name = ? AND deleted_at IS NULL`)
      .get(name) as Record<string, unknown> | undefined;
    if (!row) return null;
    const bodyParts = this.getBodyPartsForAction(row['id'] as string);
    return this.mapRow(row, bodyParts);
  }

  findByCategory(category: string): Action[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE category = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(category) as Record<string, unknown>[];
    return this.mapRowsWithBodyParts(rows);
  }

  findByBodyRegion(bodyRegion: string): Action[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE body_region = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(bodyRegion) as Record<string, unknown>[];
    return this.mapRowsWithBodyParts(rows);
  }

  findByMode(mode: string): Action[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE mode = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(mode) as Record<string, unknown>[];
    return this.mapRowsWithBodyParts(rows);
  }

  findByBodyPart(bodyPart: string): Action[] {
    const rows = this.db
      .prepare(
        `
        SELECT a.* FROM ${this.tableName} a
        INNER JOIN ${this.bodyPartTableName} abp ON a.id = abp.action_id
        WHERE abp.body_part = ? AND a.deleted_at IS NULL
        ORDER BY a.sort_order ASC, a.name ASC
      `,
      )
      .all(bodyPart) as Record<string, unknown>[];
    return this.mapRowsWithBodyParts(rows);
  }

  findByEntryId(entryId: string): Action | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? AND deleted_at IS NULL`)
      .get(entryId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const bodyParts = this.getBodyPartsForAction(row['id'] as string);
    return this.mapRow(row, bodyParts);
  }

  findAll(): Action[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all() as Record<string, unknown>[];
    return this.mapRowsWithBodyParts(rows);
  }

  /**
   * Helper: map multiple rows with batch-loaded body parts.
   */
  private mapRowsWithBodyParts(rows: Record<string, unknown>[]): Action[] {
    if (rows.length === 0) return [];
    const actionIds = rows.map((r) => r['id'] as string);
    const bodyPartsMap = this.batchLoadBodyParts(actionIds);
    return rows.map((r) => this.mapRow(r, bodyPartsMap.get(r['id'] as string) ?? []));
  }

  // ---- Body Parts ----

  getBodyParts(actionId: string): string[] {
    const rows = this.db
      .prepare(
        `SELECT body_part FROM ${this.bodyPartTableName} WHERE action_id = ? ORDER BY body_part ASC`,
      )
      .all(actionId) as Record<string, unknown>[];
    return rows.map((r) => r['body_part'] as string);
  }

  setBodyParts(actionId: string, bodyParts: readonly string[]): void {
    // Delete existing
    this.db.prepare(`DELETE FROM ${this.bodyPartTableName} WHERE action_id = ?`).run(actionId);

    // Insert new
    const insert = this.db.prepare(
      `INSERT INTO ${this.bodyPartTableName} (id, action_id, body_part, created_at) VALUES (?, ?, ?, ?)`,
    );
    const now = nowIso();
    for (const bp of bodyParts) {
      insert.run(generateUuid(), actionId, bp, now);
    }
  }

  // ---- Create ----

  create(input: CreateActionInput): Action {
    const id = generateUuid();
    const now = nowIso();
    const mode = input.mode ?? 'SINGLE';

    // Insert into t_action — body_parts column is DEPRECATED, write NULL
    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, name, description, category, body_region, content_json, is_built_in, sort_order, metadata, created_at, updated_at, entry_id, mode, body_parts, emotion_context, prompt_description)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.name,
        input.description ?? null,
        input.category ?? null,
        input.bodyRegion ?? null,
        input.contentJson ?? null,
        input.isBuiltIn ?? 0,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
        input.entryId ?? null,
        mode,
        null, // body_parts column DEPRECATED — single source of truth is t_action_body_part
        input.emotionContext ?? null,
        input.promptDescription ?? null,
      );

    // Insert body parts into join table (single source of truth)
    if (input.bodyParts && input.bodyParts.length > 0) {
      this.setBodyParts(id, input.bodyParts);
    }

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateActionInput): Action {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_NOT_FOUND,
        `Action not found: ${id}`,
      );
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
    if (input.category !== undefined) {
      sets.push('category = ?');
      params.push(input.category);
    }
    if (input.bodyRegion !== undefined) {
      sets.push('body_region = ?');
      params.push(input.bodyRegion);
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
    // M08-A13 fields
    if (input.mode !== undefined) {
      sets.push('mode = ?');
      params.push(input.mode);
    }
    // body_parts column is DEPRECATED — do NOT write to it
    if (input.emotionContext !== undefined) {
      sets.push('emotion_context = ?');
      params.push(input.emotionContext);
    }
    if (input.promptDescription !== undefined) {
      sets.push('prompt_description = ?');
      params.push(input.promptDescription);
    }

    if (sets.length === 0 && input.bodyParts === undefined) {
      return existing;
    }

    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(now);
      params.push(id);

      this.db
        .prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`)
        .run(...params);
    }

    // Update body parts join table if provided (single source of truth)
    if (input.bodyParts !== undefined) {
      this.setBodyParts(id, input.bodyParts);
    }

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-repository.ts',
    );
  }

  // ---- Soft Delete / Archive ----

  softDelete(id: string): void {
    const now = nowIso();
    this.db
      .prepare(`UPDATE ${this.tableName} SET deleted_at = ?, updated_at = ? WHERE id = ?`)
      .run(now, now, id);
  }

  findByIdIncludingArchived(id: string): Action | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!row) return null;
    const bodyParts = this.getBodyPartsForAction(id);
    return this.mapRow(row, bodyParts);
  }
}
