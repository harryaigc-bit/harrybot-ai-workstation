/**
 * Terrain Region Semantics Repository — M08-B08
 *
 * Project-scoped repository for t_terrain_region_semantics CRUD operations.
 * Tracks semantic layers per terrain edit region (water/vegetation/infra/passability).
 *
 * Design:
 * - 1:1 with t_terrain_edit_region (one semantics record per region)
 * - No soft delete — cascade deleted with region
 * - All fields nullable — region may have only some semantic layers
 */

import type Database from 'better-sqlite3';
import type {
  WaterType,
  VegetationCategory,
  InfrastructureType,
  Passability,
  TerrainSemanticType,
} from '@hairuibo/shared-types';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';
import { assertDefined } from '@hairuibo/shared-types';

/** Terrain region semantics entity row */
export interface TerrainRegionSemanticsRow {
  readonly id: string;
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string;
  readonly waterType: WaterType | null;
  readonly waterSurfaceElevationMeters: number | null;
  readonly waterMetadata: string | null;
  readonly vegetationCategory: VegetationCategory | null;
  readonly vegetationDensity: number | null;
  readonly vegetationMetadata: string | null;
  readonly infrastructureType: InfrastructureType | null;
  readonly infrastructureMetadata: string | null;
  readonly passability: Passability | null;
  readonly semanticType: TerrainSemanticType | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Input for creating terrain region semantics */
export interface CreateTerrainRegionSemanticsInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly regionId: string;
  readonly waterType?: WaterType | null;
  readonly waterSurfaceElevationMeters?: number | null;
  readonly waterMetadata?: string | null;
  readonly vegetationCategory?: VegetationCategory | null;
  readonly vegetationDensity?: number | null;
  readonly vegetationMetadata?: string | null;
  readonly infrastructureType?: InfrastructureType | null;
  readonly infrastructureMetadata?: string | null;
  readonly passability?: Passability | null;
  readonly semanticType?: TerrainSemanticType | null;
}

/** Input for updating terrain region semantics */
export interface UpdateTerrainRegionSemanticsInput {
  readonly waterType?: WaterType | null;
  readonly waterSurfaceElevationMeters?: number | null;
  readonly waterMetadata?: string | null;
  readonly vegetationCategory?: VegetationCategory | null;
  readonly vegetationDensity?: number | null;
  readonly vegetationMetadata?: string | null;
  readonly infrastructureType?: InfrastructureType | null;
  readonly infrastructureMetadata?: string | null;
  readonly passability?: Passability | null;
  readonly semanticType?: TerrainSemanticType | null;
}

/**
 * Terrain Region Semantics Repository
 *
 * Manages t_terrain_region_semantics rows in the Project database.
 * No soft delete — cascade deleted with region.
 */
export class TerrainRegionSemanticsRepository {
  protected readonly db: Database.Database;
  protected readonly tableName = 't_terrain_region_semantics';

  constructor(db: Database.Database) {
    this.db = db;
  }

  /** Create a terrain region semantics record */
  create(input: CreateTerrainRegionSemanticsInput): TerrainRegionSemanticsRow {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (
          id, project_id, terrain_id, region_id,
          water_type, water_surface_elevation_meters, water_metadata,
          vegetation_category, vegetation_density, vegetation_metadata,
          infrastructure_type, infrastructure_metadata,
          passability, semantic_type,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.terrainId,
        input.regionId,
        input.waterType ?? null,
        input.waterSurfaceElevationMeters ?? null,
        input.waterMetadata ?? null,
        input.vegetationCategory ?? null,
        input.vegetationDensity ?? null,
        input.vegetationMetadata ?? null,
        input.infrastructureType ?? null,
        input.infrastructureMetadata ?? null,
        input.passability ?? null,
        input.semanticType ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in terrain-region-semantics-repository.ts',
    );
  }

