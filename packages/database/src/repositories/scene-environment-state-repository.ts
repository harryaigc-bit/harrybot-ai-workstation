/**
 * SceneEnvironmentState Repository — M08-A21
 *
 * Project-scoped repository for t_scene_environment_state CRUD operations.
 * Extends RepositoryBase with SceneEnvironmentState-specific queries:
 * - findBySceneId: find state by scene (1:1 cardinality)
 * - findByLocationId: find states for a location
 * - findByIdAndProject: FK safety check
 * - JSON column serialization/deserialization for structured fields
 *
 * A21 Key Design:
 * - Scene-centric: one state per (projectId, sceneId) — 1:1 cardinality
 * - All queries project-safe (WHERE project_id = ? AND deleted_at IS NULL)
 * - JSON columns: weather, rain, snow, fog, smoke, damageState, fireState,
 *   floodState, dustState, temporaryDressing, temporaryPropCondition
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import {
  type CreateSceneEnvironmentStateInput,
  type UpdateSceneEnvironmentStateInput,
  type SceneWeatherState,
  type SceneHazardState,
  type SceneLightsState,
} from '@hairuibo/shared-types';

/** SceneEnvironmentState entity (extends BaseEntity with A21 fields) */
export interface SceneEnvironmentStateRow extends BaseEntity {
  readonly projectId: string;
  readonly sceneId: string;
  readonly locationId: string;
  // ---- A21 Dynamic State Fields ----
  readonly timeOfDay: string | null;
  readonly weather: SceneWeatherState | null;
  readonly season: string | null;
  readonly rain: SceneHazardState | null;
  readonly snow: SceneHazardState | null;
  readonly fog: SceneHazardState | null;
  readonly smoke: SceneHazardState | null;
  readonly crowdDensity: number | null;
  readonly temporaryDressing: string | null;
  readonly temporaryPropCondition: string | null;
  readonly lightsState: SceneLightsState | null;
  readonly damageState: SceneHazardState | null;
  readonly fireState: SceneHazardState | null;
  readonly floodState: SceneHazardState | null;
  readonly dustState: SceneHazardState | null;
  // ---- Legacy fields (backward compat, deprecated) ----
  readonly name: string;
  readonly lighting: string | null;
  readonly atmosphere: string | null;
  readonly environmentDetailsJson: string | null;
  readonly isDefault: number;
  readonly sortOrder: number;
  // ---- Standard ----
  readonly metadata: string | null;
}

/** Safely parse JSON, return null on failure */
function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/**
 * SceneEnvironmentState Repository
 *
 * Manages t_scene_environment_state rows in the Project database.
 * JSON columns are serialized/deserialized transparently.
 */
export class SceneEnvironmentStateRepository extends RepositoryBase<
  SceneEnvironmentStateRow,
  CreateSceneEnvironmentStateInput,
  UpdateSceneEnvironmentStateInput
