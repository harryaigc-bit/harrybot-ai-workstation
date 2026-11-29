/**
 * Character Expression Reference Repository (M08-A12)
 *
 * Data access layer for Character↔Expression reference relationships.
 * Stored in database.db (GLOBAL scope).
 *
 * Key constraints:
 *   No cross-DB FK — characterId/expressionId are soft references
 *   UNIQUE(character_id, expression_id) — one reference per pair
 *   Only one DEFAULT reference per character (enforced at service layer)
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  CharacterExpressionReference,
  CharacterExpressionSyncState,
} from '@hairuibo/shared-types';
import type {
  CreateCharacterExpressionReferenceInput,
  UpdateCharacterExpressionReferenceInput,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class CharacterExpressionReferenceRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_character_expression_reference';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): CharacterExpressionReference {
    return {
      id: row['id'] as string,
      characterId: row['character_id'] as string,
      expressionId: row['expression_id'] as string,
      referenceRole: row['reference_role'] as CharacterExpressionReference['referenceRole'],
      isDefault: row['is_default'] as number,
      priority: row['priority'] as number,
      notes: row['notes'] as string | null,
      syncState: (row['sync_state'] as CharacterExpressionSyncState | null) ?? 'CURRENT',
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): CharacterExpressionReference | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByCharacterAndExpression(
    characterId: string,
    expressionId: string,
  ): CharacterExpressionReference | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE character_id = ? AND expression_id = ?`)
      .get(characterId, expressionId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByCharacterId(characterId: string): CharacterExpressionReference[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE character_id = ? ORDER BY priority ASC, created_at ASC`,
      )
      .all(characterId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByExpressionId(expressionId: string): CharacterExpressionReference[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE expression_id = ? ORDER BY character_id ASC, priority ASC`,
      )
      .all(expressionId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findDefaultByCharacterId(characterId: string): CharacterExpressionReference | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE character_id = ? AND is_default = 1`)
      .get(characterId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByCharacterAndRole(characterId: string, role: string): CharacterExpressionReference[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE character_id = ? AND reference_role = ? ORDER BY priority ASC`,
      )
      .all(characterId, role) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Count ----

  countByExpressionId(expressionId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE expression_id = ?`)
      .get(expressionId) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  countByCharacterId(characterId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE character_id = ?`)
      .get(characterId) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  countDefaultByCharacterId(characterId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) as count FROM ${this.tableName} WHERE character_id = ? AND is_default = 1`,
      )
      .get(characterId) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  // ---- Create ----

  create(input: CreateCharacterExpressionReferenceInput): CharacterExpressionReference {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, character_id, expression_id, reference_role, is_default, priority, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.characterId,
        input.expressionId,
        input.referenceRole,
        input.isDefault ?? 0,
        input.priority ?? 0,
        input.notes ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in character-expression-reference-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateCharacterExpressionReferenceInput): CharacterExpressionReference {
    const existing = this.findById(id);
    if (!existing) {
      throw new Error(`CharacterExpressionReference not found: ${id}`);
    }

    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.referenceRole !== undefined) {
      sets.push('reference_role = ?');
      params.push(input.referenceRole);
    }
    if (input.isDefault !== undefined) {
      sets.push('is_default = ?');
      params.push(input.isDefault);
    }
    if (input.priority !== undefined) {
      sets.push('priority = ?');
      params.push(input.priority);
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes);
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
      'Expected defined value (this.findById(id)) in character-expression-reference-repository.ts',
    );
  }

  // ---- Delete ----

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByCharacterId(characterId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE character_id = ?`).run(characterId);
  }

  deleteByExpressionId(expressionId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE expression_id = ?`).run(expressionId);
  }

  // ---- Sync State (P0) ----

  /** Update the sync_state of a reference */
  updateSyncState(
    id: string,
    syncState: CharacterExpressionSyncState,
  ): CharacterExpressionReference | null {
    const now = nowIso();
    this.db
      .prepare(`UPDATE ${this.tableName} SET sync_state = ?, updated_at = ? WHERE id = ?`)
      .run(syncState, now, id);
    return this.findById(id);
  }

  /** Find all references by sync state */
  findBySyncState(syncState: CharacterExpressionSyncState): CharacterExpressionReference[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE sync_state = ? ORDER BY character_id ASC, priority ASC`,
      )
      .all(syncState) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Clear Default ----

  clearDefaultByCharacterId(characterId: string): void {
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET is_default = 0, updated_at = ? WHERE character_id = ? AND is_default = 1`,
      )
      .run(nowIso(), characterId);
  }
}
