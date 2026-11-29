/**
 * TemplateCameraSetup Repository (M08-A25)
 */

import type Database from 'better-sqlite3';
import { generateUuid } from '@hairuibo/database';
import type { TemplateCameraSetup, CreateTemplateCameraSetupInput } from './types';

export class TemplateCameraSetupRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_template_camera_setup';
  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemplateCameraSetup {
    return {
      id: row['id'] as string,
      presetId: row['preset_id'] as string,
      cameraSlot: row['camera_slot'] as string,
      positionX: row['position_x'] as number | null,
      positionY: row['position_y'] as number | null,
      positionZ: row['position_z'] as number | null,
      facingYaw: row['facing_yaw'] as number | null,
      facingPitch: row['facing_pitch'] as number | null,
      facingRoll: row['facing_roll'] as number | null,
      targetPositionJson: row['target_position_json'] as string | null,
      shotSize: row['shot_size'] as string | null,
      lensRef: row['lens_ref'] as string | null,
      movement: row['movement'] as string | null,
      notes: row['notes'] as string | null,
      sortOrder: row['sort_order'] as number,
    };
  }

  findByPresetId(presetId: string): TemplateCameraSetup[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE preset_id = ? ORDER BY sort_order ASC`)
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findById(id: string): TemplateCameraSetup | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTemplateCameraSetupInput): TemplateCameraSetup {
    const id = generateUuid();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, preset_id, camera_slot, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, target_position_json, shot_size, lens_ref, movement, notes, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.presetId,
        input.cameraSlot,
        input.positionX ?? null,
        input.positionY ?? null,
        input.positionZ ?? null,
        input.facingYaw ?? null,
        input.facingPitch ?? null,
        input.facingRoll ?? null,
        input.targetPositionJson ?? null,
        input.shotSize ?? null,
        input.lensRef ?? null,
        input.movement ?? null,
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
