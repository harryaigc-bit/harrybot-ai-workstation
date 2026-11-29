/**
 * Action Track Phase Repository (M08-A14)
 *
 * Data access layer for ActionTrackPhase entities.
 * Per-participant per-phase action data — the core structured data cell.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { ActionTrackPhase } from '@hairuibo/shared-types';
import type { CreateActionTrackPhaseInput, UpdateActionTrackPhaseInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class ActionTrackPhaseRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_action_track_phase';

  constructor(db: Database.Database) {
    this.db = db;
  }

  private mapRow(row: Record<string, unknown>): ActionTrackPhase {
    return {
      id: row['id'] as string,
      trackId: row['track_id'] as string,
      phaseId: row['phase_id'] as string,
      actionDescription: row['action_description'] as string | null,
      pose: row['pose'] as string | null,
      movement: row['movement'] as string | null,
      intensity: row['intensity'] as number | null,
      notes: row['notes'] as string | null,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  findById(id: string): ActionTrackPhase | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByTrackId(trackId: string): ActionTrackPhase[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE track_id = ?`)
      .all(trackId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByPhaseId(phaseId: string): ActionTrackPhase[] {
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE phase_id = ?`)
      .all(phaseId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByTrackIdAndPhaseId(trackId: string, phaseId: string): ActionTrackPhase | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE track_id = ? AND phase_id = ?`)
      .get(trackId, phaseId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  create(input: CreateActionTrackPhaseInput): ActionTrackPhase {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, track_id, phase_id, action_description, pose, movement, intensity, notes, metadata, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.trackId,
        input.phaseId,
        input.actionDescription ?? null,
        input.pose ?? null,
        input.movement ?? null,
        input.intensity ?? null,
        input.notes ?? null,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-track-phase-repository.ts',
    );
  }

  update(id: string, input: UpdateActionTrackPhaseInput): ActionTrackPhase {
    const existing = this.findById(id);
    if (!existing)
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.ACTION_TRACK_PHASE_NOT_FOUND,
        `ActionTrackPhase not found: ${id}`,
      );
    const now = nowIso();
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.actionDescription !== undefined) {
      sets.push('action_description = ?');
      params.push(input.actionDescription);
    }
    if (input.pose !== undefined) {
      sets.push('pose = ?');
      params.push(input.pose);
    }
    if (input.movement !== undefined) {
      sets.push('movement = ?');
      params.push(input.movement);
    }
    if (input.intensity !== undefined) {
      sets.push('intensity = ?');
      params.push(input.intensity);
    }
    if (input.notes !== undefined) {
      sets.push('notes = ?');
      params.push(input.notes);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
    }
    if (sets.length === 0) return existing;
    sets.push('updated_at = ?');
    params.push(now);
    params.push(id);
    this.db.prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in action-track-phase-repository.ts',
    );
  }

  delete(id: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
  }

  deleteByTrackId(trackId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE track_id = ?`).run(trackId);
  }

  deleteByPhaseId(phaseId: string): void {
    this.db.prepare(`DELETE FROM ${this.tableName} WHERE phase_id = ?`).run(phaseId);
  }
}
