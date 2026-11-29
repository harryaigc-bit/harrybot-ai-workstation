/**
 * Story Scene Repository (M06)
 *
 * CRUD operations for the t_story_scene table.
 *
 * Deviation rationale: RepositoryBase (M02) uses BaseEntity with soft-delete via deletedAt,
 * but Story Scene uses hard delete (DELETE FROM). The findBySequenceId() and getNextSortOrder()
 * patterns are specific to the Scene hierarchy. findByIdAndProject() provides project-scoped
 * access that RepositoryBase doesn't support.
 *
 * Uses row['column'] bracket notation for TS4111 compatibility.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso, type FindManyResult } from '@hairuibo/database';
import type { StoryScene } from '@hairuibo/shared-types';
import type { CreateStorySceneInput, UpdateStorySceneInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class StorySceneRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_story_scene';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): StoryScene {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      sequenceId: row['sequence_id'] as string,
      title: row['title'] as string | null,
      location: row['location'] as string | null,
      locationId: row['location_id'] as string | null,
      timeOfDay: row['time_of_day'] as string | null,
      summary: row['summary'] as string | null,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): StoryScene | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string): StoryScene | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find all scenes for a sequence */
  findBySequenceId(sequenceId: string): FindManyResult<StoryScene> {
    const countRow = this.db
      .prepare(
        `SELECT COUNT(*) as total FROM ${this.tableName} WHERE sequence_id = ? AND deleted_at IS NULL`,
      )
      .get(sequenceId) as Record<string, unknown>;
    const total = (countRow['total'] as number | null) ?? 0;
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE sequence_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(sequenceId) as Record<string, unknown>[];
    return { records: rows.map((r) => this.mapRow(r)), total };
  }

  /** Get next sort order for scenes within a sequence */
  getNextSortOrder(sequenceId: string): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(MAX(sort_order), -1) + 1 as next_sort FROM ${this.tableName} WHERE sequence_id = ? AND deleted_at IS NULL`,
      )
      .get(sequenceId) as Record<string, unknown> | undefined;
    return (row?.['next_sort'] as number | null | undefined) ?? 0;
  }

  /** Count scenes in a sequence */
  countBySequenceId(sequenceId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE sequence_id = ? AND deleted_at IS NULL`,
      )
      .get(sequenceId) as Record<string, unknown> | undefined;
    return (row?.['cnt'] as number | null | undefined) ?? 0;
  }

  // ---- Create ----

  create(input: CreateStorySceneInput): StoryScene {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, project_id, sequence_id, title, location, location_id, time_of_day, summary, sort_order, metadata, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        id,
        input.projectId,
        input.sequenceId,
        input.title ?? null,
        input.location ?? null,
        input.locationId ?? null,
        input.timeOfDay ?? null,
        input.summary ?? null,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in story-scene-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateStorySceneInput): StoryScene {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `Scene not found: ${id}`, { id });
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.title !== undefined) {
      sets.push('title = ?');
      params.push(input.title);
    }
    if (input.location !== undefined) {
      sets.push('location = ?');
      params.push(input.location);
    }
    if (input.locationId !== undefined) {
      sets.push('location_id = ?');
      params.push(input.locationId);
    }
    if (input.timeOfDay !== undefined) {
      sets.push('time_of_day = ?');
      params.push(input.timeOfDay);
    }
    if (input.summary !== undefined) {
      sets.push('summary = ?');
      params.push(input.summary);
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
      'Expected defined value (this.findById(id)) in story-scene-repository.ts',
    );
  }

  // ---- Delete ----

  /** Hard delete a scene by ID within a project */
  deleteById(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }
}
