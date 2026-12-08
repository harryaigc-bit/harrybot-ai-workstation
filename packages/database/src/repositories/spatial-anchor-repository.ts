import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type {
  SpatialAnchorType,
  SpatialPosition,
  SpatialOrientation,
  SpatialDimensions,
  CreateSpatialAnchorInput,
  UpdateSpatialAnchorInput,
} from '@hairuibo/shared-types';
export interface SpatialAnchorRow extends BaseEntity {
  readonly projectId: string;
  readonly locationId: string;
  readonly type: SpatialAnchorType;
  readonly name: string;
  readonly position: SpatialPosition | null;
  readonly orientation: SpatialOrientation | null;
  readonly dimensions: SpatialDimensions | null;
  readonly fixed: boolean;
  readonly assetRef: string | null;
  readonly description: string | null;
  readonly sortOrder: number;
  readonly metadata: string | null;
}
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
function extractPosition(row: Record<string, unknown>): SpatialPosition | null {
  const px = row['position_x'] as number | null;
  const py = row['position_y'] as number | null;
  if (px !== null && py !== null) {
    const pz = row['position_z'] as number | null;
    return {
      x: px,
      y: py,
      ...(pz !== null ? { z: pz } : {}),
    };
  }
  const positionJson = row['position_json'] as string | null;
  if (positionJson) {
    return safeParseJson<SpatialPosition>(positionJson);
  }
  return null;
}
function extractOrientation(row: Record<string, unknown>): SpatialOrientation | null {
  const yaw = row['orientation_yaw'] as number | null;
  if (yaw !== null) {
    const pitch = row['orientation_pitch'] as number | null;
    const roll = row['orientation_roll'] as number | null;
    return {
      yaw,
      ...(pitch !== null ? { pitch } : {}),
      ...(roll !== null ? { roll } : {}),
    };
  }
  return null;
}
function extractDimensions(row: Record<string, unknown>): SpatialDimensions | null {
  const w = row['dimensions_width'] as number | null;
  if (w !== null) {
    const h = row['dimensions_height'] as number | null;
    const d = row['dimensions_depth'] as number | null;
    return {
      width: w,
      ...(h !== null ? { height: h } : {}),
      ...(d !== null ? { depth: d } : {}),
    };
  }
  return null;
}
export class SpatialAnchorRepository extends RepositoryBase<
  SpatialAnchorRow,
  CreateSpatialAnchorInput,
  UpdateSpatialAnchorInput
> {
  protected readonly tableName = 't_spatial_anchor';
  constructor(db: Database.Database) {
    super(db);
  }
  protected mapRow(row: Record<string, unknown>): SpatialAnchorRow {
    const type = (row['type'] as string | null) ?? (row['anchor_type'] as string | null) ?? 'PROP';
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      locationId: row['location_id'] as string,
      type,
      name: row['name'] as string,
      position: extractPosition(row),
      orientation: extractOrientation(row),
      dimensions: extractDimensions(row),
      fixed: (row['fixed'] as number) === 1,
      assetRef: (row['asset_ref'] as string | null) ?? null,
      description: (row['description'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      metadata: (row['metadata'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }
  protected mapCreateInput(
    input: CreateSpatialAnchorInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      location_id: input.locationId,
      type: input.type,
      anchor_type: input.type,
      name: input.name,
      position_x: input.position?.x ?? null,
      position_y: input.position?.y ?? null,
      position_z: input.position?.z ?? null,
      orientation_yaw: input.orientation?.yaw ?? null,
      orientation_pitch: input.orientation?.pitch ?? null,
      orientation_roll: input.orientation?.roll ?? null,
      dimensions_width: input.dimensions?.width ?? null,
      dimensions_height: input.dimensions?.height ?? null,
      dimensions_depth: input.dimensions?.depth ?? null,
      fixed: input.fixed ? 1 : 0,
      asset_ref: input.assetRef ?? null,
      description: input.description ?? null,
      sort_order: input.sortOrder ?? 0,
      metadata: input.metadata ?? null,
      created_at: now,
      updated_at: now,
    };
  }
  protected mapUpdateInput(input: UpdateSpatialAnchorInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.type !== undefined) {
      values['type'] = input.type;
      // anchor_type: legacy column — NOT synced on update (historical read fallback only)
    }
    if (input.name !== undefined) values['name'] = input.name;
    if (input.position !== undefined) {
      values['position_x'] = input.position?.x ?? null;
      values['position_y'] = input.position?.y ?? null;
      values['position_z'] = input.position?.z ?? null;
      // position_json: legacy column — NOT synced on update (historical read fallback only)
    }
    if (input.orientation !== undefined) {
      values['orientation_yaw'] = input.orientation?.yaw ?? null;
      values['orientation_pitch'] = input.orientation?.pitch ?? null;
      values['orientation_roll'] = input.orientation?.roll ?? null;
    }
    if (input.dimensions !== undefined) {
      values['dimensions_width'] = input.dimensions?.width ?? null;
      values['dimensions_height'] = input.dimensions?.height ?? null;
      values['dimensions_depth'] = input.dimensions?.depth ?? null;
    }
    if (input.fixed !== undefined) values['fixed'] = input.fixed ? 1 : 0;
    if (input.assetRef !== undefined) values['asset_ref'] = input.assetRef;
    if (input.description !== undefined) values['description'] = input.description;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    return values;
  }
  findByIdAndProject(id: string, projectId: string): SpatialAnchorRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByLocationId(locationId: string, projectId: string): SpatialAnchorRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE location_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(locationId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByProjectId(projectId: string): SpatialAnchorRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByType(projectId: string, type: SpatialAnchorType): SpatialAnchorRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND type = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId, type) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }
  countByLocationId(locationId: string, projectId: string): number {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE location_id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(locationId, projectId) as { count: number };
    return row.count;
  }
}
