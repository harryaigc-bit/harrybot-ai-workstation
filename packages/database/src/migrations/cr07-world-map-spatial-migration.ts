import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * CR-07 — WorldMap spatial objects (creative spatial editing).
 *
 * Two additive tables, no change to any existing table, column, index, trigger or row:
 * - t_world_map_spatial_object: one row per object. Semantic identity (id, kind, name), hierarchy
 *   (parent_id, self-referencing, cascading to the subtree), the LOCAL rigid transform in the parent's
 *   frame (WorldMap ENU frame at the top level: east, north, up in meters; rotation in degrees,
 *   intrinsic Z-X-Y), the footprint size, the replaceable geometry representation (representation_json)
 *   and the optional soft references of a future ASSET_MODEL representation (asset_id /
 *   asset_version_id, kept in sync by the service so project clone/import can remap them).
 * - t_world_map_spatial_scene: one row per WorldMap with the scene revision (optimistic concurrency for
 *   the explicit Save). A map without a row has revision 0 and no objects.
 *
 * The live scene is NOT part of a TerrainVersion: no historical scene snapshots exist and none are
 * created or back-filled. Deleting a project or a world map cascades to both tables.
 *
 * Sort order: migrations run in ASCII id order; this id sorts after every migration it depends on
 * (t_project, t_world_map).
 */
export const CR07_WORLD_MAP_SPATIAL_MIGRATION: MigrationDefinition = {
  id: 'm13b_cr07_world_map_spatial_objects',
  scope: DATABASE_SCOPES.PROJECT,
  description:
    'CR-07: WorldMap spatial objects (hierarchy, transforms, representation) and scene revision',
  up: `
    CREATE TABLE t_world_map_spatial_object (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      world_map_id TEXT NOT NULL REFERENCES t_world_map(id) ON DELETE CASCADE,
      parent_id TEXT REFERENCES t_world_map_spatial_object(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK (kind IN ('OBSTACLE','MOUNTAIN','RIVER','BUILDING','FLOOR','ROOM','FURNITURE')),
      name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
      pos_x REAL NOT NULL,
      pos_y REAL NOT NULL,
      pos_z REAL NOT NULL,
      rot_yaw REAL NOT NULL,
      rot_pitch REAL NOT NULL CHECK (rot_pitch BETWEEN -90 AND 90),
      rot_roll REAL NOT NULL,
      size_x REAL NOT NULL CHECK (size_x > 0),
      size_y REAL NOT NULL CHECK (size_y > 0),
      size_z REAL NOT NULL CHECK (size_z > 0),
      representation_json TEXT NOT NULL,
      asset_id TEXT,
      asset_version_id TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version >= 1),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (parent_id IS NULL OR parent_id <> id),
      CHECK ((asset_id IS NULL) = (asset_version_id IS NULL))
    );
    CREATE INDEX idx_world_map_spatial_object_map ON t_world_map_spatial_object(world_map_id);
    CREATE INDEX idx_world_map_spatial_object_project ON t_world_map_spatial_object(project_id);
    CREATE INDEX idx_world_map_spatial_object_parent ON t_world_map_spatial_object(parent_id);

    CREATE TABLE t_world_map_spatial_scene (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      world_map_id TEXT NOT NULL UNIQUE REFERENCES t_world_map(id) ON DELETE CASCADE,
      revision INTEGER NOT NULL CHECK (revision >= 0),
      schema_version INTEGER NOT NULL DEFAULT 1 CHECK (schema_version >= 1),
      updated_at TEXT NOT NULL
    );
    CREATE INDEX idx_world_map_spatial_scene_project ON t_world_map_spatial_scene(project_id);
  `,
  down: `
    DROP TABLE IF EXISTS t_world_map_spatial_scene;
    DROP TABLE IF EXISTS t_world_map_spatial_object;
  `,
};
