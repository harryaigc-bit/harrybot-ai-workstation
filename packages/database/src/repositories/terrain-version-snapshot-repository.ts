/**
 * Terrain Version Snapshot Repository — Pre-M14 CR-02a
 *
 * Immutable children of a TerrainVersion: the SamplingRecipe (t_terrain_version_sampling_recipe)
 * and the Placement snapshot (t_terrain_version_placement_snapshot). Rows are only ever INSERTED
 * here; there is no update and no delete API (deletion is the foreign-key cascade of the project /
 * terrain / version). Callers insert inside the transaction that creates the version.
 *
 * Every read re-verifies the stored record: the recipe is parsed, strictly re-validated and its
 * recipeId / parametersId recomputed; the Placement columns are re-validated with the existing
 * TerrainPlacement validator and their hash recomputed. A mismatch is a structured
 * TERRAIN_HISTORICAL_INTEGRITY_FAILED — the stored value is never silently replaced or "repaired".
 * Returned objects are fresh copies; callers cannot mutate stored state through them.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES } from '@hairuibo/error-codes';
import {
  SAMPLING_RECIPE_SCHEMA_VERSION,
  TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION,
  type SamplingRecipe,
  type TerrainPlacement,
  type TerrainPlacementSnapshot,
} from '@hairuibo/shared-types';
import {
  canonicalSamplingRecipeJson,
  computePlacementSnapshotHash,
  computeSamplingParametersId,
  computeSamplingRecipeId,
  placementToSnapshotValues,
  snapshotValuesToPlacement,
  validateSamplingRecipe,
} from '../services/terrain-historical-records';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';

export interface StoredSamplingRecipe {
  readonly id: string;
  readonly terrainVersionId: string;
  readonly recipe: SamplingRecipe;
  readonly recipeId: string;
  readonly parametersId: string;
  readonly recipeSchemaVersion: string;
  readonly createdAt: string;
}

export interface InsertPlacementSnapshotInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly terrainVersionId: string;
  readonly placement: TerrainPlacement;
  /** true: no placement was stored, the identity placement applied. */
  readonly capturedAsDefaultIdentity: boolean;
}

export interface InsertSamplingRecipeInput {
  readonly projectId: string;
  readonly terrainId: string;
  readonly terrainVersionId: string;
  readonly recipe: SamplingRecipe;
}

/** Which historical records exist for a version. */
export interface VersionRecordPresence {
  readonly placementSnapshot: boolean;
  readonly samplingRecipe: boolean;
}

function integrityFailure(what: string, terrainVersionId: string, reason: string): HairuiboError {
  return new HairuiboError(
    WORLD_MAP_ERROR_CODES.TERRAIN_HISTORICAL_INTEGRITY_FAILED,
    `Stored ${what} of terrain version ${terrainVersionId} failed verification: ${reason}`,
    { terrainVersionId, record: what, reason },
  );
}

export class TerrainVersionSnapshotRepository {
  private readonly db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Placement snapshot -------------------------------------------------------------------