  /** Find semantics by ID */
  findById(id: string): TerrainRegionSemanticsRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ?`;
    const row = this.db.prepare(sql).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find semantics by region ID (1:1 relationship) */
  findByRegionId(regionId: string): TerrainRegionSemanticsRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE region_id = ?`;
    const row = this.db.prepare(sql).get(regionId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find semantics by region ID within a project (FK safety) */
  findByRegionIdAndProject(regionId: string, projectId: string): TerrainRegionSemanticsRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE region_id = ? AND project_id = ?`;
    const row = this.db.prepare(sql).get(regionId, projectId) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all semantics for a terrain */
  findByTerrainId(terrainId: string, projectId: string): TerrainRegionSemanticsRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? AND project_id = ?`;
    const rows = this.db.prepare(sql).all(terrainId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all semantics for a project */
  findByProjectId(projectId: string): TerrainRegionSemanticsRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ?`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Update semantics by ID */
  update(id: string, input: UpdateTerrainRegionSemanticsInput): TerrainRegionSemanticsRow | null {
    const now = nowIso();
    const setParts: string[] = ['updated_at = ?'];
    const params: unknown[] = [now];

    if (input.waterType !== undefined) {
      setParts.push('water_type = ?');
      params.push(input.waterType ?? null);
    }
    if (input.waterSurfaceElevationMeters !== undefined) {
      setParts.push('water_surface_elevation_meters = ?');
      params.push(input.waterSurfaceElevationMeters ?? null);
    }
    if (input.waterMetadata !== undefined) {
      setParts.push('water_metadata = ?');
      params.push(input.waterMetadata ?? null);
    }
    if (input.vegetationCategory !== undefined) {
      setParts.push('vegetation_category = ?');
      params.push(input.vegetationCategory ?? null);
    }
    if (input.vegetationDensity !== undefined) {
      setParts.push('vegetation_density = ?');
      params.push(input.vegetationDensity ?? null);
    }
    if (input.vegetationMetadata !== undefined) {
      setParts.push('vegetation_metadata = ?');
      params.push(input.vegetationMetadata ?? null);
    }
    if (input.infrastructureType !== undefined) {
      setParts.push('infrastructure_type = ?');
      params.push(input.infrastructureType ?? null);
    }
    if (input.infrastructureMetadata !== undefined) {
      setParts.push('infrastructure_metadata = ?');
      params.push(input.infrastructureMetadata ?? null);
    }
    if (input.passability !== undefined) {
      setParts.push('passability = ?');
      params.push(input.passability ?? null);
    }
    if (input.semanticType !== undefined) {
      setParts.push('semantic_type = ?');
      params.push(input.semanticType ?? null);
    }

    params.push(id);
    const sql = `UPDATE ${this.tableName} SET ${setParts.join(', ')} WHERE id = ?`;
    this.db.prepare(sql).run(...params);

    return this.findById(id);
  }

  /** Delete semantics by region ID */
  deleteByRegionId(regionId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE region_id = ?`)
      .run(regionId);
    return result.changes;
  }

  /** Delete semantics by terrain ID */
  deleteByTerrainId(terrainId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE terrain_id = ?`)
      .run(terrainId);
    return result.changes;
  }

  /** Row mapping */
  protected mapRow(row: Record<string, unknown>): TerrainRegionSemanticsRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      terrainId: row['terrain_id'] as string,
      regionId: row['region_id'] as string,
      waterType: (row['water_type'] as WaterType | null) ?? null,
      waterSurfaceElevationMeters: (row['water_surface_elevation_meters'] as number | null) ?? null,
      waterMetadata: (row['water_metadata'] as string | null) ?? null,
      vegetationCategory: (row['vegetation_category'] as VegetationCategory | null) ?? null,
      vegetationDensity: (row['vegetation_density'] as number | null) ?? null,
      vegetationMetadata: (row['vegetation_metadata'] as string | null) ?? null,
      infrastructureType: (row['infrastructure_type'] as InfrastructureType | null) ?? null,
      infrastructureMetadata: (row['infrastructure_metadata'] as string | null) ?? null,
      passability: (row['passability'] as Passability | null) ?? null,
      semanticType: (row['semantic_type'] as TerrainSemanticType | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }
}
