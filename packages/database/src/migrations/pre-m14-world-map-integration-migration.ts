import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * Pre-M14 World Map integration reservation.
 *
 * Why a migration (the sealed schema cannot represent these contracts):
 * - Terrain placement (map frame ↔ terrain frame transform): t_terrain has no transform
 *   column, and t_world_map.metadata is free user metadata exported by B14, so it must not
 *   carry engine data.
 * - Terrain version identity: t_terrain.normalization_version is the ALGORITHM version;
 *   nothing identifies one normalization result.
 * - Asset-version pinning: t_terrain_source records only an asset id + hash. B06 keeps ids
 *   out of t_asset_reference.context and t_terrain_source is UNIQUE(terrain_id,
 *   source_asset_id), so neither can keep the provenance of an older version once the
 *   source is replaced.
 * - Portfolio work ↔ World Map: t_world_map has only project_id; nothing links a work
 *   (a Portfolio work IS a t_story row, see PortfolioWork).
 *
 * Backward compatibility: one nullable ADD COLUMN and three new tables. No existing
 * column, constraint, index or row changes. Terrains normalized before this migration
 * (and terrains imported from B14 packages) keep working and are reported as legacy,
 * unpinned sources by validation; nothing is backfilled with guessed provenance.
 *
 * t_terrain_version_source.source_asset_id / asset_version_id are soft references on
 * purpose: if a pinned Asset or version is purged, the provenance row must stay and be
 * DETECTABLE (validation: ASSET_GONE / ASSET_VERSION_GONE) instead of disappearing.
 */
export const PRE_M14_WORLD_MAP_INTEGRATION_MIGRATION: MigrationDefinition = {
  id: 'pre_m14_world_map_integration',
  scope: DATABASE_SCOPES.PROJECT,
  description:
    'Pre-M14: terrain placement, terrain versions with asset-version pinned sources, Portfolio work ↔ World Map link',
  up: `
    ALTER TABLE t_terrain ADD COLUMN placement_json TEXT;

    CREATE TABLE t_terrain_version (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      terrain_id TEXT NOT NULL REFERENCES t_terrain(id) ON DELETE CASCADE,
      version_number INTEGER NOT NULL CHECK (version_number >= 1),
      normalization_version TEXT NOT NULL,
      source_fingerprint TEXT NOT NULL,
      canonical_bounds_json TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (terrain_id, version_number)
    );
    CREATE INDEX idx_terrain_version_project ON t_terrain_version(project_id);

    CREATE TABLE t_terrain_version_source (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      terrain_version_id TEXT NOT NULL REFERENCES t_terrain_version(id) ON DELETE CASCADE,
      terrain_id TEXT NOT NULL REFERENCES t_terrain(id) ON DELETE CASCADE,
      source_asset_id TEXT NOT NULL,
      asset_version_id TEXT NOT NULL,
      source_version INTEGER NOT NULL CHECK (source_version >= 1),
      source_type TEXT NOT NULL CHECK (source_type IN ('MODEL', 'HEIGHTMAP')),
      source_format TEXT NOT NULL,
      source_hash_sha256 TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes >= 0),
      normalization_version TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE (terrain_version_id, source_asset_id)
    );
    CREATE INDEX idx_terrain_version_source_project ON t_terrain_version_source(project_id);
    CREATE INDEX idx_terrain_version_source_terrain ON t_terrain_version_source(terrain_id);
    CREATE INDEX idx_terrain_version_source_asset ON t_terrain_version_source(source_asset_id);

    CREATE TABLE t_world_map_work_link (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      world_map_id TEXT NOT NULL UNIQUE REFERENCES t_world_map(id) ON DELETE CASCADE,
      work_id TEXT NOT NULL REFERENCES t_story(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_world_map_work_link_work ON t_world_map_work_link(project_id, work_id);
  `,
  down: `
    DROP TABLE IF EXISTS t_world_map_work_link;
    DROP TABLE IF EXISTS t_terrain_version_source;
    DROP TABLE IF EXISTS t_terrain_version;
    ALTER TABLE t_terrain DROP COLUMN placement_json;
  `,
};
