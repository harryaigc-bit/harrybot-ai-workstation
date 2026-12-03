/**
 * Database Entry Binding Repository (M08-A08)
 *
 * Data access layer for DatabaseEntry Global↔Project bindings.
 * Reuses the t_asset_link table in project.db with:
 *   external_scope = 'GLOBAL_DATABASE'
 *   external_entity_type = 'DATABASE_ENTRY'
 *   external_entity_id = source_entry_id (Global DatabaseEntry ID)
 *   local_asset_id = NULL (no local project asset for DB entry bindings)
 *
 * Per M08 directive section 7: ExternalAssetLink reuse mandatory.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DATABASE_ENTRY_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  DatabaseEntryBinding,
  DatabaseEntryBindingState,
  DatabaseEntryBindingRelationship,
} from '@hairuibo/shared-types';

// ---- Constants ----

/** External scope for Global Database bindings */
export const BINDING_EXTERNAL_SCOPE = 'GLOBAL_DATABASE' as const;

/** External entity type for DatabaseEntry bindings */
export const BINDING_EXTERNAL_ENTITY_TYPE = 'DATABASE_ENTRY' as const;

// ---- Input Types ----

export interface CreateBindingInput {
  readonly projectId: string;
  readonly sourceEntryId: string;
  readonly sourceVersionId?: string;
  readonly sourceChecksum?: string;
  readonly relationshipType: DatabaseEntryBindingRelationship;
}

export interface UpdateBindingInput {
  readonly bindingState?: DatabaseEntryBindingState;
  readonly sourceVersionId?: string | null;
  readonly sourceChecksum?: string | null;
  readonly relationshipType?: DatabaseEntryBindingRelationship;
}

// ---- Query Result ----

export interface BindingQueryResult {
  readonly records: readonly DatabaseEntryBinding[];
  readonly total: number;
}

// ---- Repository ----

/**
 * Repository for DatabaseEntry Global↔Project bindings.
 *
 * Accesses the t_asset_link table in project.db with DatabaseEntry-specific
 * queries. This reuses the ExternalAssetLink infrastructure per M08 directive.
 */