  /** Insert the snapshot of a version (inside the version-creation transaction). */
  insertPlacementSnapshot(input: InsertPlacementSnapshotInput): void {
    const values = placementToSnapshotValues(input.placement);
    this.db
      .prepare(
        `INSERT INTO t_terrain_version_placement_snapshot (id, project_id, terrain_id, terrain_version_id, snapshot_schema_version, contract_version, origin_east, origin_north, origin_elevation, rotation_degrees, scale, captured_as_default_identity, snapshot_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        generateUuid(),
        input.projectId,
        input.terrainId,
        input.terrainVersionId,
        TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION,
        values.contractVersion,
        values.east,
        values.north,
        values.elevation,
        values.rotationDegrees,
        values.scale,
        input.capturedAsDefaultIdentity ? 1 : 0,
        computePlacementSnapshotHash(values),
        nowIso(),
      );
  }

  /** The verified snapshot of one version, or null when none was recorded (legacy version). */
  findPlacementSnapshot(
    terrainVersionId: string,
    projectId: string,
  ): TerrainPlacementSnapshot | null {
    const row = this.db
      .prepare(
        `SELECT * FROM t_terrain_version_placement_snapshot WHERE terrain_version_id = ? AND project_id = ?`,
      )
      .get(terrainVersionId, projectId) as Record<string, unknown> | undefined;
    if (row === undefined) return null;
    const values = {
      contractVersion: row['contract_version'] as string,
      east: row['origin_east'] as number,
      north: row['origin_north'] as number,
      elevation: row['origin_elevation'] as number,
      rotationDegrees: row['rotation_degrees'] as number,
      scale: row['scale'] as number,
    };
    if (row['snapshot_schema_version'] !== TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION) {
      throw integrityFailure('placement snapshot', terrainVersionId, 'unsupported schema version');
    }
    const rebuilt = snapshotValuesToPlacement(values);
    if (!rebuilt.ok) {
      throw integrityFailure(
        'placement snapshot',
        terrainVersionId,
        'placement values are invalid',
      );
    }
    if (computePlacementSnapshotHash(values) !== row['snapshot_hash']) {
      throw integrityFailure('placement snapshot', terrainVersionId, 'hash mismatch');
    }
    return {
      snapshotId: row['id'] as string,
      terrainId: row['terrain_id'] as string,
      terrainVersionId: row['terrain_version_id'] as string,
      snapshotSchemaVersion: TERRAIN_PLACEMENT_SNAPSHOT_SCHEMA_VERSION,
      placement: rebuilt.placement,
      capturedAsDefaultIdentity: row['captured_as_default_identity'] === 1,
      snapshotHash: row['snapshot_hash'],
      capturedAt: row['created_at'] as string,
    };
  }

  // ---- Sampling recipe ----------------------------------------------------------------------

  /** Validate and insert the canonical recipe of a version (inside the version-creation transaction). */
  insertSamplingRecipe(input: InsertSamplingRecipeInput): StoredSamplingRecipe {
    const result = validateSamplingRecipe(input.recipe);
    if (!result.valid) {
      throw new HairuiboError(
        WORLD_MAP_ERROR_CODES.TERRAIN_SAMPLING_RECIPE_INVALID,
        'Sampling recipe is invalid',
        { issues: result.errors.slice(0, 8).map((e) => `${e.field}: ${e.message}`) },
      );
    }
    const recipe = result.recipe;
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO t_terrain_version_sampling_recipe (id, project_id, terrain_id, terrain_version_id, recipe_schema_version, recipe_id, parameters_id, recipe_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.terrainId,
        input.terrainVersionId,
        SAMPLING_RECIPE_SCHEMA_VERSION,
        computeSamplingRecipeId(recipe),
        computeSamplingParametersId(recipe),
        canonicalSamplingRecipeJson(recipe),
        now,
      );
    return {
      id,
      terrainVersionId: input.terrainVersionId,
      recipe,
      recipeId: computeSamplingRecipeId(recipe),
      parametersId: computeSamplingParametersId(recipe),
      recipeSchemaVersion: SAMPLING_RECIPE_SCHEMA_VERSION,
      createdAt: now,
    };
  }

  /** The verified recipe of one version, or null when none was recorded. */
  findSamplingRecipe(terrainVersionId: string, projectId: string): StoredSamplingRecipe | null {
    const row = this.db
      .prepare(
        `SELECT * FROM t_terrain_version_sampling_recipe WHERE terrain_version_id = ? AND project_id = ?`,
      )
      .get(terrainVersionId, projectId) as Record<string, unknown> | undefined;
    if (row === undefined) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(row['recipe_json'] as string);
    } catch {
      throw integrityFailure('sampling recipe', terrainVersionId, 'recipe JSON is unreadable');
    }
    const result = validateSamplingRecipe(parsed);
    if (!result.valid) {
      throw integrityFailure('sampling recipe', terrainVersionId, 'recipe no longer validates');
    }
    const recipe = result.recipe;
    if (row['recipe_schema_version'] !== recipe.recipeSchemaVersion) {
      throw integrityFailure('sampling recipe', terrainVersionId, 'schema version mismatch');
    }
    if (computeSamplingRecipeId(recipe) !== row['recipe_id']) {
      throw integrityFailure(
        'sampling recipe',
        terrainVersionId,
        'recipeId does not match content',
      );
    }
    if (computeSamplingParametersId(recipe) !== row['parameters_id']) {
      throw integrityFailure('sampling recipe', terrainVersionId, 'parametersId mismatch');
    }
    return {
      id: row['id'] as string,
      terrainVersionId: row['terrain_version_id'] as string,
      recipe,
      recipeId: row['recipe_id'],
      parametersId: row['parameters_id'],
      recipeSchemaVersion: row['recipe_schema_version'],
      createdAt: row['created_at'] as string,
    };
  }

  // ---- Presence (cheap flags for version listings) ------------------------------------------

  /** Presence of the two children for every version of a terrain (no payload, no verification). */
  presenceByTerrain(terrainId: string, projectId: string): Map<string, VersionRecordPresence> {
    const placements = this.db
      .prepare(
        `SELECT terrain_version_id FROM t_terrain_version_placement_snapshot WHERE terrain_id = ? AND project_id = ?`,
      )
      .all(terrainId, projectId) as Array<{ terrain_version_id: string }>;
    const recipes = this.db
      .prepare(
        `SELECT terrain_version_id FROM t_terrain_version_sampling_recipe WHERE terrain_id = ? AND project_id = ?`,
      )
      .all(terrainId, projectId) as Array<{ terrain_version_id: string }>;
    const placementIds = new Set(placements.map((p) => p.terrain_version_id));
    const recipeIds = new Set(recipes.map((r) => r.terrain_version_id));
    const result = new Map<string, VersionRecordPresence>();
    for (const id of new Set([...placementIds, ...recipeIds])) {
      result.set(id, {
        placementSnapshot: placementIds.has(id),
        samplingRecipe: recipeIds.has(id),
      });
    }
    return result;
  }
}
