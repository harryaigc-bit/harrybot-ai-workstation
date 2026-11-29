/**
 * Dialogue Case Repository (M08-A16)
 *
 * Data access layer for DialogueCase entities.
 * DialogueCase is the domain payload of DatabaseEntry(DIALOGUE).
 *
 * HARD CONSTRAINTS (enforced by Service, not Repository):
 * - DialogueCase is always owned by a DatabaseEntry(DIALOGUE)
 * - No second DatabaseEntry table or Version engine
 * - Cascade delete: DialogueCase → ParticipantSlots → Turns
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { DialogueCase } from '@hairuibo/shared-types';
import type { CreateDialogueCaseInput, UpdateDialogueCaseInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class DialogueCaseRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_dialogue_case';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): DialogueCase {
    return {
      id: row['id'] as string,
      entryId: row['entry_id'] as string,
      sourceType: row['source_type'] as string | null,
      sceneContext: row['scene_context'] as string | null,
      dramaticGoal: row['dramatic_goal'] as string | null,
      conflict: row['conflict'] as string | null,
      overallRhythm: row['overall_rhythm'] as string | null,
      emotionalArc: row['emotional_arc'] as string | null,
      dialogueStrategy: row['dialogue_strategy'] as string | null,
      performanceAnalysis: row['performance_analysis'] as string | null,
      promptAnalysis: row['prompt_analysis'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findAll(): DialogueCase[] {
    const rows = this.db.prepare(`SELECT * FROM ${this.tableName}`).all();
    return (rows as Record<string, unknown>[]).map((r) => this.mapRow(r));
  }

  findById(id: string): DialogueCase | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id);
    return row ? this.mapRow(row as Record<string, unknown>) : null;
  }

  existsById(id: string): boolean {
    const row = this.db.prepare(`SELECT 1 FROM ${this.tableName} WHERE id = ?`).get(id);
    return row !== undefined;
  }

  findByEntryId(entryId: string): DialogueCase | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ?`).get(entryId);
    return row ? this.mapRow(row as Record<string, unknown>) : null;
  }

  create(input: CreateDialogueCaseInput): DialogueCase {
    const id = generateUuid();
    const now = nowIso();
    // Official additive migrations retain the original required name column.
    // The parent entry owns the name; older A16-only schemas omit this column.
    const hasLegacyName = this.db
      .prepare(`PRAGMA table_info(${this.tableName})`)
      .all()
      .some((column) => (column as { name: string }).name === 'name');
    const legacyColumn = hasLegacyName ? ', name' : '';
    const legacyValue = hasLegacyName ? ', (SELECT name FROM t_database_entry WHERE id = ?)' : '';
    this.db
      .prepare(
        `
      INSERT INTO ${this.tableName} (
        id, entry_id, source_type, scene_context, dramatic_goal, conflict,
        overall_rhythm, emotional_arc, dialogue_strategy,
        performance_analysis, prompt_analysis, metadata,
        created_at, updated_at${legacyColumn}
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${legacyValue})
    `,
      )
      .run(
        id,
        input.entryId,
        input.sourceType ?? null,
        input.sceneContext ?? null,
        input.dramaticGoal ?? null,
        input.conflict ?? null,
        input.overallRhythm ?? null,
        input.emotionalArc ?? null,
        input.dialogueStrategy ?? null,
        input.performanceAnalysis ?? null,
        input.promptAnalysis ?? null,
        input.metadata ?? null,
        now,
        now,
        ...(hasLegacyName ? [input.entryId] : []),
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in dialogue-case-repository.ts',
    );
  }

  update(id: string, input: UpdateDialogueCaseInput): DialogueCase | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = nowIso();
    const sets: string[] = [];
    const values: unknown[] = [];

    if (input.sourceType !== undefined) {
      sets.push('source_type = ?');
      values.push(input.sourceType);
    }
    if (input.sceneContext !== undefined) {
      sets.push('scene_context = ?');
      values.push(input.sceneContext);
    }
    if (input.dramaticGoal !== undefined) {
      sets.push('dramatic_goal = ?');
      values.push(input.dramaticGoal);
    }
    if (input.conflict !== undefined) {
      sets.push('conflict = ?');
      values.push(input.conflict);
    }
    if (input.overallRhythm !== undefined) {
      sets.push('overall_rhythm = ?');
      values.push(input.overallRhythm);
    }
    if (input.emotionalArc !== undefined) {
      sets.push('emotional_arc = ?');
      values.push(input.emotionalArc);
    }
    if (input.dialogueStrategy !== undefined) {
      sets.push('dialogue_strategy = ?');
      values.push(input.dialogueStrategy);
    }
    if (input.performanceAnalysis !== undefined) {
      sets.push('performance_analysis = ?');
      values.push(input.performanceAnalysis);
    }
    if (input.promptAnalysis !== undefined) {
      sets.push('prompt_analysis = ?');
      values.push(input.promptAnalysis);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      values.push(input.metadata);
    }

    if (sets.length === 0) return existing;

    sets.push('updated_at = ?');
    values.push(now);
    values.push(id);

    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...values);
    return this.findById(id);
  }

  delete(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
    return result.changes > 0;
  }
}
