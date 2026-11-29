/**
 * TemplateMovementPath Repository (M08-A25)
 */

import type Database from 'better-sqlite3';
import { generateUuid } from '@hairuibo/database';
import type { TemplateMovementPath, CreateTemplateMovementPathInput } from './types';

export class TemplateMovementPathRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_template_movement_path';
  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemplateMovementPath {
    return {
      id: row['id'] as string,
      presetId: row['preset_id'] as string,
      slotId: row['slot_id'] as string,
      orderedPointsJson: row['ordered_points_json'] as string,
      direction: row['direction'] as string | null,
      startTime: row['start_time'] as number | null,
      endTime: row['end_time'] as number | null,
      speed: row['speed'] as number | null,
      notes: row['notes'] as string | null,
      sortOrder: row['sort_order'] as number,
    };
  }

  findByPresetId(presetId: string): TemplateMovementPath[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE preset_id = ? ORDER BY sort_order ASC`)
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findById(id: string): TemplateMovementPath | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTemplateMovementPathInput): TemplateMovementPath {
    const id = generateUuid();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, preset_id, slot_id, ordered_points_json, direction, start_time, end_time, speed, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.presetId,
        input.slotId,
        input.orderedPointsJson,
        input.direction ?? null,
        input.startTime ?? null,
        input.endTime ?? null,
        input.speed ?? null,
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
