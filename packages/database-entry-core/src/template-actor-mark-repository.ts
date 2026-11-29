/**
 * TemplateActorMark Repository (M08-A25)
 */

import type Database from 'better-sqlite3';
import { generateUuid } from '@hairuibo/database';
import type { TemplateActorMark, CreateTemplateActorMarkInput } from './types';

export class TemplateActorMarkRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_template_actor_mark';
  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemplateActorMark {
    return {
      id: row['id'] as string,
      presetId: row['preset_id'] as string,
      slotId: row['slot_id'] as string,
      kind: row['kind'] as string,
      positionX: row['position_x'] as number | null,
      positionY: row['position_y'] as number | null,
      positionZ: row['position_z'] as number | null,
      facingYaw: row['facing_yaw'] as number | null,
      facingPitch: row['facing_pitch'] as number | null,
      facingRoll: row['facing_roll'] as number | null,
      hold: row['hold'] as string | null,
      time: row['time'] as number | null,
      notes: row['notes'] as string | null,
      sortOrder: row['sort_order'] as number,
    };
  }

  findByPresetId(presetId: string): TemplateActorMark[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE preset_id = ? ORDER BY sort_order ASC`)
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findById(id: string): TemplateActorMark | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTemplateActorMarkInput): TemplateActorMark {
    const id = generateUuid();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, preset_id, slot_id, kind, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, hold, time, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.presetId,
        input.slotId,
        input.kind,
        input.positionX ?? null,
        input.positionY ?? null,
        input.positionZ ?? null,
        input.facingYaw ?? null,
        input.facingPitch ?? null,
        input.facingRoll ?? null,
        input.hold ?? null,
        input.time ?? null,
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
