/**
 * Asset Test Schema
 *
 * DDL for all 7 asset tables used in tests.
 * Mirrors the migration script for M04 Asset Engine.
 */

import type { BetterSqlite3Database } from './sqlite-adapter';

/** Create all asset tables in the test database */
export function createAssetTables(db: BetterSqlite3Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_asset (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      type                  TEXT NOT NULL DEFAULT 'image',
      name                  TEXT NOT NULL,
      description           TEXT,
      mime_type             TEXT NOT NULL DEFAULT '',
      storage_path          TEXT NOT NULL DEFAULT '',
      size_bytes            INTEGER NOT NULL DEFAULT 0,
      hash_sha256           TEXT NOT NULL DEFAULT '',
      width                 INTEGER,
      height                INTEGER,
      duration_ms           INTEGER,
      metadata              TEXT,
      lifecycle_state       TEXT NOT NULL DEFAULT 'ACTIVE',
      health_state          TEXT NOT NULL DEFAULT 'UNKNOWN',
      current_version_id    TEXT,
      previous_version_id   TEXT,
      recycled_at           TEXT,
      purge_after           TEXT,
      deleted_at            TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_asset_project ON t_asset(project_id);
    CREATE INDEX IF NOT EXISTS idx_asset_lifecycle ON t_asset(lifecycle_state);
    CREATE INDEX IF NOT EXISTS idx_asset_health ON t_asset(health_state);
    CREATE INDEX IF NOT EXISTS idx_asset_hash ON t_asset(hash_sha256);

    CREATE TABLE IF NOT EXISTS t_asset_version (
      id                    TEXT PRIMARY KEY NOT NULL,
      asset_id              TEXT NOT NULL,
      version_number        INTEGER NOT NULL,
      storage_path          TEXT NOT NULL DEFAULT '',
      hash_sha256           TEXT NOT NULL DEFAULT '',
      size_bytes            INTEGER NOT NULL DEFAULT 0,
      mime_type             TEXT NOT NULL DEFAULT '',
      width                 INTEGER,
      height                INTEGER,
      duration_ms           INTEGER,
      created_by_operation  TEXT NOT NULL DEFAULT 'REPLACE',
      metadata_snapshot     TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_asset_version_asset ON t_asset_version(asset_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_asset_version_unique ON t_asset_version(asset_id, version_number);

    CREATE TABLE IF NOT EXISTS t_asset_reference (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      asset_id              TEXT NOT NULL,
      domain_type           TEXT NOT NULL,
      target_type           TEXT NOT NULL,
      target_id             TEXT NOT NULL,
      role                  TEXT NOT NULL DEFAULT 'primary',
      context               TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_asset_ref_asset ON t_asset_reference(asset_id);
    CREATE INDEX IF NOT EXISTS idx_asset_ref_target ON t_asset_reference(target_type, target_id);

    CREATE TABLE IF NOT EXISTS t_asset_tag (
      id                    TEXT PRIMARY KEY NOT NULL,
      asset_id              TEXT NOT NULL,
      namespace             TEXT NOT NULL DEFAULT 'default',
      name                  TEXT NOT NULL,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_asset_tag_asset ON t_asset_tag(asset_id);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_asset_tag_unique ON t_asset_tag(asset_id, namespace, name);

    CREATE TABLE IF NOT EXISTS t_generation_provenance (
      id                    TEXT PRIMARY KEY NOT NULL,
      asset_id              TEXT NOT NULL UNIQUE,
      project_id            TEXT NOT NULL,
      provider_id           TEXT,
      model_profile_id      TEXT,
      generation_task_id    TEXT,
      generation_type       TEXT NOT NULL DEFAULT 'unknown',
      prompt                TEXT,
      negative_prompt       TEXT,
      seed                  INTEGER,
      parameters            TEXT,
      source_project_id     TEXT,
      source_story_id       TEXT,
      source_scene_id       TEXT,
      source_character_id   TEXT,
      source_shot_id        TEXT,
      source_asset_ids      TEXT,
      provider_request_id   TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_provenance_asset ON t_generation_provenance(asset_id);

    CREATE TABLE IF NOT EXISTS t_temporary_asset_result (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      temp_path             TEXT NOT NULL,
      type                  TEXT NOT NULL DEFAULT 'image',
      mime                  TEXT,
      size                  INTEGER,
      hash                  TEXT,
      generation_provenance_draft TEXT,
      status                TEXT NOT NULL DEFAULT 'ACTIVE',
      promoted_asset_id     TEXT,
      expires_at            TEXT NOT NULL,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_temp_asset_project ON t_temporary_asset_result(project_id);
    CREATE INDEX IF NOT EXISTS idx_temp_asset_status ON t_temporary_asset_result(status);
    CREATE INDEX IF NOT EXISTS idx_temp_asset_expires ON t_temporary_asset_result(expires_at);

    CREATE TABLE IF NOT EXISTS t_asset_link (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      local_asset_id        TEXT NOT NULL,
      external_scope        TEXT NOT NULL,
      external_entity_type  TEXT NOT NULL,
      external_entity_id    TEXT NOT NULL,
      external_version_id   TEXT,
      relationship_type     TEXT NOT NULL DEFAULT 'sync',
      link_state            TEXT NOT NULL DEFAULT 'LINKED',
      last_synced_at        TEXT,
      last_synced_local_hash  TEXT,
      last_synced_external_hash TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (local_asset_id) REFERENCES t_asset(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_asset_link_local ON t_asset_link(local_asset_id);
    CREATE INDEX IF NOT EXISTS idx_asset_link_external ON t_asset_link(external_scope, external_entity_type, external_entity_id);

    -- B05: World Map tables (for Clone/Import WorldMap ID remap tests)
    CREATE TABLE IF NOT EXISTS t_world_map (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      name                  TEXT NOT NULL,
      coord_system          TEXT NOT NULL DEFAULT 'LOGICAL_2D',
      status                TEXT NOT NULL DEFAULT 'DRAFT',
      extent_json           TEXT,
      scale_json            TEXT,
      deleted_at            TEXT
    );

    CREATE TABLE IF NOT EXISTS t_region (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      world_map_id          TEXT NOT NULL,
      name                  TEXT NOT NULL,
      type                  TEXT NOT NULL DEFAULT 'CUSTOM',
      extent_json           TEXT,
      deleted_at            TEXT,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_spatial_area (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      region_id             TEXT,
      world_map_id          TEXT NOT NULL,
      name                  TEXT NOT NULL,
      type                  TEXT NOT NULL DEFAULT 'ZONE',
      position_json         TEXT,
      extent_json           TEXT,
      deleted_at            TEXT,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS t_spatial_relation (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      world_map_id          TEXT NOT NULL,
      source_area_id        TEXT NOT NULL,
      target_area_id        TEXT NOT NULL,
      direction             TEXT NOT NULL DEFAULT 'BIDIRECTIONAL',
      deleted_at            TEXT,
      FOREIGN KEY (world_map_id) REFERENCES t_world_map(id) ON DELETE CASCADE
    );

    -- B07: Terrain Normalization tables (for Clone/Import terrain ID remap tests)
    CREATE TABLE IF NOT EXISTS t_terrain (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      world_map_id          TEXT NOT NULL UNIQUE,
      status                TEXT NOT NULL DEFAULT 'PENDING',
      normalization_version TEXT,
      model_json            TEXT,
      heightmap_json        TEXT,
      canonical_bounds_json TEXT,
      world_map_scale_json  TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at            TEXT
    );

    CREATE TABLE IF NOT EXISTS t_terrain_source (
      id                    TEXT PRIMARY KEY NOT NULL,
      project_id            TEXT NOT NULL,
      terrain_id            TEXT NOT NULL,
      source_asset_id       TEXT NOT NULL,
      source_type           TEXT NOT NULL,
      adapter_id            TEXT NOT NULL,
      source_hash_sha256    TEXT NOT NULL,
      normalization_version TEXT,
      created_at            TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at            TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(terrain_id, source_asset_id)
    );
  `);
}
