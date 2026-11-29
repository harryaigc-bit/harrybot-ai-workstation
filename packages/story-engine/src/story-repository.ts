/**
 * Story Repository (M06)
 *
 * CRUD operations for the t_story table.
 * Independent implementation (no RepositoryBase inheritance).
 *
 * Deviation rationale: RepositoryBase (M02) uses BaseEntity with id/createdAt/updatedAt/deletedAt
 * and soft-delete via deletedAt column. Story tables use hard delete (DELETE FROM) instead of
 * soft delete, and have project-scoped findByIdAndProject() queries that RepositoryBase doesn't
 * support. The findByProject() pattern with genre/tone filtering is specific to Story.
 * Additionally, RepositoryBase's mapCreateInput/mapUpdateInput abstraction adds complexity
 * without benefit for the simple column-to-field mapping used here.
 *
 * Uses row['column'] bracket notation for TS4111 compatibility.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso, type FindManyResult } from '@hairuibo/database';
import type { Story } from '@hairuibo/shared-types';
import type { CreateStoryInput, UpdateStoryInput, StoryListFilter } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class StoryRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_story';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): Story {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      title: row['title'] as string,
      logline: row['logline'] as string | null,
      synopsis: row['synopsis'] as string | null,
      genre: row['genre'] as string | null,
      tone: row['tone'] as string | null,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): Story | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string): Story | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all stories for a project */
  findByProject(
    projectId: string,
    filter?: Omit<StoryListFilter, 'projectId'>,
  ): FindManyResult<Story> {
    const conditions: string[] = ['project_id = ?', 'deleted_at IS NULL'];
    const params: unknown[] = [projectId];

    if (filter?.genre) {
      conditions.push('genre = ?');
      params.push(filter.genre);
    }
    if (filter?.tone) {
      conditions.push('tone = ?');
      params.push(filter.tone);
    }

    const whereClause = conditions.join(' AND ');

    const countRow = this.db
      .prepare(`SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${whereClause}`)
      .get(...params) as Record<string, unknown>;
    const total = (countRow['total'] as number | null) ?? 0;

    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE ${whereClause} ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(...params) as Record<string, unknown>[];
    const records = rows.map((row) => this.mapRow(row));

    return { records, total };
  }

  /** Get the next sort order for a project */
  getNextSortOrder(projectId: string): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(MAX(sort_order), -1) + 1 as next_sort FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL`,
      )
      .get(projectId) as Record<string, unknown> | undefined;
    return (row?.['next_sort'] as number | null | undefined) ?? 0;
  }

  // ---- Create ----

  create(input: CreateStoryInput): Story {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, project_id, title, logline, synopsis, genre, tone, sort_order, metadata, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        id,
        input.projectId,
        input.title,
        input.logline ?? null,
        input.synopsis ?? null,
        input.genre ?? null,
        input.tone ?? null,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in story-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateStoryInput): Story {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `Story not found: ${id}`, { id });
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.title !== undefined) {
      sets.push('title = ?');
      params.push(input.title);
    }
    if (input.logline !== undefined) {
      sets.push('logline = ?');
      params.push(input.logline);
    }
    if (input.synopsis !== undefined) {
      sets.push('synopsis = ?');
      params.push(input.synopsis);
    }
    if (input.genre !== undefined) {
      sets.push('genre = ?');
      params.push(input.genre);
    }
    if (input.tone !== undefined) {
      sets.push('tone = ?');
      params.push(input.tone);
    }
    if (input.sortOrder !== undefined) {
      sets.push('sort_order = ?');
      params.push(input.sortOrder);
    }
    if (input.metadata !== undefined) {
      sets.push('metadata = ?');
      params.push(input.metadata);
    }

    if (sets.length === 0) {
      return existing;
    }

    sets.push('updated_at = ?');
    params.push(nowIso());
    params.push(id);

    this.db
      .prepare(
        `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ? AND deleted_at IS NULL`,
      )
      .run(...params);

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in story-repository.ts',
    );
  }

  // ---- Delete ----

  /** Hard delete a story by ID within a project */
  deleteById(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }
}
