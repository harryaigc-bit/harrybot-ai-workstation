/**
 * Expression Repository (M08-A11 Enhanced)
 *
 * Data access layer for Expression entities in database.db (GLOBAL scope).
 * Provides CRUD, search, and soft-delete operations for facial expressions.
 *
 * M08-A11: Enhanced with mode, extensionSetId, gaze/blink/lips/jaw,
 * emotion/narrative context, performance/prompt descriptions.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { Expression, ExpressionMode } from '@hairuibo/shared-types';
import type { CreateExpressionInput, UpdateExpressionInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ExpressionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_expression';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): Expression {
    return {
      id: row['id'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      category: row['category'] as string | null,
      facsCompositionJson: row['facs_composition_json'] as string | null,
      contentJson: row['content_json'] as string | null,
      isBuiltIn: row['is_built_in'] as number,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      // M08-A11 fields
      entryId: (row['entry_id'] as string | null) ?? null,
      mode: ((row['mode'] as string | null) ?? 'STATIC') as ExpressionMode,
      extensionSetId: row['extension_set_id'] as string | null,
      facialRegion: row['facial_region'] as string | null,
      gazeDirection: row['gaze_direction'] as string | null,
      gazeIntensity: row['gaze_intensity'] as number | null,
      gazeNotes: row['gaze_notes'] as string | null,
      blinkMode: row['blink_mode'] as string | null,
      blinkRate: row['blink_rate'] as number | null,
      blinkNotes: row['blink_notes'] as string | null,
      lipsState: row['lips_state'] as string | null,
      lipsIntensity: row['lips_intensity'] as number | null,
      lipsNotes: row['lips_notes'] as string | null,
      jawState: row['jaw_state'] as string | null,
      jawIntensity: row['jaw_intensity'] as number | null,
      jawNotes: row['jaw_notes'] as string | null,
      emotionContext: row['emotion_context'] as string | null,
      narrativeContext: row['narrative_context'] as string | null,
      performanceDescription: row['performance_description'] as string | null,
      promptDescription: row['prompt_description'] as string | null,
    };
  }

  // ---- Find ----

  findById(id: string): Expression | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByName(name: string): Expression | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE name = ? AND deleted_at IS NULL`)
      .get(name) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByCategory(category: string): Expression[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE category = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(category) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findAll(): Expression[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  /** Find expressions by entryId (A33: for delete guard domain children) */
  findByEntryId(entryId: string): Expression[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE entry_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(entryId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  /** Find expressions by extensionSetId */
  findByExtensionSetId(extensionSetId: string): Expression[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE extension_set_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(extensionSetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  /** Count expressions referencing an extensionSetId (for A10 referenceCount) */
  countByExtensionSetId(extensionSetId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) as count FROM ${this.tableName} WHERE extension_set_id = ? AND deleted_at IS NULL`,
      )
      .get(extensionSetId) as { count: number } | undefined;
    return row?.count ?? 0;
  }

  /** Find expressions by mode */
  findByMode(mode: string): Expression[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE mode = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(mode) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Create ----

  create(input: CreateExpressionInput): Expression {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (
          id, name, description, category, facs_composition_json, content_json,
          is_built_in, sort_order, metadata, created_at, updated_at,
          entry_id, mode, extension_set_id, facial_region,
          gaze_direction, gaze_intensity, gaze_notes,
          blink_mode, blink_rate, blink_notes,
          lips_state, lips_intensity, lips_notes,
          jaw_state, jaw_intensity, jaw_notes,
          emotion_context, narrative_context,
          performance_description, prompt_description
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.name,
        input.description ?? null,
        input.category ?? null,
        input.facsCompositionJson ?? null,
        input.contentJson ?? null,
        input.isBuiltIn ?? 0,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
        input.entryId ?? null,
        input.mode ?? 'STATIC',
        input.extensionSetId ?? null,
        input.facialRegion ?? null,
        input.gazeDirection ?? null,
        input.gazeIntensity ?? null,
        input.gazeNotes ?? null,
        input.blinkMode ?? null,
        input.blinkRate ?? null,
        input.blinkNotes ?? null,
        input.lipsState ?? null,
        input.lipsIntensity ?? null,
        input.lipsNotes ?? null,
        input.jawState ?? null,
        input.jawIntensity ?? null,
        input.jawNotes ?? null,
        input.emotionContext ?? null,
        input.narrativeContext ?? null,
        input.performanceDescription ?? null,
        input.promptDescription ?? null,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in expression-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateExpressionInput): Expression {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.EXPRESSION_NOT_FOUND,
        `Expression not found: ${id}`,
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
    if (input.facsCompositionJson !== undefined) {
      sets.push('facs_composition_json = ?');
      params.push(input.facsCompositionJson);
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
    // M08-A11 fields
    if (input.mode !== undefined) {
      sets.push('mode = ?');
      params.push(input.mode);
    }
    if (input.extensionSetId !== undefined) {
      sets.push('extension_set_id = ?');
      params.push(input.extensionSetId);
    }
    if (input.facialRegion !== undefined) {
      sets.push('facial_region = ?');
      params.push(input.facialRegion);
    }
    if (input.gazeDirection !== undefined) {
      sets.push('gaze_direction = ?');
      params.push(input.gazeDirection);
    }
    if (input.gazeIntensity !== undefined) {
      sets.push('gaze_intensity = ?');
      params.push(input.gazeIntensity);
    }
    if (input.gazeNotes !== undefined) {
      sets.push('gaze_notes = ?');
      params.push(input.gazeNotes);
    }
    if (input.blinkMode !== undefined) {
      sets.push('blink_mode = ?');
      params.push(input.blinkMode);
    }
    if (input.blinkRate !== undefined) {
      sets.push('blink_rate = ?');
      params.push(input.blinkRate);
    }
    if (input.blinkNotes !== undefined) {
      sets.push('blink_notes = ?');
      params.push(input.blinkNotes);
    }
    if (input.lipsState !== undefined) {
      sets.push('lips_state = ?');
      params.push(input.lipsState);
    }
    if (input.lipsIntensity !== undefined) {
      sets.push('lips_intensity = ?');
      params.push(input.lipsIntensity);
    }
    if (input.lipsNotes !== undefined) {
      sets.push('lips_notes = ?');
      params.push(input.lipsNotes);
    }
    if (input.jawState !== undefined) {
      sets.push('jaw_state = ?');
      params.push(input.jawState);
    }
    if (input.jawIntensity !== undefined) {
      sets.push('jaw_intensity = ?');
      params.push(input.jawIntensity);
    }
    if (input.jawNotes !== undefined) {
      sets.push('jaw_notes = ?');
      params.push(input.jawNotes);
    }
    if (input.emotionContext !== undefined) {
      sets.push('emotion_context = ?');
      params.push(input.emotionContext);
    }
    if (input.narrativeContext !== undefined) {
      sets.push('narrative_context = ?');
      params.push(input.narrativeContext);
    }
    if (input.performanceDescription !== undefined) {
      sets.push('performance_description = ?');
      params.push(input.performanceDescription);
    }
    if (input.promptDescription !== undefined) {
      sets.push('prompt_description = ?');
      params.push(input.promptDescription);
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
      'Expected defined value (this.findById(id)) in expression-repository.ts',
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
