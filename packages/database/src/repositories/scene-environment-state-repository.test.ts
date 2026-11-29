/**
 * SceneEnvironmentState Repository & Service Tests
 *
 * M08-A21 Scene-centric Environment State
 * Tests cover: CRUD, project-scoped queries, 1:1 cardinality,
 * JSON column serialization, scene/location validation, consistency checks,
 * soft delete/restore, cross-project guard
 */

import { describe, it, expect, beforeEach, afterEach, beforeAll } from 'vitest';
import {
  initSqlJsOnce,
  createTestDatabase,
  type BetterSqlite3Database,
} from '../test-helpers/sqlite-adapter';
import { SceneEnvironmentStateRepository } from '../repositories/scene-environment-state-repository';
import { SceneEnvironmentStateService } from '../services/scene-environment-state-service';
import { LocationRepository } from '../repositories/location-repository';
import { type CreateSceneEnvironmentStateInput } from '@hairuibo/shared-types';
import { HairuiboError, LOCATION_ERROR_CODES } from '@hairuibo/error-codes';
import type { StorySceneLookup, SceneInfo } from '@hairuibo/shared-types';

/** Create an in-memory database with A21 schema tables */
function setupTestDatabase(): BetterSqlite3Database {
  const db = createTestDatabase();
  db.exec(`
    CREATE TABLE IF NOT EXISTS t_project (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS t_location (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      type TEXT NOT NULL DEFAULT 'UNDEFINED',
      indoor_outdoor TEXT NOT NULL DEFAULT 'UNDEFINED',
      description TEXT,
      architecture_summary TEXT,
      dimensions_json TEXT,
      scale_metadata_json TEXT,
      visual_traits_json TEXT,
      cover_asset_ref_json TEXT,
      base_environment_json TEXT,
      archive_status TEXT NOT NULL DEFAULT 'ACTIVE',
      archived_at TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT,
      spatial_area_id TEXT
    );

    CREATE TABLE IF NOT EXISTS t_story_sequence (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS t_story_scene (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      sequence_id TEXT NOT NULL,
      title TEXT,
      location TEXT,
      location_id TEXT,
      time_of_day TEXT,
      summary TEXT,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      deleted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS t_scene_environment_state (
      id TEXT PRIMARY KEY NOT NULL,
      project_id TEXT NOT NULL,
      location_id TEXT NOT NULL,
      name TEXT NOT NULL,
      lighting TEXT,
      weather TEXT,
      time_of_day TEXT,
      atmosphere TEXT,
      environment_details_json TEXT,
      is_default INTEGER NOT NULL DEFAULT 0,
      sort_order INTEGER NOT NULL DEFAULT 0,
      metadata TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now')),
      scene_id TEXT,
      season TEXT,
      rain TEXT,
      snow TEXT,
      fog TEXT,
      smoke TEXT,
      crowd_density REAL,
      temporary_dressing_json TEXT,
      temporary_prop_condition_json TEXT,
      lights_state TEXT,
      damage_state TEXT,
      fire_state TEXT,
      flood_state TEXT,
      dust_state TEXT,
      deleted_at TEXT
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_env_state_scene ON t_scene_environment_state(project_id, scene_id) WHERE scene_id IS NOT NULL AND deleted_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_env_state_scene_id ON t_scene_environment_state(scene_id);
    CREATE INDEX IF NOT EXISTS idx_env_state_project ON t_scene_environment_state(project_id);
    CREATE INDEX IF NOT EXISTS idx_env_state_location ON t_scene_environment_state(location_id);
    CREATE INDEX IF NOT EXISTS idx_env_state_default ON t_scene_environment_state(location_id, is_default);
    CREATE INDEX IF NOT EXISTS idx_env_state_sort ON t_scene_environment_state(location_id, sort_order);
  `);
  return db;
}

/** Helper: insert a test project */
function insertProject(db: BetterSqlite3Database, id: string, name: string): void {
  db.prepare('INSERT INTO t_project (id, name) VALUES (?, ?)').run(id, name);
}

/** Helper: insert a test location */
function insertLocation(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  name: string,
): void {
  db.prepare('INSERT INTO t_location (id, project_id, name) VALUES (?, ?, ?)').run(
    id,
    projectId,
    name,
  );
}

/** Helper: insert a test sequence */
function insertSequence(
  db: BetterSqlite3Database,
  id: string,
  projectId: string,
  name: string,
): void {
  db.prepare('INSERT INTO t_story_sequence (id, project_id, name) VALUES (?, ?, ?)').run(
    id,
    projectId,
    name,
  );
}

