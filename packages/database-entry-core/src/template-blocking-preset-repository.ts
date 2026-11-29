/**
 * Template Blocking Preset Repository (M08-A25)
 *
 * Data access layer for TemplateBlockingPreset and its sub-collections
 * in database.db (GLOBAL scope). Generic participant slots - no Character.id.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  TemplateBlockingPreset,
  CreateTemplateBlockingPresetInput,
  UpdateTemplateBlockingPresetInput,
} from './types';

export class TemplateBlockingPresetRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_template_blocking_preset';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemplateBlockingPreset {
    return {
      id: row['id'] as string,
      templateId: row['template_id'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      isDefault: row['is_default'] as number,
      sortOrder: row['sort_order'] as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findByTemplateId(templateId: string): TemplateBlockingPreset[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE template_id = ? ORDER BY sort_order ASC`)
      .all(templateId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findById(id: string): TemplateBlockingPreset | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTemplateBlockingPresetInput): TemplateBlockingPreset {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, template_id, name, description, is_default, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.templateId,
        input.name,
        input.description ?? null,
        input.isDefault ?? 0,
        input.sortOrder ?? 0,
        now,
        now,
      );
    const created = this.findById(id);
    if (!created) throw new Error(`Not found after create: ${id}`);
    return created;
  }

  update(id: string, input: UpdateTemplateBlockingPresetInput): TemplateBlockingPreset {
    const existing = this.findById(id);
    if (!existing)
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.TEMPLATE_BLOCKING_PRESET_NOT_FOUND,
        'Template Blocking Preset not found: ${id}',
      );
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
    if (input.isDefault !== undefined) {
      sets.push('is_default = ?');
      params.push(input.isDefault);
    }
    if (input.sortOrder !== undefined) {
      sets.push('sort_order = ?');
      params.push(input.sortOrder);
    }
    if (sets.length === 0) return existing;
    sets.push('updated_at = ?');
    params.push(now);
    params.push(id);
    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    const created = this.findById(id);
    if (!created) throw new Error(`Not found after create: ${id}`);
    return created;
  }

  deleteByTemplateId(templateId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE template_id = ?`).run(templateId);
  }
}
