import { DATABASE_SCOPES } from '../contexts/database-scope';
import type { MigrationDefinition } from './migration-types';

/**
 * Pre-M14 CR-02a — immutable SamplingRecipe and Placement snapshot children of a TerrainVersion.
 *
 * Why a migration: t_terrain_version records WHICH source bytes a normalization used, but nothing
 * about HOW they become geometry (sampling parameters, elevation mapping) and nothing about the
 * Placement in force then. Both are mutable live state (t_terrain.placement_json,
 * t_terrain.elevation_mapping_json), so an old version could not be reconstructed.
 *
 * Shape: two additive child tables, exactly one optional row per TerrainVersion each:
 * - t_terrain_version_sampling_recipe  — canonical recipe JSON + recipe_id (SHA-256 of the canonical
 *   JSON) + parameters_id (hash without the project-local source ids).
 * - t_terrain_version_placement_snapshot — the validated Placement values (east, north, elevation,
 *   rotation, uniform scale) as typed columns, whether it was an explicit identity (no placement was
 *   stored) and an integrity hash.
 * A version WITHOUT a child row has no historical record: legacy versions are never backfilled with
 * guessed values, and "missing" stays distinguishable from "recorded identity".
 *
 * Backward compatibility: two new tables, no change to any existing table, column, index, trigger or
 * row. t_terrain.placement_json (live, mutable) and the ElevationMapping column are untouched.
 * Deleting a project / terrain / version cascades to the children like the sibling version tables.
 *
 * Immutability (database level): UPDATE triggers refuse changes to every VALUE column. They allow the
 * identifier columns (id, project_id, terrain_id, terrain_version_id) to change because project
 * clone/import remaps ids with UPDATEs (remapOwnedProjectEntities). For the recipe, recipe_json and
 * recipe_id may change TOGETHER, and only together: a clone/import must rewrite the project-local
 * source ids inside the recipe and recompute its id. The database cannot verify that the new pair
 * is consistent; that, and the "no routine service updates" rule, are enforced by the repository
 * (no UPDATE API exists) and by hash verification on every read (TERRAIN_HISTORICAL_INTEGRITY_FAILED).
 *
 * Sort order: migrations run in ASCII id order; this id sorts after pre_m14_world_map_integration,
 * which creates t_terrain_version.
 */
