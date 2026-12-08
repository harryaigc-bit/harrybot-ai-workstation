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
export interface WorldMapRow extends BaseEntity {
  readonly projectId: string;
  readonly name: string;
  readonly coordSystem: WorldMapCoordSystem;
  readonly status: WorldMapStatus;
  readonly extent: WorldMapExtent | null;
  readonly scale: MapScale | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
}
export interface FindWorldMapsByProjectOptions {
  readonly includeArchived?: boolean;
  readonly orderBy?: string;
  readonly limit?: number;
  readonly offset?: number;
}
export interface FindWorldMapsByProjectResult {
  readonly records: readonly WorldMapRow[];
  readonly total: number;
}
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
export class WorldMapRepository extends RepositoryBase<
  WorldMapRow,
  CreateWorldMapInput,
  UpdateWorldMapInput
> {
  protected readonly tableName = 't_world_map';
  constructor(db: Database.Database) {
    super(db);
  }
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
    if (input.scale !== undefined) {
      values['scale_json'] = input.scale ? JSON.stringify(input.scale) : null;
    }
    if (input.description !== undefined) values['description'] = input.description;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;
    return values;
  }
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
  findByIdAndProject(id: string, projectId: string, includeDeleted = false): WorldMapRow | null {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`
      : `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByStatus(projectId: string, status: WorldMapStatus): WorldMapRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND status = ? AND deleted_at IS NULL ORDER BY sort_order ASC`;
    const rows = this.db.prepare(sql).all(projectId, status) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }
  countRegionsByWorldMapId(worldMapId: string): number {
    const sql = `SELECT COUNT(*) as count FROM t_region WHERE world_map_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(worldMapId) as { count: number };
    return row.count;
  }
}
