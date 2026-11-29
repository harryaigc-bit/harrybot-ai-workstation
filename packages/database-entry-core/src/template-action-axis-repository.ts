/**
 * TemplateActionAxis Repository (M08-A25)
 */

import type Database from 'better-sqlite3';
import { generateUuid } from '@hairuibo/database';
import type { TemplateActionAxis, CreateTemplateActionAxisInput } from './types';

export class TemplateActionAxisRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_template_action_axis';
  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemplateActionAxis {
    return {
      id: row['id'] as string,
      presetId: row['preset_id'] as string,
      startX: row['start_x'] as number,
      startY: row['start_y'] as number,
      startZ: row['start_z'] as number | null,
      endX: row['end_x'] as number,
      endY: row['end_y'] as number,
      endZ: row['end_z'] as number | null,
      notes: row['notes'] as string | null,
      sortOrder: row['sort_order'] as number,
    };
  }

  findByPresetId(presetId: string): TemplateActionAxis[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE preset_id = ? ORDER BY sort_order ASC`)
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findById(id: string): TemplateActionAxis | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTemplateActionAxisInput): TemplateActionAxis {
    const id = generateUuid();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, preset_id, start_x, start_y, start_z, end_x, end_y, end_z, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.presetId,
        input.startX,
        input.startY,
        input.startZ ?? null,
        input.endX,
        input.endY,
        input.endZ ?? null,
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