export const PRE_M14_TERRAIN_VERSION_SNAPSHOT_MIGRATION: MigrationDefinition = {
  id: 'pre_m14_world_map_terrain_snapshots',
  scope: DATABASE_SCOPES.PROJECT,
  description:
    'Pre-M14 CR-02a: immutable SamplingRecipe and Placement snapshot children of a TerrainVersion',
  up: `
    CREATE TABLE t_terrain_version_sampling_recipe (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      terrain_id TEXT NOT NULL REFERENCES t_terrain(id) ON DELETE CASCADE,
      terrain_version_id TEXT NOT NULL UNIQUE REFERENCES t_terrain_version(id) ON DELETE CASCADE,
      recipe_schema_version TEXT NOT NULL,
      recipe_id TEXT NOT NULL CHECK (length(recipe_id) = 64),
      parameters_id TEXT NOT NULL CHECK (length(parameters_id) = 64),
      recipe_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_terrain_version_recipe_project ON t_terrain_version_sampling_recipe(project_id);
    CREATE INDEX idx_terrain_version_recipe_terrain ON t_terrain_version_sampling_recipe(terrain_id);

    CREATE TABLE t_terrain_version_placement_snapshot (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL REFERENCES t_project(id) ON DELETE CASCADE,
      terrain_id TEXT NOT NULL REFERENCES t_terrain(id) ON DELETE CASCADE,
      terrain_version_id TEXT NOT NULL UNIQUE REFERENCES t_terrain_version(id) ON DELETE CASCADE,
      snapshot_schema_version TEXT NOT NULL,
      contract_version TEXT NOT NULL,
      origin_east REAL NOT NULL,
      origin_north REAL NOT NULL,
      origin_elevation REAL NOT NULL,
      rotation_degrees REAL NOT NULL,
      scale REAL NOT NULL CHECK (scale > 0),
      captured_as_default_identity INTEGER NOT NULL CHECK (captured_as_default_identity IN (0, 1)),
      snapshot_hash TEXT NOT NULL CHECK (length(snapshot_hash) = 64),
      created_at TEXT NOT NULL
    );
    CREATE INDEX idx_terrain_version_placement_project ON t_terrain_version_placement_snapshot(project_id);
    CREATE INDEX idx_terrain_version_placement_terrain ON t_terrain_version_placement_snapshot(terrain_id);

    CREATE TRIGGER trg_terrain_version_recipe_owner
    BEFORE INSERT ON t_terrain_version_sampling_recipe
    WHEN NOT EXISTS (
      SELECT 1 FROM t_terrain_version v
      WHERE v.id = NEW.terrain_version_id AND v.terrain_id = NEW.terrain_id AND v.project_id = NEW.project_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'sampling recipe must belong to the terrain version of the same terrain and project');
    END;

    CREATE TRIGGER trg_terrain_version_placement_owner
    BEFORE INSERT ON t_terrain_version_placement_snapshot
    WHEN NOT EXISTS (
      SELECT 1 FROM t_terrain_version v
      WHERE v.id = NEW.terrain_version_id AND v.terrain_id = NEW.terrain_id AND v.project_id = NEW.project_id
    )
    BEGIN
      SELECT RAISE(ABORT, 'placement snapshot must belong to the terrain version of the same terrain and project');
    END;

    CREATE TRIGGER trg_terrain_version_recipe_immutable
    BEFORE UPDATE ON t_terrain_version_sampling_recipe
    WHEN NEW.recipe_schema_version IS NOT OLD.recipe_schema_version
      OR NEW.parameters_id IS NOT OLD.parameters_id
      OR NEW.created_at IS NOT OLD.created_at
      OR (NEW.recipe_json IS NOT OLD.recipe_json AND NEW.recipe_id IS OLD.recipe_id)
      OR (NEW.recipe_id IS NOT OLD.recipe_id AND NEW.recipe_json IS OLD.recipe_json)
    BEGIN
      SELECT RAISE(ABORT, 'sampling recipes are immutable');
    END;

    CREATE TRIGGER trg_terrain_version_placement_immutable
    BEFORE UPDATE ON t_terrain_version_placement_snapshot
    WHEN NEW.snapshot_schema_version IS NOT OLD.snapshot_schema_version
      OR NEW.contract_version IS NOT OLD.contract_version
      OR NEW.origin_east IS NOT OLD.origin_east
      OR NEW.origin_north IS NOT OLD.origin_north
      OR NEW.origin_elevation IS NOT OLD.origin_elevation
      OR NEW.rotation_degrees IS NOT OLD.rotation_degrees
      OR NEW.scale IS NOT OLD.scale
      OR NEW.captured_as_default_identity IS NOT OLD.captured_as_default_identity
      OR NEW.snapshot_hash IS NOT OLD.snapshot_hash
      OR NEW.created_at IS NOT OLD.created_at
    BEGIN
      SELECT RAISE(ABORT, 'terrain placement snapshots are immutable');
    END;
  `,
  down: `
    DROP TRIGGER IF EXISTS trg_terrain_version_placement_immutable;
    DROP TRIGGER IF EXISTS trg_terrain_version_recipe_immutable;
    DROP TRIGGER IF EXISTS trg_terrain_version_placement_owner;
    DROP TRIGGER IF EXISTS trg_terrain_version_recipe_owner;
    DROP TABLE IF EXISTS t_terrain_version_placement_snapshot;
    DROP TABLE IF EXISTS t_terrain_version_sampling_recipe;
  `,
};
