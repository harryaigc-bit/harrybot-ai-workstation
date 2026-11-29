/**
 * TemplateParticipantSlot Repository (M08-A25)
 */
import type Database from 'better-sqlite3';
import { generateUuid } from '@hairuibo/database';
import type { TemplateParticipantSlot, CreateTemplateParticipantSlotInput } from './types';

export class TemplateParticipantSlotRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_template_participant_slot';
  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemplateParticipantSlot {
    return {
      id: row['id'] as string,
      presetId: row['preset_id'] as string,
      slotId: row['slot_id'] as string,
      label: row['label'] as string,
      role: row['role'] as string | null,
      sortOrder: row['sort_order'] as number,
    };
  }

  findByPresetId(presetId: string): TemplateParticipantSlot[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE preset_id = ? ORDER BY sort_order ASC`)
      .all(presetId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findById(id: string): TemplateParticipantSlot | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTemplateParticipantSlotInput): TemplateParticipantSlot {
    const id = generateUuid();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, preset_id, slot_id, label, role, sort_order) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(id, input.presetId, input.slotId, input.label, input.role ?? null, input.sortOrder ?? 0);
    const created = this.findById(id);
    if (!created) throw new Error(`Not found after create: ${id}`);
    return created;
  }

  deleteByPresetId(presetId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE preset_id = ?`).run(presetId);
  }
}
