import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';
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
};
