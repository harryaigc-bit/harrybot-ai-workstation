/**
 * Script Reference Repository (M07)
 *
 * CRUD operations for the t_script_reference table.
 * Follows the pattern from StorySceneRepository (M06).
 *
 * References are soft links to M06 entities (characters, locations, assets, props, scenes).
 * Validation happens at the service layer only.
 *
 * Uses row['column'] bracket notation for TS4111 compatibility.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  ScriptReference,
  CreateScriptReferenceInput,
  UpdateScriptReferenceInput,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ScriptReferenceRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_script_reference';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): ScriptReference {
    return {
      id: row['id'] as string,
      documentId: row['document_id'] as string,
      blockId: row['block_id'] as string | null,
      entityType: row['entity_type'] as ScriptReference['entityType'],
      entityId: row['entity_id'] as string,
      startOffset: row['start_offset'] as number | null,
      endOffset: row['end_offset'] as number | null,
      displayText: row['display_text'] as string | null,
      metadataJson: row['metadata_json'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  listByDocument(documentId: string): ScriptReference[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE document_id = ? ORDER BY created_at ASC`)
      .all(documentId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  findById(id: string): ScriptReference | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row === undefined ? null : this.mapRow(row);
  }

  listByBlock(blockId: string): ScriptReference[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE block_id = ? ORDER BY start_offset ASC`)
      .all(blockId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  findByEntity(entityType: string, entityId: string): ScriptReference[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE entity_type = ? AND entity_id = ? ORDER BY created_at ASC`,
      )
      .all(entityType, entityId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  // ---- Create ----

  insert(input: CreateScriptReferenceInput): ScriptReference {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, document_id, block_id, entity_type, entity_id, start_offset, end_offset, display_text, metadata_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.documentId,
        input.blockId ?? null,
        input.entityType,
        input.entityId,
        input.startOffset ?? null,
        input.endOffset ?? null,
        input.displayText ?? null,
        input.metadataJson ?? null,
        now,
        now,
      );

    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return this.mapRow(
      assertDefined(row, 'Expected defined value (row) in script-reference-repository.ts'),
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateScriptReferenceInput): ScriptReference {
    const existing = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `ScriptReference not found: ${id}`, {
        id,
      });
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.blockId !== undefined) {
      sets.push('block_id = ?');
      params.push(input.blockId);
    }
    if (input.startOffset !== undefined) {
      sets.push('start_offset = ?');
      params.push(input.startOffset);
    }
    if (input.endOffset !== undefined) {
      sets.push('end_offset = ?');
      params.push(input.endOffset);
    }
    if (input.displayText !== undefined) {
      sets.push('display_text = ?');
      params.push(input.displayText);
    }
    if (input.metadataJson !== undefined) {
      sets.push('metadata_json = ?');
      params.push(input.metadataJson);
    }

    if (sets.length === 0) {
      return this.mapRow(existing);
    }

    sets.push('updated_at = ?');
    params.push(nowIso());
    params.push(id);

    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);

    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return this.mapRow(
      assertDefined(row, 'Expected defined value (row) in script-reference-repository.ts'),
    );
  }

  // ---- Delete ----

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByDocument(documentId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE document_id = ?`).run(documentId);
  }

  deleteByBlock(blockId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE block_id = ?`).run(blockId);
  }
}
