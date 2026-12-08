import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso, type FindManyResult } from '@hairuibo/database';
import type { StoryBeat } from '@hairuibo/shared-types';
import type { CreateStoryBeatInput, UpdateStoryBeatInput } from './types';
import { assertDefined } from '@hairuibo/shared-types';
export class StoryBeatRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_story_beat';
  constructor(db: Database.Database) {
    this.db = db;
  }
  private mapRow(row: Record<string, unknown>): StoryBeat {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      sceneId: row['scene_id'] as string,
      beatType: row['beat_type'] as string,
      content: row['content'] as string | null,
      sortOrder: row['sort_order'] as number,
      metadata: row['metadata'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }
  findById(id: string): StoryBeat | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findByIdAndProject(id: string, projectId: string): StoryBeat | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }
  findBySceneId(sceneId: string): FindManyResult<StoryBeat> {
    const countRow = this.db
      .prepare(
        `SELECT COUNT(*) as total FROM ${this.tableName} WHERE scene_id = ? AND deleted_at IS NULL`,
      )
      .get(sceneId) as Record<string, unknown>;
    const total = (countRow['total'] as number | null) ?? 0;
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE scene_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(sceneId) as Record<string, unknown>[];
    return { records: rows.map((r) => this.mapRow(r)), total };
  }
  findByProject(projectId: string): FindManyResult<StoryBeat> {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE project_id = ? AND deleted_at IS NULL ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(projectId) as Record<string, unknown>[];
    return { records: rows.map((r) => this.mapRow(r)), total: rows.length };
  }
  getNextSortOrder(sceneId: string): number {
    const row = this.db
      .prepare(
        `SELECT COALESCE(MAX(sort_order), -1) + 1 as next_sort FROM ${this.tableName} WHERE scene_id = ? AND deleted_at IS NULL`,
      )
      .get(sceneId) as Record<string, unknown> | undefined;
    return (row?.['next_sort'] as number | null | undefined) ?? 0;
  }
  countBySceneId(sceneId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE scene_id = ? AND deleted_at IS NULL`,
      )
      .get(sceneId) as Record<string, unknown> | undefined;
    return (row?.['cnt'] as number | null | undefined) ?? 0;
  }
  create(input: CreateStoryBeatInput): StoryBeat {
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, project_id, scene_id, beat_type, content, sort_order, metadata, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        id,
        input.projectId,
        input.sceneId,
        input.beatType,
        input.content ?? null,
        input.sortOrder ?? 0,
        input.metadata ?? null,
        now,
        now,
      );
    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in story-beat-repository.ts',
    );
  }
  update(id: string, input: UpdateStoryBeatInput): StoryBeat {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(DB_ERROR_CODES.RECORD_NOT_FOUND, `Beat not found: ${id}`, { id });
    }
    const sets: string[] = [];
    const params: unknown[] = [];
    if (input.beatType !== undefined) {
      sets.push('beat_type = ?');
      params.push(input.beatType);
    }
    if (input.content !== undefined) {
      sets.push('content = ?');
      params.push(input.content);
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
      'Expected defined value (this.findById(id)) in story-beat-repository.ts',
    );
  }
  deleteById(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }
}
