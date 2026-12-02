/**
 * Project Repository
 *
 * Data access layer for Project entities in project.db.
 * Extends RepositoryBase with Project-specific queries.
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, nowIso } from '@hairuibo/database';
import { HairuiboError, DB_ERROR_CODES, PROJECT_ERROR_CODES } from '@hairuibo/error-codes';

// ---- Entity Types ----

export interface Project {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly description: string | null;
  readonly aspectRatio: string | null;
  readonly resolutionWidth: number | null;
  readonly resolutionHeight: number | null;
  readonly targetDurationSec: number | null;
  readonly targetEpisodeCount: number | null;
  readonly storagePath: string;
  readonly projectFormatVersion: number;
  readonly metadata: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastOpenedAt: string | null;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
}

export interface CreateProjectInput {
  readonly name: string;
  readonly type: string;
  readonly description?: string;
  readonly aspectRatio?: string;
  readonly resolutionWidth?: number;
  readonly resolutionHeight?: number;
  readonly targetDurationSec?: number;
  readonly targetEpisodeCount?: number;
  readonly storagePath: string;
  readonly projectFormatVersion?: number;
  readonly metadata?: string;
}

export interface UpdateProjectInput {
  readonly name?: string;
  readonly type?: string;
  readonly description?: string | null;
  readonly aspectRatio?: string | null;
  readonly resolutionWidth?: number | null;
  readonly resolutionHeight?: number | null;
  readonly targetDurationSec?: number | null;
  readonly targetEpisodeCount?: number | null;
  readonly storagePath?: string;
  readonly projectFormatVersion?: number;
  readonly metadata?: string | null;
  readonly lastOpenedAt?: string | null;
  readonly archivedAt?: string | null;
}

/** Valid project types for DB-level validation */
const VALID_PROJECT_TYPES: readonly string[] = [
  'MOVIE',
  'SHORT_DRAMA',
  'SERIES',
  'COMMERCIAL',
  'MV',
  'CUSTOM',
];

// ---- Repository ----

export class ProjectRepository extends RepositoryBase<
  Project,
  CreateProjectInput,
  UpdateProjectInput
