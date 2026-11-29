/**
 * Template Spatial Anchor Repository (M08-A25)
 *
 * Data access layer for TemplateSpatialAnchor entities in database.db (GLOBAL scope).
 * Template-owned spatial anchors - no projectId/locationId/sceneId (§10, §11).
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  TemplateSpatialAnchor,
  CreateTemplateSpatialAnchorInput,
  UpdateTemplateSpatialAnchorInput,
} from './types';

export class TemplateSpatialAnchorRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_template_spatial_anchor';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TemplateSpatialAnchor {
    return {
      id: row['id'] as string,
      templateId: row['template_id'] as string,
      type: row['type'] as string,
      name: row['name'] as string,
      positionX: row['position_x'] as number | null,
      positionY: row['position_y'] as number | null,
      positionZ: row['position_z'] as number | null,
      facingYaw: row['facing_yaw'] as number | null,
      facingPitch: row['facing_pitch'] as number | null,
      facingRoll: row['facing_roll'] as number | null,
      dimensionsWidth: row['dimensions_w'] as number | null,
      dimensionsHeight: row['dimensions_h'] as number | null,
      dimensionsDepth: row['dimensions_d'] as number | null,
      fixed: row['fixed'] as number,
      assetRef: row['asset_ref'] as string | null,
      description: row['description'] as string | null,
      sortOrder: row['sort_order'] as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findByTemplateId(templateId: string): TemplateSpatialAnchor[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE template_id = ? ORDER BY sort_order ASC`)
      .all(templateId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findById(id: string): TemplateSpatialAnchor | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateTemplateSpatialAnchorInput): TemplateSpatialAnchor {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, template_id, type, name, position_x, position_y, position_z, facing_yaw, facing_pitch, facing_roll, dimensions_w, dimensions_h, dimensions_d, fixed, asset_ref, description, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.templateId,
        input.type,
        input.name,
        input.positionX ?? null,
        input.positionY ?? null,
        input.positionZ ?? null,
        input.facingYaw ?? null,
        input.facingPitch ?? null,
        input.facingRoll ?? null,
        input.dimensionsWidth ?? null,
        input.dimensionsHeight ?? null,
        input.dimensionsDepth ?? null,
        input.fixed ?? 0,
        input.assetRef ?? null,
        input.description ?? null,
        input.sortOrder ?? 0,
        now,
        now,
      );
    const created = this.findById(id);
    if (!created) throw new Error(`Not found after create: ${id}`);
    return created;
  }

  update(id: string, input: UpdateTemplateSpatialAnchorInput): TemplateSpatialAnchor {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.TEMPLATE_SPATIAL_ANCHOR_NOT_FOUND,
        'Template Spatial Anchor not found: ${id}',
      );
    }
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.type !== undefined) {
      sets.push('type = ?');
      params.push(input.type);
    }
    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.positionX !== undefined) {
      sets.push('position_x = ?');
      params.push(input.positionX);
    }
    if (input.positionY !== undefined) {
      sets.push('position_y = ?');
      params.push(input.positionY);
    }
    if (input.positionZ !== undefined) {
      sets.push('position_z = ?');
      params.push(input.positionZ);
    }
    if (input.facingYaw !== undefined) {
      sets.push('facing_yaw = ?');
      params.push(input.facingYaw);
    }
    if (input.facingPitch !== undefined) {
      sets.push('facing_pitch = ?');
      params.push(input.facingPitch);
    }
    if (input.facingRoll !== undefined) {
      sets.push('facing_roll = ?');
      params.push(input.facingRoll);
    }
    if (input.dimensionsWidth !== undefined) {
      sets.push('dimensions_w = ?');
      params.push(input.dimensionsWidth);
    }
    if (input.dimensionsHeight !== undefined) {
      sets.push('dimensions_h = ?');
      params.push(input.dimensionsHeight);
    }
    if (input.dimensionsDepth !== undefined) {
      sets.push('dimensions_d = ?');
      params.push(input.dimensionsDepth);
    }
    if (input.fixed !== undefined) {
      sets.push('fixed = ?');
      params.push(input.fixed);
    }
    if (input.assetRef !== undefined) {
      sets.push('asset_ref = ?');
      params.push(input.assetRef);
    }
    if (input.description !== undefined) {
      sets.push('description = ?');
      params.push(input.description);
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
