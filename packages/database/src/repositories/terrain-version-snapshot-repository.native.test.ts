/**
 * TerrainVersionSnapshotRepository — real SQLite + production migrations (native)
 *
 * Insert-only API, verified reads, structured integrity failures, fresh copies.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import Database from 'better-sqlite3';
import { HairuiboError, WORLD_MAP_ERROR_CODES as E } from '@hairuibo/error-codes';
import type { SamplingRecipe, TerrainPlacement } from '@hairuibo/shared-types';
import { MigrationRunner } from '../migrations/migration-runner';
import { getMigrationsForScope } from '../migrations/builtin-migrations';
import { DATABASE_SCOPES } from '../contexts/database-scope';
import { TerrainVersionSnapshotRepository } from './terrain-version-snapshot-repository';
import {
  buildSamplingRecipe,
  canonicalSamplingRecipeJson,
  computeSamplingRecipeId,
} from '../services/terrain-historical-records';

const SHA = 'a'.repeat(64);
const MAPPING = {
  minElevationMeters: 0,
  maxElevationMeters: 100,
  heightmapMinValue: 0,
  heightmapMaxValue: 255,
};
const PLACEMENT: TerrainPlacement = {
  contractVersion: '1.0.0',
  origin: { x: -15, y: 42, elevation: -3 },
  rotationDegrees: -37.5,
  scale: 0.5,
};

function recipe(): SamplingRecipe {
  return buildSamplingRecipe(
    {
      sampleSemantics: 'PIXEL_CENTER',
      spacingX: 2,
      spacingZ: 3,
      origin: { x: 0, z: 0 },
      rowAxis: '-Z',
      elevationMapping: MAPPING,
    },
    {
      assetId: 'asset-1',
      assetVersionId: 'av-1',
      sha256: SHA,
      sizeBytes: 100,
      bitDepth: 8,
      width: 4,
      height: 3,
      rasterFormat: 'PNG',
      interlaced: false,
    },
  ).recipe;
}

describe('TerrainVersionSnapshotRepository (native)', () => {
  let db: Database.Database;
  let repo: TerrainVersionSnapshotRepository;
  const key = { projectId: 'p1', terrainId: 't-1', terrainVersionId: 'tv-1' };

  beforeEach(() => {
    db = new Database(':memory:');
    db.pragma('foreign_keys = ON');
    expect(
      new MigrationRunner().run(db, getMigrationsForScope(DATABASE_SCOPES.PROJECT)).errors,
    ).toEqual([]);
    db.exec(`
      INSERT INTO t_project (id, name, type, storage_path) VALUES ('p1', 'P1', 'FILM', '/p1');
      INSERT INTO t_world_map (id, project_id, name) VALUES ('wm-1', 'p1', '世界');
      INSERT INTO t_terrain (id, project_id, world_map_id, status, normalization_version) VALUES ('t-1', 'p1', 'wm-1', 'NORMALIZED', '1.0.0');
      INSERT INTO t_terrain_version (id, project_id, terrain_id, version_number, normalization_version, source_fingerprint, created_at) VALUES ('tv-1', 'p1', 't-1', 1, '1.0.0', 'fp', 'now'), ('tv-2', 'p1', 't-1', 2, '1.0.0', 'fp', 'now');
    `);
    repo = new TerrainVersionSnapshotRepository(db);
  });
  afterEach(() => db.close());

  const failure = (fn: () => unknown): HairuiboError => {
    try {
      fn();
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      return error as HairuiboError;
    }
    throw new Error('expected a failure');
  };

  it('a version without records reads as null (never a default)', () => {
    expect(repo.findPlacementSnapshot('tv-1', 'p1')).toBeNull();
    expect(repo.findSamplingRecipe('tv-1', 'p1')).toBeNull();
    expect(repo.presenceByTerrain('t-1', 'p1').size).toBe(0);
  });

  it('stores and returns a placement snapshot exactly; the identity flag is kept apart from "missing"', () => {
    repo.insertPlacementSnapshot({
      ...key,
      placement: PLACEMENT,
      capturedAsDefaultIdentity: false,
    });
    repo.insertPlacementSnapshot({
      ...key,
      terrainVersionId: 'tv-2',
      placement: {
        contractVersion: '1.0.0',
        origin: { x: 0, y: 0, elevation: 0 },
        rotationDegrees: 0,
        scale: 1,
      },
      capturedAsDefaultIdentity: true,
    });
    const a = repo.findPlacementSnapshot('tv-1', 'p1')!;
    expect(a.placement).toEqual(PLACEMENT);
    expect(a.capturedAsDefaultIdentity).toBe(false);
    expect(a.snapshotHash).toMatch(/^[0-9a-f]{64}$/);
    const b = repo.findPlacementSnapshot('tv-2', 'p1')!;
    expect(b.capturedAsDefaultIdentity).toBe(true);
    expect(b.placement.scale).toBe(1);
    // another project cannot read it
    expect(repo.findPlacementSnapshot('tv-1', 'other-project')).toBeNull();
  });

  it('returns fresh copies: mutating a result never changes the stored record', () => {
    repo.insertPlacementSnapshot({
      ...key,
      placement: PLACEMENT,
      capturedAsDefaultIdentity: false,
    });
    repo.insertSamplingRecipe({ ...key, recipe: recipe() });
    const placement = repo.findPlacementSnapshot('tv-1', 'p1')!;
    (placement.placement as { scale: number }).scale = 99;
    (placement.placement.origin as { x: number }).x = 99;
    expect(repo.findPlacementSnapshot('tv-1', 'p1')!.placement).toEqual(PLACEMENT);
    const stored = repo.findSamplingRecipe('tv-1', 'p1')!;
    (stored.recipe.grid as { spacingX: number }).spacingX = 99;
    expect(repo.findSamplingRecipe('tv-1', 'p1')!.recipe.grid.spacingX).toBe(2);
  });

  it('stores the recipe canonically with recipeId = SHA-256 of that canonical JSON', () => {
    const stored = repo.insertSamplingRecipe({ ...key, recipe: recipe() });
    expect(stored.recipeId).toBe(computeSamplingRecipeId(recipe()));
    const row = db
      .prepare(
        'SELECT recipe_json, recipe_id, parameters_id FROM t_terrain_version_sampling_recipe',
      )
      .get() as { recipe_json: string; recipe_id: string; parameters_id: string };
    expect(row.recipe_id).toBe(stored.recipeId);
    expect(row.recipe_json).toBe(canonicalSamplingRecipeJson(recipe()));
    expect(JSON.parse(row.recipe_json)).toEqual(recipe());
    expect(repo.findSamplingRecipe('tv-1', 'p1')).toEqual(stored);
  });

  it('refuses an invalid recipe with a structured error and writes nothing', () => {
    const bad = {
      ...recipe(),
      grid: { ...recipe().grid, spacingX: -1 },
    } as unknown as SamplingRecipe;
    expect(failure(() => repo.insertSamplingRecipe({ ...key, recipe: bad })).code).toBe(
      E.TERRAIN_SAMPLING_RECIPE_INVALID,
    );
    expect(repo.findSamplingRecipe('tv-1', 'p1')).toBeNull();
  });

  it('reports which versions have which records (no payload)', () => {
    repo.insertPlacementSnapshot({
      ...key,
      placement: PLACEMENT,
      capturedAsDefaultIdentity: false,
    });
    repo.insertSamplingRecipe({ ...key, terrainVersionId: 'tv-2', recipe: recipe() });
    const presence = repo.presenceByTerrain('t-1', 'p1');
    expect(presence.get('tv-1')).toEqual({ placementSnapshot: true, samplingRecipe: false });
    expect(presence.get('tv-2')).toEqual({ placementSnapshot: false, samplingRecipe: true });
  });

  describe('integrity verification on read', () => {
    beforeEach(() => {
      repo.insertPlacementSnapshot({
        ...key,
        placement: PLACEMENT,
        capturedAsDefaultIdentity: false,
      });
      repo.insertSamplingRecipe({ ...key, recipe: recipe() });
    });

    it('recipeId is verified ON ITS OWN: a rewritten pair with an id that does not hash the content fails', () => {
      // change only a project-local id (so parametersId stays valid) and keep an unrelated id
      const row = db.prepare('SELECT recipe_json FROM t_terrain_version_sampling_recipe').get() as {
        recipe_json: string;
      };
      const forged = row.recipe_json.replace('"assetId":"asset-1"', '"assetId":"asset-2"');
      expect(forged).not.toBe(row.recipe_json);
      db.prepare('UPDATE t_terrain_version_sampling_recipe SET recipe_json = ?, recipe_id = ?').run(
        forged,
        'e'.repeat(64),
      );
      const error = failure(() => repo.findSamplingRecipe('tv-1', 'p1'));
      expect(error.code).toBe(E.TERRAIN_HISTORICAL_INTEGRITY_FAILED);
      expect(error.message).toContain('recipeId');
    });

    it('a rewritten pair that changes a parameter fails the parametersId check', () => {
      const row = db.prepare('SELECT recipe_json FROM t_terrain_version_sampling_recipe').get() as {
        recipe_json: string;
      };
      const forged = row.recipe_json.replace('"spacingX":2', '"spacingX":4');
      db.prepare('UPDATE t_terrain_version_sampling_recipe SET recipe_json = ?, recipe_id = ?').run(
        forged,
        'e'.repeat(64),
      );
      expect(failure(() => repo.findSamplingRecipe('tv-1', 'p1')).code).toBe(
        E.TERRAIN_HISTORICAL_INTEGRITY_FAILED,
      );
    });

    it('unreadable JSON and a recipe that no longer validates are integrity failures, not repairs', () => {
      db.prepare('UPDATE t_terrain_version_sampling_recipe SET recipe_json = ?, recipe_id = ?').run(
        '{not json',
        'e'.repeat(64),
      );
      expect(failure(() => repo.findSamplingRecipe('tv-1', 'p1')).code).toBe(
        E.TERRAIN_HISTORICAL_INTEGRITY_FAILED,
      );
      db.prepare('UPDATE t_terrain_version_sampling_recipe SET recipe_json = ?, recipe_id = ?').run(
        '{"recipeSchemaVersion":"1.0.0"}',
        'f'.repeat(64),
      );
      expect(failure(() => repo.findSamplingRecipe('tv-1', 'p1')).code).toBe(
        E.TERRAIN_HISTORICAL_INTEGRITY_FAILED,
      );
    });

    it('placement values changed behind the trigger fail the snapshot hash', () => {
      db.exec('DROP TRIGGER trg_terrain_version_placement_immutable');
      db.prepare('UPDATE t_terrain_version_placement_snapshot SET rotation_degrees = 10').run();
      expect(failure(() => repo.findPlacementSnapshot('tv-1', 'p1')).code).toBe(
        E.TERRAIN_HISTORICAL_INTEGRITY_FAILED,
      );
    });

    it('a stored placement that no longer validates is an integrity failure (e.g. scale columns forged to 0 would be a CHECK; rotation out of range is caught)', () => {
      db.exec('DROP TRIGGER trg_terrain_version_placement_immutable');
      db.prepare('UPDATE t_terrain_version_placement_snapshot SET rotation_degrees = 720').run();
      expect(failure(() => repo.findPlacementSnapshot('tv-1', 'p1')).code).toBe(
        E.TERRAIN_HISTORICAL_INTEGRITY_FAILED,
      );
    });
  });
});
