/**
 * Region Repository — M08-B01
 *
 * Project-scoped repository for t_region CRUD operations.
 * Extends RepositoryBase with Region-specific queries:
 * - findByWorldMapId: find regions for a world map
 * - findByIdAndProject: FK safety check
 * - findByProjectId: find regions for a project
 *
 * JSON columns: extent_json stored as TEXT, parsed in repository layer.
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type {
  CreateRegionInput,
  UpdateRegionInput,
  RegionType,
  WorldMapExtent,
} from '@hairuibo/shared-types';

/** Region entity (extends BaseEntity with Region-specific fields) */
export interface RegionRow extends BaseEntity {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly type: RegionType;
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
 * Region Repository
 *
 * Manages t_region rows in the Project database.
 * JSON columns are serialized/deserialized transparently.
 */
export class RegionRepository extends RepositoryBase<
  RegionRow,
  CreateRegionInput,
  UpdateRegionInput
> {
  protected readonly tableName = 't_region';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): RegionRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      worldMapId: row['world_map_id'] as string,
      name: row['name'] as string,
      type: (row['type'] ?? 'DISTRICT') as RegionType,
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
    input: CreateRegionInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      world_map_id: input.worldMapId,
      name: input.name,
      type: input.type ?? 'DISTRICT',
      extent_json: input.extent ? JSON.stringify(input.extent) : null,
      description: input.description ?? null,
      metadata: input.metadata ?? null,
      sort_order: input.sortOrder ?? 0,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(input: UpdateRegionInput, now: string): Record<string, unknown> {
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

  // ---- Region-specific queries ----

  /** Find a region by ID within a specific project (FK safety check) */
  findByIdAndProject(id: string, projectId: string): RegionRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all regions for a world map within a project */
  findByWorldMapId(worldMapId: string, projectId: string): RegionRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(worldMapId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all regions for a project */
  findByProjectId(projectId: string): RegionRow[] {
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

  /** Count spatial areas belonging to a region (for has-areas check) */
  countSpatialAreasByRegionId(regionId: string): number {
    const sql = `SELECT COUNT(*) as count FROM t_spatial_area WHERE region_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(regionId) as { count: number };
    return row.count;
  }
}
