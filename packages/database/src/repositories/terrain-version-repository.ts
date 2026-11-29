/**
 * Terrain Version Repository — Pre-M14 World Map integration reservation
 *
 * Immutable terrain versions (t_terrain_version) and their asset-version pinned source
 * provenance (t_terrain_version_source). Rows are only ever INSERTED: a new
 * normalization appends version N+1 and never rewrites an older version, so every
 * reference to an older version (and to the asset version it pinned) stays valid.
 */

import type Database from 'better-sqlite3';
import type { TerrainCanonicalBounds } from '@hairuibo/world-map-core';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';

/** One pinned source of a terrain version. */
export interface TerrainVersionSourceRow {
  readonly id: string;
  readonly projectId: string;
  readonly terrainVersionId: string;
  readonly terrainId: string;
  readonly sourceAssetId: string;
  readonly assetVersionId: string;
  readonly sourceVersion: number;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly sourceFormat: string;
  readonly sourceHashSha256: string;
  readonly fileSizeBytes: number;
  readonly normalizationVersion: string;
  readonly createdAt: string;
}

/** One immutable terrain version with its sources. */
export interface TerrainVersionRow {
  readonly id: string;
  readonly projectId: string;
  readonly terrainId: string;
  readonly versionNumber: number;
  readonly normalizationVersion: string;
  readonly sourceFingerprint: string;
  readonly canonicalBounds: TerrainCanonicalBounds | null;
  readonly createdAt: string;
  readonly sources: readonly TerrainVersionSourceRow[];
}

export interface CreateTerrainVersionSourceInput {
  readonly sourceAssetId: string;
  readonly assetVersionId: string;
  readonly sourceVersion: number;
  readonly sourceType: 'MODEL' | 'HEIGHTMAP';
  readonly sourceFormat: string;
  readonly sourceHashSha256: string;
  readonly fileSizeBytes: number;
}

export interface CreateTerrainVersionInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly normalizationVersion: string;
  readonly sourceFingerprint: string;
  readonly canonicalBoundsJson: string | null;
  readonly sources: readonly CreateTerrainVersionSourceInput[];
}

function parseBounds(text: unknown): TerrainCanonicalBounds | null {
  if (typeof text !== 'string' || text === '') return null;
  try {
    return JSON.parse(text) as TerrainCanonicalBounds;
  } catch {
    return null;
  }
}

export class TerrainVersionRepository {
  private readonly db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
  }

  /**
   * Append the next version of a terrain with its pinned sources.
   * Callers run this inside their own transaction (no nested transaction here).
   */
  create(input: CreateTerrainVersionInput): TerrainVersionRow {
    const row = this.db
      .prepare(
        `SELECT MAX(version_number) AS max_version FROM t_terrain_version WHERE terrain_id = ?`,
      )
      .get(input.terrainId) as { max_version: number | null };
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO t_terrain_version (id, project_id, terrain_id, version_number, normalization_version, source_fingerprint, canonical_bounds_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.terrainId,
        (row.max_version ?? 0) + 1,
        input.normalizationVersion,
        input.sourceFingerprint,
        input.canonicalBoundsJson,
        now,
      );
    const insertSource = this.db.prepare(
      `INSERT INTO t_terrain_version_source (id, project_id, terrain_version_id, terrain_id, source_asset_id, asset_version_id, source_version, source_type, source_format, source_hash_sha256, file_size_bytes, normalization_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const source of input.sources) {
      insertSource.run(
        generateUuid(),
        input.projectId,
        id,
        input.terrainId,
        source.sourceAssetId,
        source.assetVersionId,
        source.sourceVersion,
        source.sourceType,
        source.sourceFormat,
        source.sourceHashSha256,
        source.fileSizeBytes,
        input.normalizationVersion,
        now,
      );
    }
    const created = this.listByTerrain(input.terrainId, input.projectId).find((v) => v.id === id);
    if (created === undefined) throw new Error(`Terrain version ${id} was not persisted`);
    return created;
  }

  /** Every version of a terrain within a project, oldest first, each with its sources. */
  listByTerrain(terrainId: string, projectId: string): TerrainVersionRow[] {
    const versions = this.db
      .prepare(
        `SELECT * FROM t_terrain_version WHERE terrain_id = ? AND project_id = ? ORDER BY version_number ASC`,
      )
      .all(terrainId, projectId) as Record<string, unknown>[];
    if (versions.length === 0) return [];
    const sources = this.db
      .prepare(
        `SELECT * FROM t_terrain_version_source WHERE terrain_id = ? AND project_id = ? ORDER BY source_type ASC, source_asset_id ASC`,
      )
      .all(terrainId, projectId) as Record<string, unknown>[];
    const byVersion = new Map<string, TerrainVersionSourceRow[]>();
    for (const source of sources.map((s) => this.mapSource(s))) {
      const list = byVersion.get(source.terrainVersionId) ?? [];
      list.push(source);
      byVersion.set(source.terrainVersionId, list);
    }
    return versions.map((v) => ({
      id: v['id'] as string,
      projectId: v['project_id'] as string,
      terrainId: v['terrain_id'] as string,
      versionNumber: v['version_number'] as number,
      normalizationVersion: v['normalization_version'] as string,
      sourceFingerprint: v['source_fingerprint'] as string,
      canonicalBounds: parseBounds(v['canonical_bounds_json']),
      createdAt: v['created_at'] as string,
      sources: byVersion.get(v['id'] as string) ?? [],
    }));
  }

  /** Latest version of a terrain, or null when it has none (legacy / never normalized). */
  findCurrent(terrainId: string, projectId: string): TerrainVersionRow | null {
    const versions = this.listByTerrain(terrainId, projectId);
    return versions[versions.length - 1] ?? null;
  }

  /** Version sources (any version) that pin an Asset, for asset-side usage checks. */
  listSourcesByAsset(assetId: string, projectId: string): TerrainVersionSourceRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM t_terrain_version_source WHERE source_asset_id = ? AND project_id = ? ORDER BY created_at ASC, id ASC`,
      )
      .all(assetId, projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapSource(r));
  }

  private mapSource(row: Record<string, unknown>): TerrainVersionSourceRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      terrainVersionId: row['terrain_version_id'] as string,
      terrainId: row['terrain_id'] as string,
      sourceAssetId: row['source_asset_id'] as string,
      assetVersionId: row['asset_version_id'] as string,
      sourceVersion: row['source_version'] as number,
      sourceType: row['source_type'] as 'MODEL' | 'HEIGHTMAP',
      sourceFormat: row['source_format'] as string,
      sourceHashSha256: row['source_hash_sha256'] as string,
      fileSizeBytes: row['file_size_bytes'] as number,
      normalizationVersion: row['normalization_version'] as string,
      createdAt: row['created_at'] as string,
    };
  }
}
