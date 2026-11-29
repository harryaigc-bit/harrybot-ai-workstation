/**
 * Database Entry Binding Snapshot Repository (M08-A08 P0)
 *
 * Data access layer for project-local snapshots of Global DatabaseEntry data.
 * Stored in project.db t_database_entry_binding_snapshot table.
 *
 * Per P0 Architecture Fix:
 * - Project must have its own production truth (no Global DB copies)
 * - SOURCE_MISSING: Project reads snapshot_payload to reconstruct context
 * - Export/Import: snapshots travel with the Project (self-contained)
 * - Global Restore: must NOT modify Project snapshot
 * - source_entry_id is provenance only (not a relational key)
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { DatabaseEntryBindingSnapshot } from '@hairuibo/shared-types';
import {
  BINDING_EXTERNAL_SCOPE,
  BINDING_EXTERNAL_ENTITY_TYPE,
} from './database-entry-binding-repository';

// ---- Input Types ----

export interface CreateSnapshotInput {
  readonly linkId: string;
  readonly sourceEntryId: string;
  readonly sourceVersionId?: string;
  readonly sourceChecksum?: string;
  readonly snapshotChecksum?: string;
  readonly snapshotPayload?: string;
}

export interface UpdateSnapshotInput {
  readonly sourceVersionId?: string | null;
  readonly sourceChecksum?: string | null;
  readonly snapshotChecksum?: string | null;
  readonly snapshotPayload?: string | null;
}

// ---- Repository ----

/**
 * Repository for DatabaseEntry binding snapshots in Project DB.
 *
 * Each binding (t_asset_link row) has at most one snapshot row.
 * The snapshot stores a portable copy of the source entry's business data
 * at bind/copy/update time, enabling SOURCE_MISSING fallback and
 * self-contained project export/import.
 */
export class DatabaseEntryBindingSnapshotRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_database_entry_binding_snapshot';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): DatabaseEntryBindingSnapshot {
    return {
      id: row['id'] as string,
      linkId: row['link_id'] as string,
      sourceEntryId: row['source_entry_id'] as string,
      sourceVersionId: row['source_version_id'] as string | null,
      sourceChecksum: row['source_checksum'] as string | null,
      snapshotChecksum: row['snapshot_checksum'] as string | null,
      snapshotPayload: row['snapshot_payload'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  /**
   * Find a snapshot by its ID.
   */
  findById(id: string): DatabaseEntryBindingSnapshot | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Selected portable domain fact, scoped through its existing binding owner. */
  findForProjectByPayloadId(
    projectId: string,
    family: 'sequence' | 'dialogue' | 'entry' | 'expression',
    sourceId: string,
  ): DatabaseEntryBindingSnapshot[] {
    const paths = {
      sequence: '$.sequencePayload.sequence.id',
      dialogue: '$.dialoguePayload.dialogueCase.id',
      entry: '$.id',
      expression: '$.expressionPayload.expressions',
    };
    const rows = this.db
      .prepare(
        `
      SELECT s.* FROM t_database_entry_binding_snapshot s
      JOIN t_asset_link binding ON binding.id = s.link_id
      WHERE binding.project_id = ? AND binding.external_scope = ?
        AND binding.external_entity_type = ? AND binding.link_state <> 'DISCONNECTED'
        AND ${
          family === 'expression'
            ? `EXISTS (
          SELECT 1 FROM json_each(CASE WHEN json_valid(s.snapshot_payload) THEN s.snapshot_payload ELSE '{}' END, ?) item
          WHERE json_extract(CASE WHEN json_valid(item.value) THEN item.value ELSE '{}' END, '$.expression.id') = ?
        )`
            : `json_extract(CASE WHEN json_valid(s.snapshot_payload) THEN s.snapshot_payload ELSE '{}' END, ?) = ?`
        }
      LIMIT 2
    `,
      )
      .all(
        projectId,
        BINDING_EXTERNAL_SCOPE,
        BINDING_EXTERNAL_ENTITY_TYPE,
        paths[family],
        sourceId,
      ) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /**
   * Find a snapshot by the binding link ID.
   * Each binding has at most one snapshot.
   */
  findByLinkId(linkId: string): DatabaseEntryBindingSnapshot | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE link_id = ?`).get(linkId) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /**
   * Find a snapshot by the source entry ID (provenance lookup).
   * Note: source_entry_id is provenance only, not a relational key.
   */
  findBySourceEntryId(sourceEntryId: string): DatabaseEntryBindingSnapshot | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE source_entry_id = ?`)
      .get(sourceEntryId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  // ---- Create ----

  /**
   * Create a new snapshot for a binding.
   */
  create(input: CreateSnapshotInput): DatabaseEntryBindingSnapshot {
    const id = generateUuid();
    const now = nowIso();

    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (
            id, link_id, source_entry_id, source_version_id, source_checksum,
            snapshot_checksum, snapshot_payload, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.linkId,
          input.sourceEntryId,
          input.sourceVersionId ?? null,
          input.sourceChecksum ?? null,
          input.snapshotChecksum ?? null,
          input.snapshotPayload ?? null,
          now,
          now,
        );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_ALREADY_EXISTS,
          `Snapshot already exists for link: ${input.linkId}`,
          { linkId: input.linkId },
        );
      }
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BIND_FAILED,
        `Failed to create snapshot: ${message}`,
        { linkId: input.linkId },
      );
    }

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BIND_FAILED,
        `Created snapshot not found: ${id}`,
        { id },
      );
    }
    return created;
  }

  // ---- Update ----

  /**
   * Update a snapshot's data (e.g., when user confirms update from source).
   */
  update(id: string, input: UpdateSnapshotInput): DatabaseEntryBindingSnapshot | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = nowIso();
    const sets: string[] = ['updated_at = ?'];
    const params: unknown[] = [now];

    if (input.sourceVersionId !== undefined) {
      sets.push('source_version_id = ?');
      params.push(input.sourceVersionId);
    }
    if (input.sourceChecksum !== undefined) {
      sets.push('source_checksum = ?');
      params.push(input.sourceChecksum);
    }
    if (input.snapshotChecksum !== undefined) {
      sets.push('snapshot_checksum = ?');
      params.push(input.snapshotChecksum);
    }
    if (input.snapshotPayload !== undefined) {
      sets.push('snapshot_payload = ?');
      params.push(input.snapshotPayload);
    }

    const sql = `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`;
    params.push(id);

    this.db.prepare(sql).run(...params);
    return this.findById(id);
  }

  // ---- Delete ----

  /**
   * Delete a snapshot by ID.
   */
  deleteById(id: string): boolean {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE id = ?`).run(id);
    return result.changes > 0;
  }

  /**
   * Delete a snapshot by link ID (cascaded from binding deletion).
   */
  deleteByLinkId(linkId: string): boolean {
    const result = this.db.prepare(`DELETE FROM ${this.tableName} WHERE link_id = ?`).run(linkId);
    return result.changes > 0;
  }
}