> {
  protected readonly tableName = 't_project';

  constructor(db: Database.Database) {
    super(db);
  }

  protected mapRow(row: Record<string, unknown>): Project {
    return {
      id: row['id'] as string,
      name: row['name'] as string,
      type: row['type'] as string,
      description: row['description'] as string | null,
      aspectRatio: row['aspect_ratio'] as string | null,
      resolutionWidth: row['resolution_width'] as number | null,
      resolutionHeight: row['resolution_height'] as number | null,
      targetDurationSec: row['target_duration_sec'] as number | null,
      targetEpisodeCount: row['target_episode_count'] as number | null,
      storagePath: row['storage_path'] as string,
      projectFormatVersion: row['project_format_version'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      lastOpenedAt: row['last_opened_at'] as string | null,
      archivedAt: row['archived_at'] as string | null,
      deletedAt: row['deleted_at'] as string | null,
    };
  }

  protected mapCreateInput(
    input: CreateProjectInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    // Validate project type at DB layer
    if (!VALID_PROJECT_TYPES.includes(input.type)) {
      throw new HairuiboError(
        PROJECT_ERROR_CODES.PROJECT_AI_SETTINGS_INVALID,
        `Invalid project type: ${input.type}. Valid types: ${VALID_PROJECT_TYPES.join(', ')}`,
        { type: input.type },
      );
    }

    return {
      id,
      name: input.name,
      type: input.type,
      description: input.description ?? null,
      aspect_ratio: input.aspectRatio ?? null,
      resolution_width: input.resolutionWidth ?? null,
      resolution_height: input.resolutionHeight ?? null,
      target_duration_sec: input.targetDurationSec ?? null,
      target_episode_count: input.targetEpisodeCount ?? null,
      storage_path: input.storagePath,
      project_format_version: input.projectFormatVersion ?? 1,
      metadata: input.metadata ?? null,
      created_at: now,
      updated_at: now,
      last_opened_at: null,
      archived_at: null,
      deleted_at: null,
    };
  }

  protected mapUpdateInput(input: UpdateProjectInput, now: string): Record<string, unknown> {
    const values: Record<string, unknown> = { updated_at: now };

    if (input.name !== undefined) values['name'] = input.name;
    if (input.type !== undefined) {
      if (!VALID_PROJECT_TYPES.includes(input.type)) {
        throw new HairuiboError(
          PROJECT_ERROR_CODES.PROJECT_AI_SETTINGS_INVALID,
          `Invalid project type: ${input.type}`,
          { type: input.type },
        );
      }
      values['type'] = input.type;
    }
    if (input.description !== undefined) values['description'] = input.description;
    if (input.aspectRatio !== undefined) values['aspect_ratio'] = input.aspectRatio;
    if (input.resolutionWidth !== undefined) values['resolution_width'] = input.resolutionWidth;
    if (input.resolutionHeight !== undefined) values['resolution_height'] = input.resolutionHeight;
    if (input.targetDurationSec !== undefined)
      values['target_duration_sec'] = input.targetDurationSec;
    if (input.targetEpisodeCount !== undefined)
      values['target_episode_count'] = input.targetEpisodeCount;
    if (input.storagePath !== undefined) values['storage_path'] = input.storagePath;
    if (input.projectFormatVersion !== undefined)
      values['project_format_version'] = input.projectFormatVersion;
    if (input.metadata !== undefined) values['metadata'] = input.metadata;
    if (input.lastOpenedAt !== undefined) values['last_opened_at'] = input.lastOpenedAt;
    if (input.archivedAt !== undefined) values['archived_at'] = input.archivedAt;

    return values;
  }

  // ---- Project-specific queries ----

  /** Find project by storage path (non-deleted) */
  findByStoragePath(storagePath: string): Project | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE storage_path = ? AND deleted_at IS NULL`)
      .get(storagePath) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all non-archived, non-deleted projects */
  findActive(options?: { orderBy?: string; limit?: number; offset?: number }): Project[] {
    const orderBy = options?.orderBy ?? 'last_opened_at DESC NULLS LAST, created_at DESC';
    const limit = options?.limit ?? 100;
    const offset = options?.offset ?? 0;
    const sql = `SELECT * FROM ${this.tableName} WHERE archived_at IS NULL AND deleted_at IS NULL ORDER BY ${this.validateOrderBy(orderBy)} LIMIT ? OFFSET ?`;
    const rows = this.db.prepare(sql).all(limit, offset) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Find all archived (but not deleted) projects */
  findArchived(options?: { orderBy?: string; limit?: number; offset?: number }): Project[] {
    const orderBy = options?.orderBy ?? 'archived_at DESC';
    const limit = options?.limit ?? 100;
    const offset = options?.offset ?? 0;
    const sql = `SELECT * FROM ${this.tableName} WHERE archived_at IS NOT NULL AND deleted_at IS NULL ORDER BY ${this.validateOrderBy(orderBy)} LIMIT ? OFFSET ?`;
    const rows = this.db.prepare(sql).all(limit, offset) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  /** Archive a project by setting archivedAt */
  archive(id: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET archived_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    const result = this.db.prepare(sql).run(now, now, id);
    if (result.changes === 0) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Project not found or already deleted: ${id}`,
        { id },
      );
    }
  }

  /** Unarchive a project by clearing archivedAt */
  unarchive(id: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET archived_at = NULL, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    const result = this.db.prepare(sql).run(now, id);
    if (result.changes === 0) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Project not found or already deleted: ${id}`,
        { id },
      );
    }
  }

  /** Update lastOpenedAt timestamp */
  updateLastOpenedAt(id: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET last_opened_at = ?, updated_at = ? WHERE id = ? AND deleted_at IS NULL`;
    this.db.prepare(sql).run(now, now, id);
  }

  /** Hard delete a project (use with extreme caution — prefer softDelete) */
  hardDelete(id: string): void {
    const sql = `DELETE FROM ${this.tableName} WHERE id = ?`;
    this.db.prepare(sql).run(id);
  }
}
