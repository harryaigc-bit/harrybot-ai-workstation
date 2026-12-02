/**
 * WorldMap Repository — M08-B01
 *
 * Project-scoped repository for t_world_map CRUD operations.
 * Extends RepositoryBase with WorldMap-specific queries:
 * - findByProjectId: list world maps for a project
 * - findByIdAndProject: FK safety check
 * - findByStatus: filter by DRAFT/ACTIVE/ARCHIVED
 *
 * JSON columns: extent_json stored as TEXT, parsed in repository layer.
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type {
  CreateWorldMapInput,
  UpdateWorldMapInput,
  WorldMapCoordSystem,
  WorldMapStatus,
  WorldMapExtent,
  MapScale,
} from '@hairuibo/shared-types';

/** WorldMap entity (extends BaseEntity with WorldMap-specific fields) */
export interface WorldMapRow extends BaseEntity {
  readonly projectId: string;
  readonly name: string;
  readonly coordSystem: WorldMapCoordSystem;
  readonly status: WorldMapStatus;
  readonly extent: WorldMapExtent | null;
  /** B04: Scale/calibration of the map. null = uncalibrated. */
  readonly scale: MapScale | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
}

/** Options for findByProjectId */
export interface FindWorldMapsByProjectOptions {
  readonly includeArchived?: boolean;
  readonly orderBy?: string;
  readonly limit?: number;
  readonly offset?: number;
}

/** Result of findByProjectId */
export interface FindWorldMapsByProjectResult {
  readonly records: readonly WorldMapRow[];
  readonly total: number;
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
 * WorldMap Repository
 *
 * Manages t_world_map rows in the Project database.
 * JSON columns are serialized/deserialized transparently.
 */
export class WorldMapRepository extends RepositoryBase<
  WorldMapRow,
  CreateWorldMapInput,
  UpdateWorldMapInput
> {
  protected readonly tableName = 't_world_map';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): WorldMapRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      name: row['name'] as string,
      coordSystem: (row['coord_system'] ?? 'LOGICAL_2D') as WorldMapCoordSystem,
      status: (row['status'] ?? 'DRAFT') as WorldMapStatus,
      extent: safeParseJson<WorldMapExtent>(row['extent_json'] as string | null),
      scale: safeParseJson<MapScale>(row['scale_json'] as string | null),
      description: (row['description'] as string | null) ?? null,
      metadata: (row['metadata'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateWorldMapInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      name: input.name,
      coord_system: input.coordSystem ?? 'LOGICAL_2D',
      status: input.status ?? 'DRAFT',
      extent_json: input.extent ? JSON.stringify(input.extent) : null,
      scale_json: input.scale ? JSON.stringify(input.scale) : null,
      description: input.description ?? null,
      metadata: input.metadata ?? null,
      sort_order: input.sortOrder ?? 0,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(input: UpdateWorldMapInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };

    if (input.name !== undefined) values['name'] = input.name;
    if (input.coordSystem !== undefined) values['coord_system'] = input.coordSystem;
    if (input.status !== undefined) values['status'] = input.status;
    if (input.extent !== undefined) {
      values['extent_json'] = input.extent ? JSON.stringify(input.extent) : null;
    }
    // B04: scale_json — null clears calibration, undefined = no change
    if (input.scale !== undefined) {
      values['scale_json'] = input.scale ? JSON.stringify(input.scale) : null;
    }
    if (input.description !== undefined) values['description'] = input.description;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;

    return values;
  }

  // ---- WorldMap-specific queries ----

  /** Find all world maps for a project */
  findByProjectId(
    projectId: string,
    options: FindWorldMapsByProjectOptions = {},
  ): FindWorldMapsByProjectResult {
    const {
      includeArchived = false,
      orderBy = 'sort_order ASC, created_at ASC',
      limit = 100,
      offset = 0,
    } = options;

    const archiveFilter = includeArchived ? '' : "AND status != 'ARCHIVED'";
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ${archiveFilter}`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ${archiveFilter} ORDER BY ${this.validateOrderBy(orderBy)} LIMIT ? OFFSET ?`;

    const countRow = this.db.prepare(countSql).get(projectId) as { total: number };
    const rows = this.db.prepare(dataSql).all(projectId, limit, offset) as Record<
      string,
      unknown
    >[];

    return {
      records: rows.map((row) => this.mapRow(row)),
      total: countRow.total,
    };
  }

  /** Find a world map by ID within a specific project (FK safety check) */
  findByIdAndProject(id: string, projectId: string, includeDeleted = false): WorldMapRow | null {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`
      : `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find world maps by status within a project */
  findByStatus(projectId: string, status: WorldMapStatus): WorldMapRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND status = ? AND deleted_at IS NULL ORDER BY sort_order ASC`;
    const rows = this.db.prepare(sql).all(projectId, status) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Check if a world map exists by ID within a project */
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }

  /** Count regions belonging to a world map (for has-regions check) */
  countRegionsByWorldMapId(worldMapId: string): number {
    const sql = `SELECT COUNT(*) as count FROM t_region WHERE world_map_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(worldMapId) as { count: number };
    return row.count;
  }
}
