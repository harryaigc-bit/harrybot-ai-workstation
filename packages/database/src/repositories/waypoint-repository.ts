/**
 * Waypoint Repository — M08-B11
 *
 * Project-scoped repository for t_waypoint. Waypoints have no soft delete:
 * they are owned by their route and are removed (hard) when edited out of it,
 * or cascade-deleted with the route row.
 *
 * Ordering contract: waypoints are always read `ORDER BY sequence ASC, id ASC`.
 * `sequence` is explicit and kept contiguous (0..n-1) by RouteService; the
 * `id ASC` tie-break only makes any transient duplicate deterministic.
 */

import type Database from 'better-sqlite3';
import type { SpatialPosition, Waypoint } from '@hairuibo/shared-types';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';

/** Waypoint row (identical to the Waypoint contract). */
export type WaypointRow = Waypoint;

/** Repository-level create input. `id` may be supplied (import/restore); default = new UUID. */
export interface CreateWaypointRowInput {
  readonly id?: string;
  readonly projectId: string;
  readonly routeId: string;
  readonly worldMapId: string;
  readonly sequence: number;
  readonly position: SpatialPosition;
  readonly name?: string | null;
  readonly placeId?: string | null;
  readonly metadata?: string | null;
}

/** Repository-level update input (sequence changes go through setSequence). */
export interface UpdateWaypointRowInput {
  readonly position?: SpatialPosition;
  readonly name?: string | null;
  readonly placeId?: string | null;
  readonly metadata?: string | null;
}

function parsePosition(text: unknown): SpatialPosition {
  try {
    const parsed = JSON.parse(String(text)) as SpatialPosition;
    return parsed;
  } catch {
    // A corrupt row must not crash listing; surface an origin point the validator will flag.
    return { x: Number.NaN, y: Number.NaN };
  }
}

/** Waypoint Repository — manages t_waypoint rows in the Project database. */
export class WaypointRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_waypoint';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): WaypointRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      routeId: row['route_id'] as string,
      worldMapId: row['world_map_id'] as string,
      sequence: Number(row['sequence']),
      position: parsePosition(row['position_json']),
      name: (row['name'] as string | null) ?? null,
      placeId: (row['place_id'] as string | null) ?? null,
      metadata: (row['metadata'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  /** Insert one waypoint and return the stored row. */
  create(input: CreateWaypointRowInput): WaypointRow {
    const id = input.id ?? generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName}
           (id, project_id, route_id, world_map_id, sequence, position_json, name, place_id, metadata, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.routeId,
        input.worldMapId,
        input.sequence,
        JSON.stringify(input.position),
        input.name ?? null,
        input.placeId ?? null,
        input.metadata ?? null,
        now,
        now,
      );
    const created = this.findById(id);
    if (created === null) {
      throw new Error(`Created waypoint not found: ${id}`);
    }
    return created;
  }

  findById(id: string): WaypointRow | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string): WaypointRow | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** All waypoints of a route in deterministic order (sequence ASC, id ASC). */
  findByRouteId(routeId: string, projectId: string): WaypointRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE route_id = ? AND project_id = ? ORDER BY sequence ASC, id ASC`,
      )
      .all(routeId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** All waypoints in a world map (deterministic: route, sequence, id). */
  findByWorldMapId(worldMapId: string, projectId: string): WaypointRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE world_map_id = ? AND project_id = ? ORDER BY route_id ASC, sequence ASC, id ASC`,
      )
      .all(worldMapId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Waypoints linked to a Place. */
  findByPlaceId(placeId: string, projectId: string): WaypointRow[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE place_id = ? AND project_id = ? ORDER BY route_id ASC, sequence ASC, id ASC`,
      )
      .all(placeId, projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  countByRouteId(routeId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE route_id = ?`)
      .get(routeId) as { count: number };
    return row.count;
  }

  /** Update waypoint fields; returns the stored row. */
  update(id: string, input: UpdateWaypointRowInput): WaypointRow {
    const sets: string[] = ['updated_at = ?'];
    const values: unknown[] = [nowIso()];
    if (input.position !== undefined) {
      sets.push('position_json = ?');
      values.push(JSON.stringify(input.position));
    }
    if (input.name !== undefined) {
      sets.push('name = ?');
      values.push(input.name);
    }
    if (input.placeId !== undefined) {
      sets.push('place_id = ?');
      values.push(input.placeId);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      values.push(input.metadata);
    }
    const result = this.db
      .prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`)
      .run(...values, id);
    if (result.changes === 0) {
      throw new Error(`Waypoint not found: ${id}`);
    }
    const updated = this.findById(id);
    if (updated === null) {
      throw new Error(`Updated waypoint not found: ${id}`);
    }
    return updated;
  }

  /** Set the explicit sequence of one waypoint. */
  setSequence(id: string, sequence: number): void {
    this.db
      .prepare(`UPDATE ${this.tableName} SET sequence = ?, updated_at = ? WHERE id = ?`)
      .run(sequence, nowIso(), id);
  }

  /** Hard-delete one waypoint. Returns true if a row was removed. */
  deleteById(id: string): boolean {
    return this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id).changes > 0;
  }

  /** Hard-delete every waypoint of a route. Returns the number removed. */
  deleteByRouteId(routeId: string): number {
    return this.db.prepare(`DELETE FROM ${this.tableName} WHERE route_id = ?`).run(routeId).changes;
  }
}