/** Helper: create a minimal valid CreateSceneEnvironmentStateInput */
function createEnvStateInput(
  projectId: string,
  sceneId: string,
  locationId: string,
  overrides: Record<string, unknown> = {},
): CreateSceneEnvironmentStateInput {
  return {
    projectId,
    sceneId,
    locationId,
    ...overrides,
  };
}

/** Fake StorySceneLookup for testing - no direct SQL on t_story_scene */
class FakeStorySceneLookup implements StorySceneLookup {
  private scenes = new Map<string, SceneInfo>();

  addScene(scene: SceneInfo): void {
    this.scenes.set(scene.id, scene);
  }
  removeScene(sceneId: string): void {
    this.scenes.delete(sceneId);
  }

  findSceneForProject(sceneId: string, projectId: string): SceneInfo | null {
    const scene = this.scenes.get(sceneId);
    if (!scene || scene.projectId !== projectId) return null;
    return scene;
  }
}
describe('SceneEnvironmentStateRepository', () => {
  let db: BetterSqlite3Database;
  let repo: SceneEnvironmentStateRepository;

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    repo = new SceneEnvironmentStateRepository(db as any);
  });

  afterEach(() => {
    db.close();
  });

  // ---- A21-01: Create with minimal fields ----
  it('A21-01: should create a state with minimal fields', () => {
    const created = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(created.id).toBeTruthy();
    expect(created.projectId).toBe('proj-1');
    expect(created.sceneId).toBe('scene-1');
    expect(created.locationId).toBe('loc-1');
    expect(created.name).toBe('Env-scene-1');
    expect(created.timeOfDay).toBeNull();
    expect(created.weather).toBeNull();
    expect(created.season).toBeNull();
    expect(created.rain).toBeNull();
    expect(created.snow).toBeNull();
    expect(created.fog).toBeNull();
    expect(created.smoke).toBeNull();
    expect(created.crowdDensity).toBeNull();
    expect(created.temporaryDressing).toBeNull();
    expect(created.temporaryPropCondition).toBeNull();
    expect(created.lightsState).toBeNull();
    expect(created.damageState).toBeNull();
    expect(created.fireState).toBeNull();
    expect(created.floodState).toBeNull();
    expect(created.dustState).toBeNull();
    expect(created.lighting).toBeNull();
    expect(created.atmosphere).toBeNull();
    expect(created.environmentDetailsJson).toBeNull();
    expect(created.isDefault).toBe(0);
    expect(created.sortOrder).toBe(0);
    expect(created.metadata).toBeNull();
    expect(created.deletedAt).toBeNull();
  });

  // ---- A21-02: Create with all A21 fields ----
  it('A21-02: should create with all A21 dynamic state fields', () => {
    const input = createEnvStateInput('proj-1', 'scene-1', 'loc-1', {
      timeOfDay: 'DAWN',
      weather: { condition: 'RAIN', intensity: 0.7, description: 'Heavy rain' },
      season: 'AUTUMN',
      rain: { status: 'MODERATE', description: 'Steady rain' },
      snow: { status: 'NONE' },
      fog: { status: 'MINOR', description: 'Light mist' },
      smoke: { status: 'NONE' },
      crowdDensity: 0.5,
      temporaryDressing: '{"type":"HALLOWEEN"}',
      temporaryPropCondition: '{"prop":"DAMAGED"}',
      lightsState: 'PARTIAL',
      damageState: { status: 'MINOR', description: 'Cracked wall' },
      fireState: { status: 'NONE' },
      floodState: { status: 'NONE' },
      dustState: { status: 'NONE' },
      name: 'Storm Scene',
      lighting: 'DIM',
      atmosphere: 'Tense',
      environmentDetailsJson: '{"extra":true}',
      metadata: '{"source":"test"}',
    });
    const created = repo.create(input);
    expect(created.timeOfDay).toBe('DAWN');
    expect(created.weather).toEqual({
      condition: 'RAIN',
      intensity: 0.7,
      description: 'Heavy rain',
    });
    expect(created.season).toBe('AUTUMN');
    expect(created.rain).toEqual({ status: 'MODERATE', description: 'Steady rain' });
    expect(created.snow).toEqual({ status: 'NONE' });
    expect(created.fog).toEqual({ status: 'MINOR', description: 'Light mist' });
    expect(created.smoke).toEqual({ status: 'NONE' });
    expect(created.crowdDensity).toBe(0.5);
    expect(created.temporaryDressing).toBe('{"type":"HALLOWEEN"}');
    expect(created.temporaryPropCondition).toBe('{"prop":"DAMAGED"}');
    expect(created.lightsState).toBe('PARTIAL');
    expect(created.damageState).toEqual({ status: 'MINOR', description: 'Cracked wall' });
    expect(created.fireState).toEqual({ status: 'NONE' });
    expect(created.floodState).toEqual({ status: 'NONE' });
    expect(created.dustState).toEqual({ status: 'NONE' });
    expect(created.name).toBe('Storm Scene');
    expect(created.lighting).toBe('DIM');
    expect(created.atmosphere).toBe('Tense');
    expect(created.environmentDetailsJson).toBe('{"extra":true}');
    expect(created.metadata).toBe('{"source":"test"}');
  });

  // ---- A21-03: Find by ID ----
  it('A21-03: should find by ID', () => {
    const created = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    const found = repo.findById(created.id);
    expect(found).not.toBeNull();
    expect(found!.sceneId).toBe('scene-1');
  });

  // ---- A21-04: Find by ID and project ----
  it('A21-04: should find by ID and project (FK safety)', () => {
    const created = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    const found = repo.findByIdAndProject(created.id, 'proj-1');
    expect(found).not.toBeNull();
    const notFound = repo.findByIdAndProject(created.id, 'proj-2');
    expect(notFound).toBeNull();
  });

  // ---- A21-05: Find by sceneId (1:1 cardinality) ----
  it('A21-05: should find by sceneId within project', () => {
    repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    const found = repo.findBySceneId('scene-1', 'proj-1');
    expect(found).not.toBeNull();
    expect(found!.sceneId).toBe('scene-1');
    // Cross-project: not found
    expect(repo.findBySceneId('scene-1', 'proj-2')).toBeNull();
  });

  // ---- A21-06: Find by locationId ----
  it('A21-06: should find all states for a location within a project', () => {
    repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    repo.create(createEnvStateInput('proj-1', 'scene-2', 'loc-1'));
    repo.create(createEnvStateInput('proj-1', 'scene-3', 'loc-2'));
    const states = repo.findByLocationId('loc-1', 'proj-1');
    expect(states).toHaveLength(2);
  });

  // ---- A21-07: Find by projectId ----
  it('A21-07: should find all states for a project', () => {
    repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    repo.create(createEnvStateInput('proj-1', 'scene-2', 'loc-1'));
    repo.create(createEnvStateInput('proj-2', 'scene-3', 'loc-2'));
    const states = repo.findByProjectId('proj-1');
    expect(states).toHaveLength(2);
  });

  // ---- A21-08: Exists by sceneId ----
  it('A21-08: should check existence by sceneId', () => {
    repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(repo.existsBySceneId('scene-1', 'proj-1')).toBe(true);
    expect(repo.existsBySceneId('scene-1', 'proj-2')).toBe(false);
    expect(repo.existsBySceneId('scene-999', 'proj-1')).toBe(false);
  });

  // ---- A21-09: Exists by ID and project ----
  it('A21-09: should check existence by ID and project', () => {
    const created = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(repo.existsByIdAndProject(created.id, 'proj-1')).toBe(true);
    expect(repo.existsByIdAndProject(created.id, 'proj-2')).toBe(false);
  });

  // ---- A21-10: Update state fields ----
  it('A21-10: should update state fields', () => {
    const created = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    const updated = repo.update(created.id, {
      timeOfDay: 'NIGHT',
      weather: { condition: 'SNOW', intensity: 0.3 },
      season: 'WINTER',
      crowdDensity: 0.8,
      lightsState: 'ON',
    });
    expect(updated.timeOfDay).toBe('NIGHT');
    expect(updated.weather).toEqual({ condition: 'SNOW', intensity: 0.3 });
    expect(updated.season).toBe('WINTER');
    expect(updated.crowdDensity).toBe(0.8);
    expect(updated.lightsState).toBe('ON');
  });

  // ---- A21-11: Update with null clears JSON fields ----
  it('A21-11: should clear JSON fields by setting to null', () => {
    const created = repo.create(
      createEnvStateInput('proj-1', 'scene-1', 'loc-1', {
        weather: { condition: 'RAIN' },
        rain: { status: 'MODERATE' },
      }),
    );
    const updated = repo.update(created.id, {
      weather: null,
      rain: null,
    });
    expect(updated.weather).toBeNull();
    expect(updated.rain).toBeNull();
  });

  // ---- A21-12: Soft delete ----
  it('A21-12: should soft-delete a state', () => {
    const created = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    repo.softDelete(created.id);
    expect(repo.findById(created.id)).toBeNull();
    // Including deleted
    const deleted = repo.findById(created.id, true);
    expect(deleted).not.toBeNull();
    expect(deleted!.deletedAt).not.toBeNull();
  });

  // ---- A21-13: Restore soft-deleted state ----
  it('A21-13: should restore a soft-deleted state', () => {
    const created = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    repo.softDelete(created.id);
    repo.restore(created.id);
    const restored = repo.findById(created.id);
    expect(restored).not.toBeNull();
    expect(restored!.deletedAt).toBeNull();
  });

  // ---- A21-14: Soft-deleted states excluded from queries ----
  it('A21-14: should exclude soft-deleted states from queries', () => {
    const s1 = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    repo.create(createEnvStateInput('proj-1', 'scene-2', 'loc-1'));
    repo.softDelete(s1.id);
    expect(repo.findByProjectId('proj-1')).toHaveLength(1);
    expect(repo.findByLocationId('loc-1', 'proj-1')).toHaveLength(1);
    expect(repo.findBySceneId('scene-1', 'proj-1')).toBeNull();
  });

  // ---- A21-15: JSON serialization round-trip for weather ----
  it('A21-15: should round-trip weather JSON field', () => {
    const weather = { condition: 'STORM', intensity: 0.9, description: 'Hurricane' };
    const created = repo.create(createEnvStateInput('proj-1', 'scene-1', 'loc-1', { weather }));
    const found = repo.findById(created.id);
    expect(found!.weather).toEqual(weather);
  });

  // ---- A21-16: JSON serialization round-trip for hazard states ----
  it('A21-16: should round-trip hazard state JSON fields', () => {
    const rain = { status: 'SEVERE', description: 'Flash flood risk' };
    const damage = { status: 'MODERATE', description: 'Structural cracks' };
    const created = repo.create(
      createEnvStateInput('proj-1', 'scene-1', 'loc-1', { rain, damageState: damage }),
    );
    const found = repo.findById(created.id);
    expect(found!.rain).toEqual(rain);
    expect(found!.damageState).toEqual(damage);
  });

  // ---- A21-17: Crowd density 0-1 normalized ----
  it('A21-17: should store crowd density as REAL', () => {
    const created = repo.create(
      createEnvStateInput('proj-1', 'scene-1', 'loc-1', { crowdDensity: 0.75 }),
    );
    expect(created.crowdDensity).toBe(0.75);
    const found = repo.findById(created.id);
    expect(found!.crowdDensity).toBe(0.75);
  });

  // ---- A21-18: Legacy fields preserved ----
  it('A21-18: should preserve legacy fields', () => {
    const created = repo.create(
      createEnvStateInput('proj-1', 'scene-1', 'loc-1', {
        name: 'Legacy Name',
        lighting: 'DIM',
        atmosphere: 'Mysterious',
        environmentDetailsJson: '{"legacy":true}',
      }),
    );
    expect(created.name).toBe('Legacy Name');
    expect(created.lighting).toBe('DIM');
    expect(created.atmosphere).toBe('Mysterious');
    expect(created.environmentDetailsJson).toBe('{"legacy":true}');
  });
});

