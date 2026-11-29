/**
 * SpatialRelation Repository — M08-B01
 *
 * Project-scoped repository for t_spatial_relation CRUD operations.
 * Extends RepositoryBase with SpatialRelation-specific queries:
 * - findByWorldMapId: find relations for a world map
 * - findBySourceAreaId / findByTargetAreaId: find relations for an area
 * - findByIdAndProject: FK safety check
 * - findByProjectId: find relations for a project
 *
 * No JSON columns — all fields are scalar (direction TEXT, distance REAL).
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type {
  CreateSpatialRelationInput,
  UpdateSpatialRelationInput,
  SpatialRelationDirection,
} from '@hairuibo/shared-types';

/** SpatialRelation entity (extends BaseEntity with SpatialRelation-specific fields) */
export interface SpatialRelationRow extends BaseEntity {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly sourceAreaId: string;
  readonly targetAreaId: string;
  readonly direction: SpatialRelationDirection;
  readonly distance: number | null;
  readonly label: string | null;
  readonly description: string | null;
  readonly metadata: string | null;
  readonly sortOrder: number;
}

/**
 * SpatialRelation Repository
 *
 * Manages t_spatial_relation rows in the Project database.
 * All columns are scalar — no JSON serialization needed.
 */
export class SpatialRelationRepository extends RepositoryBase<
  SpatialRelationRow,
  CreateSpatialRelationInput,
  UpdateSpatialRelationInput
> {
  protected readonly tableName = 't_spatial_relation';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): SpatialRelationRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      worldMapId: row['world_map_id'] as string,
      sourceAreaId: row['source_area_id'] as string,
      targetAreaId: row['target_area_id'] as string,
      direction: row['direction'] as SpatialRelationDirection,
      distance: (row['distance'] as number | null) ?? null,
      label: (row['label'] as string | null) ?? null,
      description: (row['description'] as string | null) ?? null,
      metadata: (row['metadata'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateSpatialRelationInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      world_map_id: input.worldMapId,
      source_area_id: input.sourceAreaId,
      target_area_id: input.targetAreaId,
      direction: input.direction,
      distance: input.distance ?? null,
      label: input.label ?? null,
      description: input.description ?? null,
      metadata: input.metadata ?? null,
      sort_order: input.sortOrder ?? 0,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(
    input: UpdateSpatialRelationInput,
    now: string,
  ): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };

    if (input.direction !== undefined) values['direction'] = input.direction;
    if (input.distance !== undefined) values['distance'] = input.distance;
    if (input.label !== undefined) values['label'] = input.label;
    if (input.description !== undefined) values['description'] = input.description;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;

    return values;
  }

  // ---- SpatialRelation-specific queries ----

  /** Find a spatial relation by ID within a specific project (FK safety check) */
  findByIdAndProject(id: string, projectId: string): SpatialRelationRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all spatial relations for a world map within a project */
  findByWorldMapId(worldMapId: string, projectId: string): SpatialRelationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(worldMapId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all relations where the given area is the source */
  findBySourceAreaId(sourceAreaId: string, projectId: string): SpatialRelationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE source_area_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(sourceAreaId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all relations where the given area is the target */
  findByTargetAreaId(targetAreaId: string, projectId: string): SpatialRelationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE target_area_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(targetAreaId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all spatial relations for a project */
  findByProjectId(projectId: string): SpatialRelationRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Check if a spatial relation exists by ID within a project */
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }
}