export class DatabaseEntryBindingRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_asset_link';

  constructor(db: Database.Database) {
    this.db = db;
  }

  /**
   * Map a database row to a DatabaseEntryBinding.
   * Translates the t_asset_link columns to binding-specific fields.
   */
  private mapRow(row: Record<string, unknown>): DatabaseEntryBinding {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      sourceEntryId: row['external_entity_id'] as string,
      sourceVersionId: row['external_version_id'] as string | null,
      sourceChecksum: row['source_checksum'] as string | null,
      localEntryId: row['local_asset_id'] as string | null,
      localVersionId: null, // Not stored in t_asset_link; tracked via version system
      bindingState: row['link_state'] as DatabaseEntryBindingState,
      relationshipType: row['relationship_type'] as DatabaseEntryBindingRelationship,
      lastSyncedAt: row['last_synced_at'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  /**
   * Find a binding by its ID.
   */
  findById(id: string): DatabaseEntryBinding | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE id = ? AND external_scope = ? AND external_entity_type = ?`,
      )
      .get(id, BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /**
   * Find a binding by project ID and source entry ID.
   */
  findByProjectAndSource(projectId: string, sourceEntryId: string, activeOnly = false): DatabaseEntryBinding | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE project_id = ? AND external_scope = ? AND external_entity_type = ? AND external_entity_id = ? AND (? = 0 OR link_state NOT IN ('DISCONNECTED', 'FORKED')) ORDER BY CASE WHEN link_state IN ('DISCONNECTED', 'FORKED') THEN 1 ELSE 0 END, created_at DESC, rowid DESC LIMIT 1`,
      )
      .get(projectId, BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE, sourceEntryId, activeOnly ? 1 : 0) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /**
   * List all bindings for a project.
   */
  findByProject(projectId: string): BindingQueryResult {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE project_id = ? AND external_scope = ? AND external_entity_type = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND external_scope = ? AND external_entity_type = ? ORDER BY created_at DESC`;

    const countRow = this.db
      .prepare(countSql)
      .get(projectId, BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE) as { total: number };
    const rows = this.db
      .prepare(dataSql)
      .all(projectId, BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE) as Record<
      string,
      unknown
    >[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  /**
   * List all bindings for a specific source entry across all projects.
   */
  findBySourceEntry(sourceEntryId: string): BindingQueryResult {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE external_scope = ? AND external_entity_type = ? AND external_entity_id = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE external_scope = ? AND external_entity_type = ? AND external_entity_id = ? ORDER BY created_at DESC`;

    const countRow = this.db
      .prepare(countSql)
      .get(BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE, sourceEntryId) as {
      total: number;
    };
    const rows = this.db
      .prepare(dataSql)
      .all(BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE, sourceEntryId) as Record<
      string,
      unknown
    >[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  /**
   * List bindings by binding state for a project.
   */
  findByBindingState(
    projectId: string,
    bindingState: DatabaseEntryBindingState,
  ): BindingQueryResult {
    const countSql = `SELECT COUNT(*) as total FROM ${this.tableName} WHERE project_id = ? AND external_scope = ? AND external_entity_type = ? AND link_state = ?`;
    const dataSql = `SELECT * FROM ${this.tableName} WHERE project_id = ? AND external_scope = ? AND external_entity_type = ? AND link_state = ? ORDER BY created_at DESC`;

    const countRow = this.db
      .prepare(countSql)
      .get(projectId, BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE, bindingState) as {
      total: number;
    };
    const rows = this.db
      .prepare(dataSql)
      .all(projectId, BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE, bindingState) as Record<
      string,
      unknown
    >[];

    return { records: rows.map((r) => this.mapRow(r)), total: countRow.total };
  }

  /**
   * Count bindings for a specific source entry across all projects.
   */
  countBySourceEntry(sourceEntryId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) as total FROM ${this.tableName} WHERE external_scope = ? AND external_entity_type = ? AND external_entity_id = ?`,
      )
      .get(BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE, sourceEntryId) as {
      total: number;
    };
    return row.total;
  }

  /**
   * Create a new DatabaseEntry binding.
   */
  create(input: CreateBindingInput): DatabaseEntryBinding {
    const id = generateUuid();
    const now = nowIso();

    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (
            id, project_id, local_asset_id, external_scope, external_entity_type,
            external_entity_id, external_version_id, relationship_type, link_state,
            source_checksum, last_synced_local_hash, last_synced_external_hash,
            last_synced_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id,
          input.projectId,
          null, // local_asset_id is NULL for DatabaseEntry bindings (no project-local asset)
          BINDING_EXTERNAL_SCOPE,
          BINDING_EXTERNAL_ENTITY_TYPE,
          input.sourceEntryId,
          input.sourceVersionId ?? null,
          input.relationshipType,
          'CURRENT', // Initial binding state
          input.sourceChecksum ?? null,
          null, // last_synced_local_hash
          null, // last_synced_external_hash
          now, // last_synced_at
          now,
          now,
        );
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BINDING_ALREADY_EXISTS,
          `Binding already exists for project ${input.projectId} and entry ${input.sourceEntryId}`,
          {
            projectId: input.projectId,
            sourceEntryId: input.sourceEntryId,
          },
        );
      }
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BIND_FAILED,
        `Failed to create binding: ${message}`,
        {
          projectId: input.projectId,
          sourceEntryId: input.sourceEntryId,
        },
      );
    }

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(
        DATABASE_ENTRY_ERROR_CODES.DB_ENTRY_BIND_FAILED,
        `Created binding not found: ${id}`,
        { id },
      );
    }
    return created;
  }

  /**
   * Update a binding's state and metadata.
   */
  update(id: string, input: UpdateBindingInput): DatabaseEntryBinding | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = nowIso();
    const sets: string[] = ['updated_at = ?'];
    const params: unknown[] = [now];

    if (input.bindingState !== undefined) {
      sets.push('link_state = ?');
      params.push(input.bindingState);
    }
    if (input.sourceVersionId !== undefined) {
      sets.push('external_version_id = ?');
      params.push(input.sourceVersionId);
    }
    if (input.sourceChecksum !== undefined) {
      sets.push('source_checksum = ?');
      params.push(input.sourceChecksum);
    }
    if (input.relationshipType !== undefined) {
      sets.push('relationship_type = ?');
      params.push(input.relationshipType);
    }

    // Update last_synced_at if any binding-relevant field changed
    if (input.bindingState || input.sourceVersionId || input.sourceChecksum) {
      sets.push('last_synced_at = ?');
      params.push(now);
    }

    const sql = `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ?`;
    params.push(id);

    this.db.prepare(sql).run(...params);
    return this.findById(id);
  }

  /**
   * Delete a binding by ID.
   */
  deleteById(id: string): boolean {
    const result = this.db
      .prepare(
        `DELETE FROM ${this.tableName} WHERE id = ? AND external_scope = ? AND external_entity_type = ?`,
      )
      .run(id, BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE);
    return result.changes > 0;
  }

  /**
   * Delete all bindings for a project.
   */
  deleteByProject(projectId: string): number {
    const result = this.db
      .prepare(
        `DELETE FROM ${this.tableName} WHERE project_id = ? AND external_scope = ? AND external_entity_type = ?`,
      )
      .run(projectId, BINDING_EXTERNAL_SCOPE, BINDING_EXTERNAL_ENTITY_TYPE);
    return result.changes;
  }
}
