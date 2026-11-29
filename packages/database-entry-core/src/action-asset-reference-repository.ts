/**
 * Action Asset Reference Repository (M08-A13)
 *
 * Data access layer for ActionAssetReference entities.
 * Links Action to M04 Asset with role semantics.
 * All media goes through Asset Engine — no BLOB, no file path.
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ActionAssetReference } from '@hairuibo/shared-types';
import type { CreateActionAssetReferenceInput, UpdateActionAssetReferenceInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionAssetReferenceRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action_asset_reference';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ActionAssetReference {
    return {
      id: row['id'] as string,
      actionId: row['action_id'] as string,
      assetId: row['asset_id'] as string,
      role: row['role'] as ActionAssetReference['role'],
      notes: row['notes'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ActionAssetReference | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByActionId(actionId: string): ActionAssetReference[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE action_id = ? ORDER BY created_at ASC`)
      .all(actionId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  create(input: CreateActionAssetReferenceInput): ActionAssetReference {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, action_id, asset_id, role, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(id, input.actionId, input.assetId, input.role, input.notes ?? null, now, now);

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-asset-reference-repository.ts',
    );
  }

  update(id: string, input: UpdateActionAssetReferenceInput): ActionAssetReference {
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.role !== undefined) {
      sets.push('role = ?');
      params.push(input.role);
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes);
    }

    if (sets.length === 0) {
      return assertDefined(
        this.findById(id),
        'Expected defined value (this.findById(id)) in action-asset-reference-repository.ts',
      );
    }

    sets.push('updated_at = ?');
    params.push(now);
    params.push(id);

    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-asset-reference-repository.ts',
    );
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }
}
