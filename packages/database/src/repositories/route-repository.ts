/**
 * Route Repository — M08-B11
 *
 * Project-scoped repository for t_route CRUD. Extends RepositoryBase
 * (stable UUID ids, ISO timestamps, soft delete).
 *
 * Distance is derived truth maintained by RouteService; the repository only
 * persists it. ETA is never stored here (B12 derives it from distance).
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity } from './repository-base';
import type { Route, RoutePlanningRecord, RouteType, TransportMode } from '@hairuibo/shared-types';

/** Route row (BaseEntity + Route fields). Structurally identical to the Route contract. */
export type RouteRow = Route & BaseEntity;

/** Repository-level create input (service resolves defaults and derived values). */
export interface CreateRouteRowInput {
  readonly projectId: string;
  readonly worldMapId: string;
  readonly name: string;
  readonly routeType: RouteType;
  readonly transportMode: TransportMode;
  readonly distanceMeters: number;
  readonly planning: RoutePlanningRecord | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

/** Repository-level update input. */
export interface UpdateRouteRowInput {
  readonly name?: string;
  readonly routeType?: RouteType;
  readonly transportMode?: TransportMode;
  readonly distanceMeters?: number;
  readonly planning?: RoutePlanningRecord | null;
  readonly description?: string | null;
  readonly metadata?: string | null;
  readonly sortOrder?: number;
}

function safeParseJson<T>(text: string | null | undefined): T | null {
  if (text === null || text === undefined || text === '') return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

/** Route Repository — manages t_route rows in the Project database. */
export class RouteRepository extends RepositoryBase<
  RouteRow,
  CreateRouteRowInput,
  UpdateRouteRowInput
> {
  protected readonly tableName = 't_route';

  constructor(db: Database.Database) {
    super(db);
  }

  protected mapRow(row: Record<string, unknown>): RouteRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      worldMapId: row['world_map_id'] as string,
      name: row['name'] as string,
      routeType: row['route_type'] as RouteType,
      transportMode: row['transport_mode'] as TransportMode,
      distanceMeters: Number(row['distance_meters'] ?? 0),
      planning: safeParseJson<RoutePlanningRecord>(row['planning_json'] as string | null),
      description: (row['description'] as string | null) ?? null,
      metadata: (row['metadata'] as string | null) ?? null,
      sortOrder: (row['sort_order'] ?? 0) as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateRouteRowInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      world_map_id: input.worldMapId,
      name: input.name,
      route_type: input.routeType,
      transport_mode: input.transportMode,
      distance_meters: input.distanceMeters,
      planning_json: input.planning ? JSON.stringify(input.planning) : null,
      description: input.description ?? null,
      metadata: input.metadata ?? null,
      sort_order: input.sortOrder ?? 0,
      created_at: now,
      updated_at: now,
    };
  }

  protected mapUpdateInput(input: UpdateRouteRowInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.name !== undefined) values['name'] = input.name;
    if (input.routeType !== undefined) values['route_type'] = input.routeType;
    if (input.transportMode !== undefined) values['transport_mode'] = input.transportMode;
    if (input.distanceMeters !== undefined) values['distance_meters'] = input.distanceMeters;
    if (input.planning !== undefined) {
      values['planning_json'] = input.planning ? JSON.stringify(input.planning) : null;
    }
    if (input.description !== undefined) values['description'] = input.description;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    if (input.sortOrder !== undefined) values['sort_order'] = input.sortOrder;
    return values;
  }

  // ---- Route-specific queries ----

  /** Find an active route by id within a project (scope safety check). */
  findByIdAndProject(id: string, projectId: string, includeDeleted = false): RouteRow | null {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`
      : `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all active routes for a world map within a project (deterministic order). */
  findByWorldMapId(worldMapId: string, projectId: string): RouteRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC, id ASC`;
    const rows = this.db.prepare(sql).all(worldMapId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all active routes in a project. */
  findByProjectId(projectId: string): RouteRow[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC, id ASC`;
    const rows = this.db.prepare(sql).all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Count active routes for a world map. */
  countByWorldMapId(worldMapId: string, projectId: string): number {
    const sql = `SELECT COUNT(*) as count FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(worldMapId, projectId) as { count: number };
    return row.count;
  }

  /** Check that an active route exists within a project. */
  existsByIdAndProject(id: string, projectId: string): boolean {
    const sql = `SELECT 1 FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL LIMIT 1`;
    return this.db.prepare(sql).get(id, projectId) !== undefined;
  }
}
