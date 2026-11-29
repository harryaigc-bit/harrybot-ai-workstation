/**
 * SpatialArea Repository — M08-B01
 *
 * Project-scoped repository for t_spatial_area CRUD operations.
 * Extends RepositoryBase with SpatialArea-specific queries:
 * - findByRegionId: find areas for a region
 * - findByWorldMapId: find areas for a world map
 * - findByIdAndProject: FK safety check
 * - findByProjectId: find areas for a project
 *
 * JSON columns: position_json, extent_json stored as TEXT, parsed in repository layer.
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type {
  CreateSpatialAreaInput,
  UpdateSpatialAreaInput,
  SpatialAreaType,
  SpatialPosition,
  WorldMapExtent,
} from '@hairuibo/shared-types';

/** SpatialArea entity (extends BaseEntity with SpatialArea-specific fields) */
export interface SpatialAreaRow extends BaseEntity {
  readonly projectId: string;
  readonly regionId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly type: SpatialAreaType;
  readonly position: SpatialPosition | null;
  readonly extent: WorldMapExtent | null;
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
 * SpatialArea Repository
 *
 * Manages t_spatial_area rows in the Project database.
 * JSON columns are serialized/deserialized transparently.
 */
export class SpatialAreaRepository extends RepositoryBase<
  SpatialAreaRow,
  CreateSpatialAreaInput,
  UpdateSpatialAreaInput
> {
  protected readonly tableName = 't_spatial_area';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): SpatialAreaRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      regionId: row['region_id'] as string,
      worldMapId: row['world_map_id'] as string,
      name: row['name'] as string,
      type: (row['type'] ?? 'BUILDING') as SpatialAreaType,
      position: safeParseJson<SpatialPosition>(row['position_json'] as string | null),
      extent: safeParseJson<WorldMapExtent>(row['extent_json'] as string | null),
      description: (row['description'] as string | null) ?? null,
      metadata: (row['metadata'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateSpatialAreaInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      region_id: input.regionId,
      world_map_id: input.worldMapId,
      name: input.name,
      type: input.type ?? 'BUILDING',
      position_json: input.position ? JSON.stringify(input.position) : null,
      extent_json: input.extent ? JSON.stringify(input.extent) : null,
      description: input.description ?? null,
      metadata: input.metadata ?? null,
      sort_order: input.sortOrder ?? 0,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(input: UpdateSpatialAreaInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };

    if (input.name !== undefined) values['name'] = input.name;
    if (input.type !== undefined) values['type'] = input.type;
    if (input.position !== undefined) {
      values['position_json'] = input.position ? JSON.stringify(input.position) : null;
    }
    if (input.extent !== undefined) {
      values['extent_json'] = input.extent ? JSON.stringify(input.extent) : null;
    }
    if (input.description !== undefined) values['description'] = input.description;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;

    return values;
  }

  // ---- SpatialArea-specific queries ----

  /** Find a spatial area by ID within a specific project (FK safety check) */
  findByIdAndProject(id: string, projectId: string): SpatialAreaRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all spatial areas for a region within a project */
  findByRegionId(regionId: string, projectId: string): SpatialAreaRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE region_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(regionId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all spatial areas for a world map within a project */
  findByWorldMapId(worldMapId: string, projectId: string): SpatialAreaRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(worldMapId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all spatial areas for a project */
  findByProjectId(projectId: string): SpatialAreaRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Check if a spatial area exists by ID within a project */
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }

  /** Count relations involving a spatial area (for has-relations check) */
  countRelationsByAreaId(areaId: string): number {
    const sql = `SELECT COUNT(*) as count FROM t_spatial_relation WHERE (source_area_id = ? OR target_area_id = ?) AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(areaId, areaId) as { count: number };
    return row.count;
  }
}
