/**
 * Transport Speed Profile Repository — M08-B12
 *
 * Project-scoped storage for t_transport_speed_profile. One row per
 * (project, transport mode). Hard-deleted on reset (no soft delete): a missing
 * row simply means "use the configurable default".
 */

import type Database from 'better-sqlite3';
import type { TransportMode, TransportSpeedProfileEntry } from '@hairuibo/shared-types';
import { generateUuid } from './uuid';
import { nowIso } from './timestamp';

/** Profile row (identical to the TransportSpeedProfileEntry contract). */
export type TransportSpeedProfileRow = TransportSpeedProfileEntry;

export interface UpsertTransportSpeedRowInput {
  readonly projectId: string;
  readonly transportMode: TransportMode;
  readonly speedMetersPerSecond: number;
  readonly label?: string | null;
}

/** Repository for t_transport_speed_profile. */
export class TransportSpeedProfileRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_transport_speed_profile';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): TransportSpeedProfileRow {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      transportMode: row['transport_mode'] as TransportMode,
      speedMetersPerSecond: Number(row['speed_meters_per_second']),
      label: (row['label'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findByProjectAndMode(projectId: string, mode: TransportMode): TransportSpeedProfileRow | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE project_id = ? AND transport_mode = ?`)
      .get(projectId, mode) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** All entries of a project in deterministic order (by mode). */
  findByProjectId(projectId: string): TransportSpeedProfileRow[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE project_id = ? ORDER BY transport_mode ASC`)
      .all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Create or replace the project's speed for a mode (id and createdAt are preserved on replace). */
  upsert(input: UpsertTransportSpeedRowInput): TransportSpeedProfileRow {
    const now = nowIso();
    const existing = this.findByProjectAndMode(input.projectId, input.transportMode);
    if (existing === null) {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName}
             (id, project_id, transport_mode, speed_meters_per_second, label, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          generateUuid(),
          input.projectId,
          input.transportMode,
          input.speedMetersPerSecond,
          input.label ?? null,
          now,
          now,
        );
    } else {
      this.db
        .prepare(
          `UPDATE ${this.tableName}
             SET speed_meters_per_second = ?, label = ?, updated_at = ?
           WHERE id = ?`,
        )
        .run(input.speedMetersPerSecond, input.label ?? null, now, existing.id);
    }
    const stored = this.findByProjectAndMode(input.projectId, input.transportMode);
    if (stored === null) {
      throw new Error('Transport speed profile row missing after upsert');
    }
    return stored;
  }

  /** Remove the project's override for a mode. Returns true if a row was removed. */
  deleteByProjectAndMode(projectId: string, mode: TransportMode): boolean {
    return (
      this.db
        .prepare(`DELETE FROM ${this.tableName} WHERE project_id = ? AND transport_mode = ?`)
        .run(projectId, mode).changes > 0
    );
  }
}
