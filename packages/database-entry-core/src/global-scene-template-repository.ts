/**
 * Global Scene Template Repository
 *
 * Data access layer for GlobalSceneTemplate entities in database.db (GLOBAL scope).
 * Provides CRUD and soft-delete operations for scene templates.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  GlobalSceneTemplate,
  CreateGlobalSceneTemplateInput,
  UpdateGlobalSceneTemplateInput,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class GlobalSceneTemplateRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_global_scene_template';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): GlobalSceneTemplate {
    return {
      id: row['id'] as string,
      name: row['name'] as string,
      description: row['description'] as string | null,
      entryId: row['entry_id'] as string | null,
      architecture: row['architecture'] as string | null,
      spatialStructureJson: row['spatial_structure_json'] as string | null,
      baseEnvironmentJson: row['base_environment_json'] as string | null,
      visualTraitsJson: row['visual_traits_json'] as string | null,
      /** @deprecated */
      locationHint: row['location_hint'] as string | null,
      timeOfDay: row['time_of_day'] as string | null,
      sceneStructureJson: row['scene_structure_json'] as string | null,
      isBuiltIn: row['is_built_in'] as number,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): GlobalSceneTemplate | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByName(name: string): GlobalSceneTemplate | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE name = ? AND deleted_at IS NULL`)
      .get(name) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByLocationHint(locationHint: string): GlobalSceneTemplate[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE location_hint = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(locationHint) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findAll(): GlobalSceneTemplate[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all() as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByEntryId(entryId: string): GlobalSceneTemplate | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE entry_id = ? AND deleted_at IS NULL`)
      .get(entryId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByArchitecture(architecture: string): GlobalSceneTemplate[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE architecture = ? AND deleted_at IS NULL ORDER BY sort_order ASC, name ASC`,
      )
      .all(architecture) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Create ----

  create(input: CreateGlobalSceneTemplateInput): GlobalSceneTemplate {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `
        INSERT INTO ${this.tableName} (id, name, description, entry_id, architecture, spatial_structure_json, base_environment_json, visual_traits_json, location_hint, time_of_day, scene_structure_json, is_built_in, sort_order, metadata, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        id,
        input.name,
        input.description ?? null,
        input.entryId ?? null,
        input.architecture ?? null,
        input.spatialStructureJson ?? null,
        input.baseEnvironmentJson ?? null,
        input.visualTraitsJson ?? null,
        input.locationHint ?? null,
        input.timeOfDay ?? null,
        input.sceneStructureJson ?? null,
        input.isBuiltIn ?? 0,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in global-scene-template-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateGlobalSceneTemplateInput): GlobalSceneTemplate {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.GLOBAL_SCENE_TEMPLATE_NOT_FOUND,
        `Global Scene Template not found: ${id}`,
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
    if (input.locationHint !== undefined) {
      sets.push('location_hint = ?');
      params.push(input.locationHint);
    }
    if (input.timeOfDay !== undefined) {
      sets.push('time_of_day = ?');
      params.push(input.timeOfDay);
    }
    if (input.sceneStructureJson !== undefined) {
      sets.push('scene_structure_json = ?');
      params.push(input.sceneStructureJson);
    }
    if (input.isBuiltIn !== undefined) {
      sets.push('is_built_in = ?');
      params.push(input.isBuiltIn);
    }
    if (input.sortOrder !== undefined) {
      sets.push('sort_order = ?');
      params.push(input.sortOrder);
    }
    if (input.entryId !== undefined) {
      sets.push('entry_id = ?');
      params.push(input.entryId);
    }
    if (input.architecture !== undefined) {
      sets.push('architecture = ?');
      params.push(input.architecture);
    }
    if (input.spatialStructureJson !== undefined) {
      sets.push('spatial_structure_json = ?');
      params.push(input.spatialStructureJson);
    }
    if (input.baseEnvironmentJson !== undefined) {
      sets.push('base_environment_json = ?');
      params.push(input.baseEnvironmentJson);
    }
    if (input.visualTraitsJson !== undefined) {
      sets.push('visual_traits_json = ?');
      params.push(input.visualTraitsJson);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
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
      'Expected defined value (this.findById(id)) in global-scene-template-repository.ts',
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
