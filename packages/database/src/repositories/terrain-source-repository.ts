/**
 * Terrain Source Repository — M08-B07
 *
 * Project-scoped repository for t_terrain_source CRUD operations.
 * Tracks which source assets contributed to a terrain and their
 * normalization metadata. Used for lifecycle remapping (Clone/Import).
 */

import type Database from 'better-sqlite3';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';
import type { Map3DAdapterId } from '@hairuibo/world-map-core';
import { assertDefined } from '@hairuibo/shared-types';

/** Terrain source entity row */
export interface TerrainSourceRow {
  readonly id: string;
  readonly projectId: string;
  readonly terrainId: string;
  readonly sourceAssetId: string;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly adapterId: Map3DAdapterId;
  readonly sourceHashSha256: string;
  readonly normalizationVersion: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Input for creating a terrain source record */
export interface CreateTerrainSourceInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly sourceAssetId: string;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly adapterId: Map3DAdapterId;
  readonly sourceHashSha256: string;
  readonly normalizationVersion: string;
}

/**
 * Terrain Source Repository
 *
 * Manages t_terrain_source rows in the Project database.
 * Simple CRUD without soft delete (sources are cascade-deleted with terrain).
 */
export class TerrainSourceRepository {
  protected readonly db: Database.Database;
  protected readonly tableName = 't_terrain_source';

  constructor(db: Database.Database) {
    this.db = db;
  }

  /** Create a terrain source record */
  create(input: CreateTerrainSourceInput): TerrainSourceRow {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, project_id, terrain_id, source_asset_id, source_type, adapter_id, source_hash_sha256, normalization_version, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.terrainId,
        input.sourceAssetId,
        input.sourceType,
        input.adapterId,
        input.sourceHashSha256,
        input.normalizationVersion,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in terrain-source-repository.ts',
    );
  }

  /** Find a terrain source by ID */
  findById(id: string): TerrainSourceRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ?`;
    const row = this.db.prepare(sql).get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all sources for a terrain */
  findByTerrainId(terrainId: string): TerrainSourceRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? ORDER BY created_at ASC`;
    const rows = this.db.prepare(sql).all(terrainId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all sources for a terrain within a project */
  findByTerrainIdAndProject(terrainId: string, projectId: string): TerrainSourceRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE terrain_id = ? AND project_id = ? ORDER BY created_at ASC`;
    const rows = this.db.prepare(sql).all(terrainId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Delete all sources for a terrain */
  deleteByTerrainId(terrainId: string): number {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE terrain_id = ?`)
      .run(terrainId);
    return result.changes;
  }

  /** Row mapping */
  protected mapRow(row: Record<string, unknown>): TerrainSourceRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      terrainId: row['terrain_id'] as string,
      sourceAssetId: row['source_asset_id'] as string,
      sourceType: row['source_type'] as 'MODEL' | 'HEIGHTMAP',
      adapterId: row['adapter_id'] as Map3DAdapterId,
      sourceHashSha256: row['source_hash_sha256'] as string,
      normalizationVersion: row['normalization_version'] as string,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }
}
