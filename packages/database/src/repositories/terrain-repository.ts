import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import { nowIso } from './timestamp';
import type {
  CreateTerrainInput,
  UpdateTerrainInput,
  TerrainNormalizationStatus,
  NormalizedModelTerrain,
  NormalizedHeightmapTerrain,
  TerrainCanonicalBounds,
} from '@hairuibo/world-map-core';
import type { MapScale, ElevationMapping } from '@hairuibo/shared-types';
export interface TerrainRow extends BaseEntity {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly status: TerrainNormalizationStatus;
  readonly normalizationVersion: string;
  readonly model: NormalizedModelTerrain | null;
  readonly heightmap: NormalizedHeightmapTerrain | null;
  readonly canonicalBounds: TerrainCanonicalBounds | null;
  readonly worldMapScale: MapScale | null;
  readonly elevationMapping: ElevationMapping | null;
}
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
export class TerrainRepository extends RepositoryBase<
  TerrainRow,
  CreateTerrainInput,
  UpdateTerrainInput
> {
  protected readonly tableName = 't_terrain';
  constructor(db: Database.Database) {
    super(db);
  }
  protected mapRow(row: Record<string, unknown>): TerrainRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      worldMapId: row['world_map_id'] as string,
      status: (row['status'] ?? 'PENDING') as TerrainNormalizationStatus,
      normalizationVersion: row['normalization_version'] as string,
      model: safeParseJson<NormalizedModelTerrain>(row['model_json'] as string | null),
      heightmap: safeParseJson<NormalizedHeightmapTerrain>(row['heightmap_json'] as string | null),
      canonicalBounds: safeParseJson<TerrainCanonicalBounds>(
        row['canonical_bounds_json'] as string | null,
      ),
      worldMapScale: safeParseJson<MapScale>(row['world_map_scale_json'] as string | null),
      elevationMapping: safeParseJson<ElevationMapping>(
        row['elevation_mapping_json'] as string | null,
      ),
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }
  protected mapCreateInput(
    input: CreateTerrainInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      world_map_id: input.worldMapId,
      status: 'PENDING',
      normalization_version: input.normalizationVersion,
      model_json: input.modelJson,
      heightmap_json: input.heightmapJson,
      canonical_bounds_json: input.canonicalBoundsJson,
      world_map_scale_json: input.worldMapScaleJson,
      created_at: now,
      updated_at: now,
    };
  }
  protected mapUpdateInput(input: UpdateTerrainInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.status !== undefined) values['status'] = input.status;
    if (input.modelJson !== undefined) values['model_json'] = input.modelJson;
    if (input.heightmapJson !== undefined) values['heightmap_json'] = input.heightmapJson;
    if (input.canonicalBoundsJson !== undefined)
      values['canonical_bounds_json'] = input.canonicalBoundsJson;
    if (input.worldMapScaleJson !== undefined)
      values['world_map_scale_json'] = input.worldMapScaleJson;
    if (input.elevationMappingJson !== undefined)
      values['elevation_mapping_json'] = input.elevationMappingJson;
    return values;
  }
  findByWorldMapId(worldMapId: string, projectId: string): TerrainRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(worldMapId, projectId) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByProjectId(projectId: string): TerrainRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  findByStatus(projectId: string, status: TerrainNormalizationStatus): TerrainRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND status = ? AND deleted_at IS NULL ORDER BY created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId, status) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
  existsByWorldMapId(worldMapId: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(worldMapId, projectId);
    return row !== undefined;
  }
  findPlacementJson(terrainId: string, projectId: string): string | null {
    const row = this.db
      .prepare(
        `SELECT placement_json FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(terrainId, projectId) as { placement_json: string | null } | undefined;
    return row?.placement_json ?? null;
  }
  updatePlacementJson(terrainId: string, projectId: string, placementJson: string | null): void {
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET placement_json = ?, updated_at = ? WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .run(placementJson, nowIso(), terrainId, projectId);
  }
}
