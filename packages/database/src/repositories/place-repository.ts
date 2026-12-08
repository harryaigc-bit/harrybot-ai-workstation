import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type {
  CreatePlaceInput,
  UpdatePlaceInput,
  PlaceType,
  LocationProvenance,
  SpatialPosition,
} from '@hairuibo/shared-types';
export interface PlaceRow extends BaseEntity {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly regionId: string | null;
  readonly name: string;
  readonly type: PlaceType;
  readonly description: string | null;
  readonly position: SpatialPosition | null;
  readonly locationId: string | null;
  readonly locationProvenance: LocationProvenance | null;
  readonly terrainId: string | null;
  readonly terrainRegionId: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
}
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
export class PlaceRepository extends RepositoryBase<PlaceRow, CreatePlaceInput, UpdatePlaceInput> {
  protected readonly tableName = 't_place';
  constructor(db: Database.Database) {
    super(db);
  }
  protected mapRow(row: Record<string, unknown>): PlaceRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      worldMapId: row['world_map_id'] as string,
      regionId: (row['region_id'] as string | null) ?? null,
      name: row['name'] as string,
      type: (row['type'] ?? 'CUSTOM') as PlaceType,
      description: (row['description'] as string | null) ?? null,
      position: safeParseJson<SpatialPosition>(row['position_json'] as string | null),
      locationId: (row['location_id'] as string | null) ?? null,
      locationProvenance: (row['location_provenance'] as LocationProvenance | null) ?? null,
      terrainId: (row['terrain_id'] as string | null) ?? null,
      terrainRegionId: (row['terrain_region_id'] as string | null) ?? null,
      metadata: (row['metadata'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }
  protected mapCreateInput(
    input: CreatePlaceInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      world_map_id: input.worldMapId,
      region_id: input.regionId ?? null,
      name: input.name,
      type: input.type ?? 'CUSTOM',
      description: input.description ?? null,
      position_json: input.position ? JSON.stringify(input.position) : null,
      location_id: input.locationId ?? null,
      location_provenance: input.locationProvenance ?? null,
      terrain_id: input.terrainId ?? null,
      terrain_region_id: input.terrainRegionId ?? null,
      metadata: input.metadata ?? null,
      sort_order: input.sortOrder ?? 0,
      created_at: now,
      updated_at: now,
    };
  }
  protected mapUpdateInput(input: UpdatePlaceInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.name !== undefined) values['name'] = input.name;
    if (input.type !== undefined) values['type'] = input.type;
    if (input.description !== undefined) values['description'] = input.description;
    if (input.position !== undefined) {
      values['position_json'] = input.position ? JSON.stringify(input.position) : null;
    }
    if (input.locationId !== undefined) values['location_id'] = input.locationId;
    if (input.locationProvenance !== undefined)
      values['location_provenance'] = input.locationProvenance;
    if (input.regionId !== undefined) values['region_id'] = input.regionId;
    if (input.terrainId !== undefined) values['terrain_id'] = input.terrainId;
    if (input.terrainRegionId !== undefined) values['terrain_region_id'] = input.terrainRegionId;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;
    return values;
  }
  findByIdAndProject(id: string, projectId: string): PlaceRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByWorldMapId(worldMapId: string, projectId: string): PlaceRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(worldMapId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByRegionId(regionId: string, projectId: string): PlaceRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE region_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(regionId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByProjectId(projectId: string): PlaceRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByLocationId(locationId: string, projectId: string): PlaceRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE location_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(locationId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByTerrainId(terrainId: string, projectId: string): PlaceRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(terrainId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }
  countByWorldMapId(worldMapId: string, projectId: string): number {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(worldMapId, projectId) as { count: number };
    return row.count;
  }
  countByLocationId(locationId: string): number {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE location_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(locationId) as { count: number };
    return row.count;
  }
  countByTerrainId(terrainId: string): number {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE terrain_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(terrainId) as { count: number };
    return row.count;
  }
}