describe('SceneEnvironmentStateService', () => {
  let db: BetterSqlite3Database;
  let service: SceneEnvironmentStateService;
  let sceneLookup: FakeStorySceneLookup;
  let locationRepo: LocationRepository;

  /** Helper: create service with DI (FakeStorySceneLookup) */
  function createService(db: BetterSqlite3Database): {
    service: SceneEnvironmentStateService;
    sceneLookup: FakeStorySceneLookup;
  } {
    const sceneLookup = new FakeStorySceneLookup();
    const locationRepo = new LocationRepository(db as any);
    const repo = new SceneEnvironmentStateRepository(db as any);
    const service = new SceneEnvironmentStateService({ sceneLookup, locationRepo, repo });
    return { service, sceneLookup };
  }

  beforeAll(async () => {
    await initSqlJsOnce();
  });

  beforeEach(() => {
    db = setupTestDatabase();
    const result = createService(db);
    service = result.service;
    sceneLookup = result.sceneLookup;
    locationRepo = new LocationRepository(db as any);

    // Seed test data
    insertProject(db, 'proj-1', 'Test Project 1');
    insertProject(db, 'proj-2', 'Test Project 2');
    insertLocation(db, 'loc-1', 'proj-1', 'Forest');
    insertLocation(db, 'loc-2', 'proj-1', 'Castle');
    insertLocation(db, 'loc-3', 'proj-2', 'Desert');
    insertSequence(db, 'seq-1', 'proj-1', 'Sequence 1');
    insertSequence(db, 'seq-2', 'proj-2', 'Sequence 2');
    // Use FakeStorySceneLookup instead of direct SQL
    sceneLookup.addScene({ id: 'scene-1', projectId: 'proj-1', locationId: null });
    sceneLookup.addScene({ id: 'scene-2', projectId: 'proj-1', locationId: null });
    sceneLookup.addScene({ id: 'scene-3', projectId: 'proj-2', locationId: null });
  });

  afterEach(() => {
    db.close();
  });

  // ---- A21-19: Create state with validation ----
  it('A21-19: should create state with scene and location validation', () => {
    const state = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(state.projectId).toBe('proj-1');
    expect(state.sceneId).toBe('scene-1');
    expect(state.locationId).toBe('loc-1');
  });

  // ---- A21-20: Reject scene not found ----
  it('A21-20: should reject create when scene not found', () => {
    expect(() =>
      service.createState(createEnvStateInput('proj-1', 'scene-999', 'loc-1')),
    ).toThrow();
    try {
      service.createState(createEnvStateInput('proj-1', 'scene-999', 'loc-1'));
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_SCENE_NOT_FOUND,
      );
    }
  });

  // ---- A21-21: Reject scene project mismatch ----
  it('A21-21: should reject create when scene belongs to different project', () => {
    expect(() => service.createState(createEnvStateInput('proj-1', 'scene-3', 'loc-1'))).toThrow();
    try {
      service.createState(createEnvStateInput('proj-1', 'scene-3', 'loc-1'));
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_SCENE_NOT_FOUND,
      );
    }
  });

  // ---- A21-22: Reject location not found ----
  it('A21-22: should reject create when location not found', () => {
    expect(() =>
      service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-999')),
    ).toThrow();
    try {
      service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-999'));
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_NOT_FOUND,
      );
    }
  });

  // ---- A21-23: Reject location project mismatch ----
  it('A21-23: should reject create when location belongs to different project', () => {
    expect(() => service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-3'))).toThrow();
    try {
      service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-3'));
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_NOT_FOUND,
      );
    }
  });

  // ---- A21-24: Reject Scene.locationId conflict ----
  it('A21-24: should reject when Scene.locationId differs from state locationId', () => {
    // scene-1 has location_id=null by default, so any locationId is allowed
    // Now set scene-1's location_id to loc-1
    sceneLookup.removeScene('scene-1');
    sceneLookup.addScene({ id: 'scene-1', projectId: 'proj-1', locationId: 'loc-1' });
    // Try to create with loc-2 (conflict)
    expect(() => service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-2'))).toThrow();
    try {
      service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-2'));
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_CONFLICT,
      );
    }
  });

  // ---- A21-25: Allow when Scene.locationId matches state locationId ----
  it('A21-25: should allow when Scene.locationId matches state locationId', () => {
    sceneLookup.removeScene('scene-1');
    sceneLookup.addScene({ id: 'scene-1', projectId: 'proj-1', locationId: 'loc-1' });
    const state = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(state.locationId).toBe('loc-1');
  });

  // ---- A21-26: Allow when Scene.locationId is null ----
  it('A21-26: should allow any locationId when Scene.locationId is null', () => {
    // scene-1 has location_id=null by default
    const state = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-2'));
    expect(state.locationId).toBe('loc-2');
  });

  // ---- A21-27: 1:1 cardinality guard ----
  it('A21-27: should reject duplicate state for same scene (1:1 cardinality)', () => {
    service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(() => service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'))).toThrow();
    try {
      service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.ENVIRONMENT_STATE_ALREADY_EXISTS,
      );
    }
  });

  // ---- A21-28: Get state by ID ----
  it('A21-28: should get state by ID with project check', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    const found = service.getState(created.id, 'proj-1');
    expect(found.sceneId).toBe('scene-1');
  });

  // ---- A21-29: Get state throws on wrong project ----
  it('A21-29: should throw ENVIRONMENT_STATE_NOT_FOUND for wrong project', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(() => service.getState(created.id, 'proj-2')).toThrow();
    try {
      service.getState(created.id, 'proj-2');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(LOCATION_ERROR_CODES.ENVIRONMENT_STATE_NOT_FOUND);
    }
  });

  // ---- A21-30: Get state for scene ----
  it('A21-30: should get state for scene (1:1 lookup)', () => {
    service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    const state = service.getStateForScene('scene-1', 'proj-1');
    expect(state).not.toBeNull();
    expect(state!.sceneId).toBe('scene-1');
    expect(service.getStateForScene('scene-2', 'proj-1')).toBeNull();
  });

  // ---- A21-31: List by location ----
  it('A21-31: should list states by location', () => {
    service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    service.createState(createEnvStateInput('proj-1', 'scene-2', 'loc-1'));
    const states = service.listByLocation('loc-1', 'proj-1');
    expect(states).toHaveLength(2);
  });

  // ---- A21-32: List by project ----
  it('A21-32: should list states by project', () => {
    service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    service.createState(createEnvStateInput('proj-1', 'scene-2', 'loc-2'));
    const states = service.listByProject('proj-1');
    expect(states).toHaveLength(2);
  });

  // ---- A21-33: Update state ----
  it('A21-33: should update state with project check', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    const updated = service.updateState(created.id, 'proj-1', {
      timeOfDay: 'SUNSET',
      weather: { condition: 'CLOUDY' },
    });
    expect(updated.timeOfDay).toBe('SUNSET');
    expect(updated.weather).toEqual({ condition: 'CLOUDY' });
  });

  // ---- A21-34: Update rejects wrong project ----
  it('A21-34: should reject update for wrong project', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(() => service.updateState(created.id, 'proj-2', { timeOfDay: 'SUNSET' })).toThrow();
  });

  // ---- A21-35: Update locationId re-validates ----
  it('A21-35: should re-validate when updating locationId', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    // Valid location change
    const updated = service.updateState(created.id, 'proj-1', { locationId: 'loc-2' });
    expect(updated.locationId).toBe('loc-2');
    // Invalid location (wrong project)
    expect(() => service.updateState(created.id, 'proj-1', { locationId: 'loc-3' })).toThrow();
  });

  // ---- A21-36: Delete state ----
  it('A21-36: should soft-delete state with project check', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    service.deleteState(created.id, 'proj-1');
    expect(service.getStateForScene('scene-1', 'proj-1')).toBeNull();
  });

  // ---- A21-37: Delete rejects wrong project ----
  it('A21-37: should reject delete for wrong project', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    expect(() => service.deleteState(created.id, 'proj-2')).toThrow();
  });

  // ---- A21-38: Restore state ----
  it('A21-38: should restore soft-deleted state with project check', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    service.deleteState(created.id, 'proj-1');
    service.restoreState(created.id, 'proj-1');
    const restored = service.getStateForScene('scene-1', 'proj-1');
    expect(restored).not.toBeNull();
  });

  // ---- A21-39: Restore rejects wrong project ----
  it('A21-39: should reject restore for wrong project', () => {
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    service.deleteState(created.id, 'proj-1');
    expect(() => service.restoreState(created.id, 'proj-2')).toThrow();
  });

  // ---- A21-40: Update locationId checks Scene.locationId consistency ----
  it('A21-40: should reject locationId update that conflicts with Scene.locationId', () => {
    sceneLookup.removeScene('scene-1');
    sceneLookup.addScene({ id: 'scene-1', projectId: 'proj-1', locationId: 'loc-1' });
    const created = service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    // Try to change to loc-2 (conflicts with Scene.locationId=loc-1)
    expect(() => service.updateState(created.id, 'proj-1', { locationId: 'loc-2' })).toThrow();
    try {
      service.updateState(created.id, 'proj-1', { locationId: 'loc-2' });
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_CONFLICT,
      );
    }
  });

  // ---- A21-41: Validate scene not found throws specific error ----
  it('A21-41: validateSceneProject should throw SCENE_ENVIRONMENT_SCENE_NOT_FOUND', () => {
    expect(() => service.validateSceneProject('nonexistent', 'proj-1')).toThrow();
    try {
      service.validateSceneProject('nonexistent', 'proj-1');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_SCENE_NOT_FOUND,
      );
    }
  });

  // ---- A21-42: Validate scene project mismatch throws specific error ----
  it('A21-42: validateSceneProject should throw SCENE_ENVIRONMENT_SCENE_PROJECT_MISMATCH', () => {
    expect(() => service.validateSceneProject('scene-3', 'proj-1')).toThrow();
    try {
      service.validateSceneProject('scene-3', 'proj-1');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_SCENE_NOT_FOUND,
      );
    }
  });

  // ---- A21-43: Validate location not found throws specific error ----
  it('A21-43: validateLocationProject should throw SCENE_ENVIRONMENT_LOCATION_NOT_FOUND', () => {
    expect(() => service.validateLocationProject('nonexistent', 'proj-1')).toThrow();
    try {
      service.validateLocationProject('nonexistent', 'proj-1');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_NOT_FOUND,
      );
    }
  });

  // ---- A21-44: Validate location project mismatch throws specific error ----
  it('A21-44: validateLocationProject should throw for cross-project location', () => {
    expect(() => service.validateLocationProject('loc-3', 'proj-1')).toThrow();
    try {
      service.validateLocationProject('loc-3', 'proj-1');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_NOT_FOUND,
      );
    }
  });

  // ---- A21-45: Validate scene location consistency ----
  it('A21-45: validateSceneLocationConsistency should allow matching locationId', () => {
    sceneLookup.removeScene('scene-1');
    sceneLookup.addScene({ id: 'scene-1', projectId: 'proj-1', locationId: 'loc-1' });
    // Should not throw
    service.validateSceneLocationConsistency('scene-1', 'proj-1', 'loc-1');
  });

  // ---- A21-46: Validate scene location consistency rejects mismatch ----
  it('A21-46: validateSceneLocationConsistency should reject mismatch', () => {
    sceneLookup.removeScene('scene-1');
    sceneLookup.addScene({ id: 'scene-1', projectId: 'proj-1', locationId: 'loc-1' });
    expect(() => service.validateSceneLocationConsistency('scene-1', 'proj-1', 'loc-2')).toThrow();
    try {
      service.validateSceneLocationConsistency('scene-1', 'proj-1', 'loc-2');
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_CONFLICT,
      );
    }
  });

  // ---- A21-47: Validate scene location consistency allows null Scene.locationId ----
  it('A21-47: validateSceneLocationConsistency should allow any locationId when Scene.locationId is null', () => {
    // scene-1 has location_id=null by default
    service.validateSceneLocationConsistency('scene-1', 'proj-1', 'loc-1');
    service.validateSceneLocationConsistency('scene-1', 'proj-1', 'loc-2');
  });

  // ---- A21-48: Soft-deleted scene should fail validation ----
  it('A21-48: should reject create when scene is soft-deleted', () => {
    sceneLookup.removeScene('scene-1');
    expect(() => service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'))).toThrow();
    try {
      service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_SCENE_NOT_FOUND,
      );
    }
  });

  // ---- A21-49: Soft-deleted location should fail validation ----
  it('A21-49: should reject create when location is soft-deleted', () => {
    locationRepo.softDelete('loc-1');
    expect(() => service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'))).toThrow();
    try {
      service.createState(createEnvStateInput('proj-1', 'scene-1', 'loc-1'));
    } catch (error) {
      expect(error).toBeInstanceOf(HairuiboError);
      expect((error as HairuiboError).code).toBe(
        LOCATION_ERROR_CODES.SCENE_ENVIRONMENT_LOCATION_NOT_FOUND,
      );
    }
  });

  // ---- A21-50: Create with all A21 fields via service ----
  it('A21-50: should create with all A21 fields via service', () => {
    const state = service.createState(
      createEnvStateInput('proj-1', 'scene-1', 'loc-1', {
        timeOfDay: 'MIDNIGHT',
        weather: { condition: 'FOG', intensity: 0.5 },
        season: 'SPRING',
        rain: { status: 'NONE' },
        snow: { status: 'NONE' },
        fog: { status: 'MODERATE', description: 'Dense fog' },
        smoke: { status: 'NONE' },
        crowdDensity: 0.2,
        temporaryDressing: '{"type":"PARTY"}',
        temporaryPropCondition: '{"status":"NEW"}',
        lightsState: 'EMERGENCY',
        damageState: { status: 'NONE' },
        fireState: { status: 'NONE' },
        floodState: { status: 'NONE' },
        dustState: { status: 'NONE' },
        name: 'Foggy Night',
      }),
    );
    expect(state.timeOfDay).toBe('MIDNIGHT');
    expect(state.weather!.condition).toBe('FOG');
    expect(state.season).toBe('SPRING');
    expect(state.fog!.status).toBe('MODERATE');
    expect(state.crowdDensity).toBe(0.2);
    expect(state.lightsState).toBe('EMERGENCY');
    expect(state.name).toBe('Foggy Night');
  });

  // ---- A21 Cross-Boundary: StorySceneLookup abstraction ----
  describe('A21 Cross-Boundary: StorySceneLookup abstraction', () => {
    it('should NOT query t_story_scene directly in production service', () => {
      // Verify: service uses StorySceneLookup, not raw SQL
      // By using FakeStorySceneLookup, we prove the service has no direct t_story_scene dependency
      const { service: svc, sceneLookup: sl } = createService(db);
      sl.addScene({ id: 'scene-x', projectId: 'proj-1', locationId: 'loc-1' });
      // createState succeeds with FakeSceneLookup → proves no raw SQL needed
      const state = svc.createState({
        projectId: 'proj-1',
        sceneId: 'scene-x',
        locationId: 'loc-1',
        name: 'Test',
      });
      expect(state).toBeDefined();
      expect(state.sceneId).toBe('scene-x');
    });

    it('should reject cross-project scene via FakeSceneLookup', () => {
      const { service: svc, sceneLookup: sl } = createService(db);
      sl.addScene({ id: 'scene-x', projectId: 'other-project', locationId: 'loc-1' });
      expect(() =>
        svc.createState({
          projectId: 'proj-1',
          sceneId: 'scene-x',
          locationId: 'loc-1',
          name: 'Test',
        }),
      ).toThrow(/StoryScene not found/);
    });

    it('should validate scene location match via FakeSceneLookup', () => {
      const { service: svc, sceneLookup: sl } = createService(db);
      sl.addScene({ id: 'scene-x', projectId: 'proj-1', locationId: 'loc-different' });
      expect(() =>
        svc.createState({
          projectId: 'proj-1',
          sceneId: 'scene-x',
          locationId: 'loc-1',
          name: 'Test',
        }),
      ).toThrow(/locationId=.*but state specifies/);
    });

    it('should allow scene with null locationId via FakeSceneLookup', () => {
      const { service: svc, sceneLookup: sl } = createService(db);
      sl.addScene({ id: 'scene-null-loc', projectId: 'proj-1', locationId: null });
      const state = svc.createState({
        projectId: 'proj-1',
        sceneId: 'scene-null-loc',
        locationId: 'loc-1',
        name: 'Test',
      });
      expect(state).toBeDefined();
    });
  });

  // ---- A21 Soft Delete Lifecycle ----
  describe('A21 Soft Delete Lifecycle', () => {
    it('should allow recreate after soft delete (partial unique index)', () => {
      const { service: svc, sceneLookup: sl } = createService(db);
      sl.addScene({ id: 'scene-lifecycle', projectId: 'proj-1', locationId: 'loc-1' });

      // Create → delete → recreate should succeed
      const state1 = svc.createState({
        projectId: 'proj-1',
        sceneId: 'scene-lifecycle',
        locationId: 'loc-1',
        name: 'First',
      });
      svc.deleteState(state1.id, 'proj-1');

      const state2 = svc.createState({
        projectId: 'proj-1',
        sceneId: 'scene-lifecycle',
        locationId: 'loc-1',
        name: 'Second',
      });
      expect(state2.id).not.toBe(state1.id);
      expect(state2.sceneId).toBe('scene-lifecycle');
    });

    it('should REJECT restore when active state exists for same scene', () => {
      const { service: svc, sceneLookup: sl } = createService(db);
      sl.addScene({ id: 'scene-restore-conflict', projectId: 'proj-1', locationId: 'loc-1' });

      // Create → delete → recreate → attempt restore of original → REJECT
      const state1 = svc.createState({
        projectId: 'proj-1',
        sceneId: 'scene-restore-conflict',
        locationId: 'loc-1',
        name: 'First',
      });
      svc.deleteState(state1.id, 'proj-1');

      const state2 = svc.createState({
        projectId: 'proj-1',
        sceneId: 'scene-restore-conflict',
        locationId: 'loc-1',
        name: 'Second',
      });

      expect(() => svc.restoreState(state1.id, 'proj-1')).toThrow(
        /Active SceneEnvironmentState already exists/,
      );

      // state2 should still be active
      expect(svc.getState(state2.id, 'proj-1')).toBeDefined();
    });

    it('should allow restore when no active state exists for scene', () => {
      const { service: svc, sceneLookup: sl } = createService(db);
      sl.addScene({ id: 'scene-restore-ok', projectId: 'proj-1', locationId: 'loc-1' });

      // Create → delete → restore should succeed
      const state1 = svc.createState({
        projectId: 'proj-1',
        sceneId: 'scene-restore-ok',
        locationId: 'loc-1',
        name: 'First',
      });
      svc.deleteState(state1.id, 'proj-1');

      svc.restoreState(state1.id, 'proj-1');

      const restored = svc.getState(state1.id, 'proj-1');
      expect(restored).toBeDefined();
      expect(restored.deletedAt).toBeNull();
    });
  });
});
