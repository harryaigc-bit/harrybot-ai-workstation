/**
 * Terrain Edit Region Repository — M08-B08
 *
 * Project-scoped repository for t_terrain_edit_region CRUD operations.
 * Extends RepositoryBase with TerrainEditRegion-specific queries.
 *
 * Design:
 * - Terrain-scoped (projectId + terrainId), NOT WorldMap Region (B01)
 * - extent_json: 2D bounding box in canonical Y-up meters
 * - Soft delete (deleted_at) consistent with RepositoryBase pattern
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type { TerrainEditRegionType, TerrainEditRegionExtent } from '@hairuibo/shared-types';

/** Terrain edit region entity row */
export interface TerrainEditRegionRow extends BaseEntity {
  readonly projectId: string;
  readonly terrainId: string;
  readonly name: string;
  readonly type: TerrainEditRegionType;
  readonly extent: TerrainEditRegionExtent | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
}

/** Safely parse JSON, return null on failure */
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * Terrain Edit Region Repository
 *
 * Manages t_terrain_edit_region rows in the Project database.
 * JSON columns are serialized/deserialized transparently.
 */
export class TerrainEditRegionRepository extends RepositoryBase<
  TerrainEditRegionRow,
  CreateTerrainEditRegionInput,
  UpdateTerrainEditRegionInput
> {
  protected readonly tableName = 't_terrain_edit_region';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): TerrainEditRegionRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      terrainId: row['terrain_id'] as string,
      name: row['name'] as string,
      type: (row['type'] ?? 'ZONE') as TerrainEditRegionType,
      extent: safeParseJson<TerrainEditRegionExtent>(row['extent_json'] as string | null),
      description: (row['description'] as string | null) ?? null,
      metadata: (row['metadata'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateTerrainEditRegionInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      terrain_id: input.terrainId,
      name: input.name,
      type: input.type ?? 'ZONE',
      extent_json: input.extent ? JSON.stringify(input.extent) : null,
      description: input.description ?? null,
      metadata: input.metadata ?? null,
      sort_order: input.sortOrder ?? 0,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(
    input: UpdateTerrainEditRegionInput,
    now: string,
  ): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };

    if (input.name !== undefined) values['name'] = input.name;
    if (input.type !== undefined) values['type'] = input.type;
    if (input.extent !== undefined) {
      values['extent_json'] = input.extent ? JSON.stringify(input.extent) : null;
    }
    if (input.description !== undefined) values['description'] = input.description;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;

    return values;
  }

  // ---- TerrainEditRegion-specific queries ----

  /** Find a region by ID within a specific project (FK safety check) */
  findByIdAndProject(id: string, projectId: string): TerrainEditRegionRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all regions for a terrain within a project */
  findByTerrainId(terrainId: string, projectId: string): TerrainEditRegionRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(terrainId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all regions for a project */
  findByProjectId(projectId: string): TerrainEditRegionRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Check if a region exists by ID within a project */
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }

  /** Count edit operations belonging to a region (for has-operations check) */
  countOperationsByRegionId(regionId: string): number {
    const sql = `SELECT COUNT(*) as count FROM t_terrain_edit_operation WHERE region_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(regionId) as { count: number };
    return row.count;
  }

  /** Count semantics belonging to a region (for has-semantics check) */
  countSemanticsByRegionId(regionId: string): number {
    const sql = `SELECT COUNT(*) as count FROM t_terrain_region_semantics WHERE region_id = ?`;
    const row = this.db.prepare(sql).get(regionId) as { count: number };
    return row.count;
  }
}

// ---- Input types (re-export from shared-types for convenience) ----

export interface CreateTerrainEditRegionInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly name: string;
  readonly type?: TerrainEditRegionType;
  readonly extent?: TerrainEditRegionExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

export interface UpdateTerrainEditRegionInput {
  readonly name?: string;
  readonly type?: TerrainEditRegionType;
  readonly extent?: TerrainEditRegionExtent | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}
