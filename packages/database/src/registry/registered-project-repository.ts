/**
 * Registered Project Repository
 *
 * Manages registered projects in the AppRegistry database.
 * Projects are registered when opened, and tracked for accessibility.
 */

import type Database from 'better-sqlite3';
import { RepositoryBase, type BaseEntity, nowIso } from '../repositories';

/** Registered project entity */
export interface RegisteredProject extends BaseEntity {
  readonly projectId: string;
  readonly projectPath: string;
  readonly lastSeenAt: string;
  readonly lastKnownStatus: string;
}

/** Input for creating a registered project */
export interface CreateRegisteredProjectInput {
  readonly projectId: string;
  readonly projectPath: string;
  readonly lastKnownStatus?: string;
}

/** Input for updating a registered project */
export interface UpdateRegisteredProjectInput {
  readonly projectPath?: string;
  readonly lastSeenAt?: string;
  readonly lastKnownStatus?: string;
}

/** Registered project repository */
export class RegisteredProjectRepository extends RepositoryBase<
  RegisteredProject,
  CreateRegisteredProjectInput,
  UpdateRegisteredProjectInput
> {
  protected readonly tableName = 't_registered_project';

  constructor(db: Database.Database) {
    super(db);
  }

  protected mapRow(row: Record<string, unknown>): RegisteredProject {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      projectPath: row['project_path'] as string,
      lastSeenAt: row['last_seen_at'] as string,
      lastKnownStatus: row['last_known_status'] as string,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
      deletedAt: (row['deleted_at'] as string | null) ?? null,
    };
  }

  protected mapCreateInput(
    input: CreateRegisteredProjectInput,
    id: string,
    now: string,
  ): Record<string, unknown> {
    return {
      id,
      project_id: input.projectId,
      project_path: input.projectPath,
      last_seen_at: now,
      last_known_status: input.lastKnownStatus ?? 'active',
      created_at: now,
      updated_at: now,
      deleted_at: null,
    };
  }

  protected mapUpdateInput(
    input: UpdateRegisteredProjectInput,
    now: string,
  ): Record<string, unknown> {
    const values: Record<string, unknown> = { ['updated_at']: now };
    if (input.projectPath !== undefined) {
      values['project_path'] = input.projectPath;
    }
    if (input.lastSeenAt !== undefined) {
      values['last_seen_at'] = input.lastSeenAt;
    }
    if (input.lastKnownStatus !== undefined) {
      values['last_known_status'] = input.lastKnownStatus;
    }
    return values;
  }

  /** Find a project by its project ID */
  findByProjectId(projectId: string, includeDeleted = false): RegisteredProject | null {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE project_id = ?`
      : `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(projectId) as Record<string, unknown> | undefined;
    if (row === undefined) {
      return null;
    }
    return this.mapRow(row);
  }

  /** Find a project by its file system path */
  findByProjectPath(projectPath: string, includeDeleted = false): RegisteredProject | null {
    const sql = includeDeleted
      ? `SELECT * FROM ${this.tableName} WHERE project_path = ?`
      : `SELECT * FROM ${this.tableName} WHERE project_path = ? AND deleted_at IS NULL`;
    const row = this.db.prepare(sql).get(projectPath) as Record<string, unknown> | undefined;
    if (row === undefined) {
      return null;
    }
    return this.mapRow(row);
  }

  restoreRegistration(projectId: string, projectPath: string): RegisteredProject {
    const timestamp = nowIso();
    const row = this.db.prepare(
      "UPDATE t_registered_project SET deleted_at = NULL, project_path = ?, last_known_status = 'active', last_seen_at = ?, updated_at = ? WHERE project_id = ? RETURNING *",
    ).get(projectPath, timestamp, timestamp, projectId) as Record<string, unknown>;
    return this.mapRow(row);
  }

  /** Touch a project's lastSeenAt timestamp */
  touchLastSeen(projectId: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET last_seen_at = ?, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL`;
    this.db.prepare(sql).run(now, now, projectId);
  }

  /** Update project status */
  updateStatus(projectId: string, status: string): void {
    const now = nowIso();
    const sql = `UPDATE ${this.tableName} SET last_known_status = ?, updated_at = ? WHERE project_id = ? AND deleted_at IS NULL`;
    this.db.prepare(sql).run(status, now, projectId);
  }

  /** Get all active (non-deleted) projects */
  findAllActive(): RegisteredProject[] {
    const sql = `SELECT * FROM ${this.tableName} WHERE deleted_at IS NULL ORDER BY last_seen_at DESC`;
    const rows = this.db.prepare(sql).all() as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }
}