> {
  protected readonly tableName = 't_scene_environment_state';

  constructor(db: Database.Database) {
    super(db);
  }

  // ---- Row mapping ----

  protected mapRow(row: Record<string, unknown>): SceneEnvironmentStateRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      sceneId: row['scene_id'] as string,
      locationId: row['location_id'] as string,
      // A21 dynamic state fields
      timeOfDay: (row['time_of_day'] as string | null) ?? null,
      weather: safeParseJson<SceneWeatherState>(row['weather'] as string | null),
      season: (row['season'] as string | null) ?? null,
      rain: safeParseJson<SceneHazardState>(row['rain'] as string | null),
      snow: safeParseJson<SceneHazardState>(row['snow'] as string | null),
      fog: safeParseJson<SceneHazardState>(row['fog'] as string | null),
      smoke: safeParseJson<SceneHazardState>(row['smoke'] as string | null),
      crowdDensity: (row['crowd_density'] as number | null) ?? null,
      temporaryDressing: (row['temporary_dressing_json'] as string | null) ?? null,
      temporaryPropCondition: (row['temporary_prop_condition_json'] as string | null) ?? null,
      lightsState: (row['lights_state'] as SceneLightsState | null) ?? null,
      damageState: safeParseJson<SceneHazardState>(row['damage_state'] as string | null),
      fireState: safeParseJson<SceneHazardState>(row['fire_state'] as string | null),
      floodState: safeParseJson<SceneHazardState>(row['flood_state'] as string | null),
      dustState: safeParseJson<SceneHazardState>(row['dust_state'] as string | null),
      // Legacy fields
      name: row['name'] as string,
      lighting: (row['lighting'] as string | null) ?? null,
      atmosphere: (row['atmosphere'] as string | null) ?? null,
      environmentDetailsJson: (row['environment_details_json'] as string | null) ?? null,
      isDefault: row['is_default'] as number,
      sortOrder: row['sort_order'] as number,
      // Standard
      metadata: (row['metadata'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateSceneEnvironmentStateInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      scene_id: input.sceneId,
      location_id: input.locationId,
      time_of_day: input.timeOfDay ?? null,
      weather: input.weather ? JSON.stringify(input.weather) : null,
      season: input.season ?? null,
      rain: input.rain ? JSON.stringify(input.rain) : null,
      snow: input.snow ? JSON.stringify(input.snow) : null,
      fog: input.fog ? JSON.stringify(input.fog) : null,
      smoke: input.smoke ? JSON.stringify(input.smoke) : null,
      crowd_density: input.crowdDensity ?? null,
      temporary_dressing_json: input.temporaryDressing ?? null,
      temporary_prop_condition_json: input.temporaryPropCondition ?? null,
      lights_state: input.lightsState ?? null,
      damage_state: input.damageState ? JSON.stringify(input.damageState) : null,
      fire_state: input.fireState ? JSON.stringify(input.fireState) : null,
      flood_state: input.floodState ? JSON.stringify(input.floodState) : null,
      dust_state: input.dustState ? JSON.stringify(input.dustState) : null,
      // Legacy fields
      name: input.name ?? `Env-${input.sceneId}`,
      lighting: input.lighting ?? null,
      atmosphere: input.atmosphere ?? null,
      environment_details_json: input.environmentDetailsJson ?? null,
      is_default: 0,
      sort_order: 0,
      metadata: input.metadata ?? null,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(
    input: UpdateSceneEnvironmentStateInput,
    now: string,
  ): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };

    if (input.locationId !== undefined) values['location_id'] = input.locationId;
    if (input.timeOfDay !== undefined) values['time_of_day'] = input.timeOfDay;
    if (input.weather !== undefined) {
      values['weather'] = input.weather ? JSON.stringify(input.weather) : null;
    }
    if (input.season !== undefined) values['season'] = input.season;
    if (input.rain !== undefined) {
      values['rain'] = input.rain ? JSON.stringify(input.rain) : null;
    }
    if (input.snow !== undefined) {
      values['snow'] = input.snow ? JSON.stringify(input.snow) : null;
    }
    if (input.fog !== undefined) {
      values['fog'] = input.fog ? JSON.stringify(input.fog) : null;
    }
    if (input.smoke !== undefined) {
      values['smoke'] = input.smoke ? JSON.stringify(input.smoke) : null;
    }
    if (input.crowdDensity !== undefined) values['crowd_density'] = input.crowdDensity;
    if (input.temporaryDressing !== undefined) {
      values['temporary_dressing_json'] = input.temporaryDressing;
    }
    if (input.temporaryPropCondition !== undefined) {
      values['temporary_prop_condition_json'] = input.temporaryPropCondition;
    }
    if (input.lightsState !== undefined) values['lights_state'] = input.lightsState;
    if (input.damageState !== undefined) {
      values['damage_state'] = input.damageState ? JSON.stringify(input.damageState) : null;
    }
    if (input.fireState !== undefined) {
      values['fire_state'] = input.fireState ? JSON.stringify(input.fireState) : null;
    }
    if (input.floodState !== undefined) {
      values['flood_state'] = input.floodState ? JSON.stringify(input.floodState) : null;
    }
    if (input.dustState !== undefined) {
      values['dust_state'] = input.dustState ? JSON.stringify(input.dustState) : null;
    }
    // Legacy fields
    if (input.name !== undefined) values['name'] = input.name;
    if (input.lighting !== undefined) values['lighting'] = input.lighting;
    if (input.atmosphere !== undefined) values['atmosphere'] = input.atmosphere;
    if (input.environmentDetailsJson !== undefined) {
      values['environment_details_json'] = input.environmentDetailsJson;
    }
    if (input.metadata !== undefined) values['metadata'] = input.metadata;

    return values;
  }

  // ---- SceneEnvironmentState-specific queries ----

  /** Find state by ID within a specific project (FK safety check) */
  findByIdAndProject(id: string, projectId: string): SceneEnvironmentStateRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find state by sceneId within a specific project (1:1 cardinality) */
  findBySceneId(sceneId: string, projectId: string): SceneEnvironmentStateRow | null {
    const sql = `SELECT * FROM ${this.tableName} WHERE scene_id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(sceneId, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all states for a location within a project */
  findByLocationId(locationId: string, projectId: string): SceneEnvironmentStateRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE location_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`;
    const rows = this.db.prepare(sql).all(locationId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all states for a project */
  findByProjectId(projectId: string): SceneEnvironmentStateRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY created_at ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Check if a state exists for a given sceneId within a project (1:1 cardinality guard) */
  existsBySceneId(sceneId: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE scene_id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(sceneId, projectId);
    return row !== undefined;
  }

  /** Check if a state exists by ID within a project */
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    const row = this.db.prepare(sql).get(id, projectId);
    return row !== undefined;
  }
}
