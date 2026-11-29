/**
 * TemplateInteractionPoint Repository (M08-A25)
 */

import type Database from 'better-sqlite3';
import { generateUuid } from '@hairuibo/database';
import type { TemplateInteractionPoint, CreateTemplateInteractionPointInput } from './types';

export class TemplateInteractionPointRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_template_interaction_point';
  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemplateInteractionPoint {
    return {
      id: row['id'] as string,
      presetId: row['preset_id'] as string,
      positionX: row['position_x'] as number | null,
      positionY: row['position_y'] as number | null,
      positionZ: row['position_z'] as number | null,
      participantSlotIdsJson: row['participant_slot_ids_json'] as string,
      type: row['type'] as string | null,
      notes: row['notes'] as string | null,
      sortOrder: row['sort_order'] as number,
    };
  }

  findByPresetId(presetId: string): TemplateInteractionPoint[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE preset_id = ? ORDER BY sort_order ASC`)
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findById(id: string): TemplateInteractionPoint | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTemplateInteractionPointInput): TemplateInteractionPoint {
    const id = generateUuid();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, preset_id, position_x, position_y, position_z, participant_slot_ids_json, type, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.presetId,
        input.positionX ?? null,
        input.positionY ?? null,
        input.positionZ ?? null,
        input.participantSlotIdsJson,
        input.type ?? null,
        input.notes ?? null,
        input.sortOrder ?? 0,
      );
    const created = this.findById(id);
    if (!created) throw new Error(`Not found after create: ${id}`);
    return created;
  }

  deleteByPresetId(presetId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE preset_id = ?`).run(presetId);
  }
}
