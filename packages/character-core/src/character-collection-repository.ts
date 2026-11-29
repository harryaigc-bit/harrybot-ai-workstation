/**
 * Character Collection Repository
 *
 * Data access layer for CharacterCollection entities in project.db.
 * Provides CRUD and project-scoped queries.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  CharacterCollection,
  CreateCharacterCollectionInput,
  UpdateCharacterCollectionInput,
} from './types';

// ---- Character Collection Repository ----

export class CharacterCollectionRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_character_collection';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): CharacterCollection {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      name: row['name'] as string,
      sortOrder: row['sort_order'] as number,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): CharacterCollection | null {
    const row = this.db.prepare(`SELECT * FROM ${this.tableName} WHERE id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string): CharacterCollection | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByProject(projectId: string): CharacterCollection[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE project_id = ? ORDER BY sort_order ASC, created_at ASC`,
      )
      .all(projectId) as Record<string, unknown>[];
    return rows.map((row) => this.mapRow(row));
  }

  // ---- Count ----

  countByProject(projectId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as count FROM ${this.tableName} WHERE project_id = ?`)
      .get(projectId) as { count: number };
    return row.count;
  }

  // ---- Create ----

  create(input: CreateCharacterCollectionInput): CharacterCollection {
    const id = generateUuid();
    const now = nowIso();

    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (id, project_id, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(id, input.projectId, input.name, input.sortOrder ?? 0, now, now);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_ALREADY_EXISTS,
          `已有同名合集「${input.name}」（电影台与短剧台共用合集名称），请换一个名称。`,
          {
            table: this.tableName,
            projectId: input.projectId,
            name: input.name,
          },
        );
      }
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Failed to create collection: ${message}`,
        {
          table: this.tableName,
        },
      );
    }

    const created = this.findById(id);
    if (!created) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Created collection not found: ${id}`,
        { id },
      );
    }
    return created;
  }

  // ---- Update ----

  update(
    id: string,
    projectId: string,
    input: UpdateCharacterCollectionInput,
  ): CharacterCollection {
    const existing = this.findByIdAndProject(id, projectId);
    if (!existing) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Collection not found: ${id} in project ${projectId}`,
        { id, projectId },
      );
    }

    const now = nowIso();
    const sets: string[] = ['updated_at = ?'];
    const params: unknown[] = [now];

    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.sortOrder !== undefined) {
      sets.push('sort_order = ?');
      params.push(input.sortOrder);
    }

    const sql = `UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ? AND project_id = ?`;
    params.push(id, projectId);

    let result: Database.RunResult;
    try {
      result = this.db.prepare(sql).run(...params);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_ALREADY_EXISTS,
          `已有同名合集「${input.name ?? ''}」（电影台与短剧台共用合集名称），请换一个名称。`,
        );
      }
      throw error;
    }
    if (result.changes === 0) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `No changes applied to collection: ${id}`,
        { id },
      );
    }

    const updated = this.findByIdAndProject(id, projectId);
    if (!updated) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_COLLECTION_NOT_FOUND,
        `Updated collection not found: ${id}`,
        { id },
      );
    }
    return updated;
  }

  // ---- Delete ----

  deleteById(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }
}
