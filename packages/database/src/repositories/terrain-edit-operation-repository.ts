/**
 * Terrain Edit Operation Repository — M08-B08
 *
 * Project-scoped repository for t_terrain_edit_operation CRUD operations.
 * Tracks declarative terrain edit operations (elevation/flatten/slope).
 *
 * Design:
 * - Represents CURRENT edit state, not undo history
 * - sort_order determines deterministic application order
 * - region_id nullable: null = applies to entire terrain
 * - B07 base terrain remains IMMUTABLE — operations overlay on top
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type { TerrainEditOperationType } from '@hairuibo/shared-types';

/** Terrain edit operation entity row */
export interface TerrainEditOperationRow extends BaseEntity {
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string | null;
  readonly operationType: TerrainEditOperationType;
  readonly parametersJson: string;
  readonly sortOrder: number;
  readonly enabled: boolean;
}

/**
 * Terrain Edit Operation Repository
 *
 * Manages t_terrain_edit_operation rows in the Project database.
 */
export class TerrainEditOperationRepository extends RepositoryBase<
  TerrainEditOperationRow,
  CreateTerrainEditOperationInput,
  UpdateTerrainEditOperationInput
> {
  protected readonly tableName = 't_terrain_edit_operation';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): TerrainEditOperationRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      terrainId: row['terrain_id'] as string,
      regionId: (row['region_id'] as string | null) ?? null,
      operationType: row['operation_type'] as TerrainEditOperationType,
      parametersJson: row['parameters_json'] as string,
      sortOrder: (row['sort_order'] ?? 0) as number,
      enabled: (row['enabled'] ?? 1) === 1,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateTerrainEditOperationInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      terrain_id: input.terrainId,
      region_id: input.regionId ?? null,
      operation_type: input.operationType,
      parameters_json: input.parametersJson,
      sort_order: input.sortOrder ?? 0,
      enabled: input.enabled !== false ? 1 : 0,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(
    input: UpdateTerrainEditOperationInput,
    now: string,
  ): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };

    if (input.regionId !== undefined) values['region_id'] = input.regionId;
    if (input.operationType !== undefined) values['operation_type'] = input.operationType;
    if (input.parametersJson !== undefined) values['parameters_json'] = input.parametersJson;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;
    if (input.enabled !== undefined) values['enabled'] = input.enabled ? 1 : 0;

    return values;
  }

  // ---- TerrainEditOperation-specific queries ----

  /** Find an operation by ID within a specific project */
  findByIdAndProject(id: string, projectId: string): TerrainEditOperationRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all operations for a terrain within a project, ordered by sort_order */
  findByTerrainId(terrainId: string, projectId: string): TerrainEditOperationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(terrainId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all enabled operations for a terrain within a project */
  findEnabledByTerrainId(terrainId: string, projectId: string): TerrainEditOperationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? AND project_id = ? AND enabled = 1 AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(terrainId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all operations for a region */
  findByRegionId(regionId: string, projectId: string): TerrainEditOperationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE region_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(regionId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all operations for a project */
  findByProjectId(projectId: string): TerrainEditOperationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Delete all operations for a terrain (hard delete for lifecycle) */
  deleteByTerrainId(terrainId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE terrain_id = ?`)
      .run(terrainId);
    return result.changes;
  }

  /** Delete all operations for a region (hard delete for lifecycle) */
  deleteByRegionId(regionId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE region_id = ?`)
      .run(regionId);
    return result.changes;
  }
}

// ---- Input types ----

export interface CreateTerrainEditOperationInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string | null;
  readonly operationType: TerrainEditOperationType;
  readonly parametersJson: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
}

export interface UpdateTerrainEditOperationInput {
  readonly regionId?: string | null;
  readonly operationType?: TerrainEditOperationType;
  readonly parametersJson?: string;
  readonly sortOrder?: number;
  readonly enabled?: boolean;
}
