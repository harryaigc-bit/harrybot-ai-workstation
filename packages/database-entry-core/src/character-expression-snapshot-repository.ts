/**
 * Character Expression Snapshot Repository (M08-A12 P0)
 *
 * Data access layer for Character Expression Snapshots.
 * Stores frozen resolved Expression state per Character binding.
 *
 * Key constraints:
 *   One snapshot per reference (latest is the active one)
 *   Snapshot payload contains ResolvedExpressionPerformance JSON
 *   Source checksum tracks the Expression version at snapshot time
 *   CASCADE delete when reference is deleted
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { CharacterExpressionSnapshot } from '@hairuibo/shared-types';
import type { CreateCharacterExpressionSnapshotInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class CharacterExpressionSnapshotRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_character_expression_snapshot';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): CharacterExpressionSnapshot {
    return {
      id: row['id'] as string,
      referenceId: row['reference_id'] as string,
      characterId: row['character_id'] as string,
      expressionId: row['expression_id'] as string,
      sourceVersionId: row['source_version_id'] as string | null,
      sourceChecksum: row['source_checksum'] as string,
      snapshotChecksum: row['snapshot_checksum'] as string,
      snapshotPayload: row['snapshot_payload'] as string,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): CharacterExpressionSnapshot | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByReferenceId(referenceId: string): CharacterExpressionSnapshot | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE reference_id = ? ORDER BY created_at DESC LIMIT 1`,
      )
      .get(referenceId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByCharacterId(characterId: string): CharacterExpressionSnapshot[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE character_id = ? ORDER BY created_at DESC`)
      .all(characterId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByExpressionId(expressionId: string): CharacterExpressionSnapshot[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE expression_id = ? ORDER BY created_at DESC`)
      .all(expressionId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findAllByReferenceId(referenceId: string): CharacterExpressionSnapshot[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE reference_id = ? ORDER BY created_at DESC`)
      .all(referenceId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Create ----

  create(input: CreateCharacterExpressionSnapshotInput): CharacterExpressionSnapshot {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, reference_id, character_id, expression_id, source_version_id, source_checksum, snapshot_checksum, snapshot_payload, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.referenceId,
        input.characterId,
        input.expressionId,
        input.sourceVersionId ?? null,
        input.sourceChecksum,
        input.snapshotChecksum,
        input.snapshotPayload,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in character-expression-snapshot-repository.ts',
    );
  }

  // ---- Delete ----

  deleteById(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByReferenceId(referenceId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE reference_id = ?`).run(referenceId);
  }

  deleteByCharacterId(characterId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE character_id = ?`).run(characterId);
  }
}
