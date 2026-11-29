/**
 * Scene Character Reference Repository (M06)
 *
 * CRUD operations for the t_scene_character_reference table.
 * Links Characters to Scenes (many-to-many within a Project).
 *
 * Deviation rationale: RepositoryBase (M02) uses BaseEntity with id/createdAt/updatedAt/deletedAt
 * and soft-delete via deletedAt column. This table uses hard delete and has project-scoped
 * findByFilter() with sceneId/characterId filtering that RepositoryBase doesn't support.
 * The existsBySceneAndCharacter() uniqueness check is specific to this junction table.
 *
 * Uses row['column'] bracket notation for TS4111 compatibility.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, DB_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso, type FindManyResult } from '@hairuibo/database';
import type { SceneCharacterReference } from '@hairuibo/shared-types';
import type {
  CreateSceneCharacterReferenceInput,
  UpdateSceneCharacterReferenceInput,
  SceneCharacterReferenceListFilter,
} from './types';
import { assertDefined } from '@hairuibo/shared-types';

export class SceneCharacterReferenceRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_scene_character_reference';

  constructor(db: Database.Database) {
    this.db = db;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): SceneCharacterReference {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      sceneId: row['scene_id'] as string,
      characterId: row['character_id'] as string,
      role: row['role'] as string | null,
      note: row['note'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): SceneCharacterReference | null {
    const row = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE id = ? AND deleted_at IS NULL`)
      .get(id) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string): SceneCharacterReference | null {
    const row = this.db
      .prepare(
        `SELECT * FROM ${this.tableName} WHERE id = ? AND project_id = ? AND deleted_at IS NULL`,
      )
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  /** Find references by filter */
  findByFilter(filter: SceneCharacterReferenceListFilter): FindManyResult<SceneCharacterReference> {
    const conditions: string[] = ['project_id = ?', 'deleted_at IS NULL'];
    const params: unknown[] = [filter.projectId];

    if (filter.sceneId) {
      conditions.push('scene_id = ?');
      params.push(filter.sceneId);
    }
    if (filter.characterId) {
      conditions.push('character_id = ?');
      params.push(filter.characterId);
    }

    const whereClause = conditions.join(' AND ');
    const countRow = this.db
      .prepare(`SELECT COUNT(*) as total FROM ${this.tableName} WHERE ${whereClause}`)
      .get(...params) as Record<string, unknown>;
    const total = (countRow['total'] as number | null) ?? 0;
    const rows = this.db
      .prepare(`SELECT * FROM ${this.tableName} WHERE ${whereClause} ORDER BY created_at ASC`)
      .all(...params) as Record<string, unknown>[];
    return { records: rows.map((r) => this.mapRow(r)), total };
  }

  /** Check if a character-scene binding already exists */
  existsBySceneAndCharacter(sceneId: string, characterId: string): boolean {
    const row = this.db
      .prepare(
        `SELECT 1 as found FROM ${this.tableName} WHERE scene_id = ? AND character_id = ? AND deleted_at IS NULL LIMIT 1`,
      )
      .get(sceneId, characterId) as Record<string, unknown> | undefined;
    return row !== undefined;
  }

  /** Count character references for a scene */
  countBySceneId(sceneId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE scene_id = ? AND deleted_at IS NULL`,
      )
      .get(sceneId) as Record<string, unknown> | undefined;
    return (row?.['cnt'] as number | null | undefined) ?? 0;
  }

  /** Count scene references for a character */
  countByCharacterId(characterId: string): number {
    const row = this.db
      .prepare(
        `SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE character_id = ? AND deleted_at IS NULL`,
      )
      .get(characterId) as Record<string, unknown> | undefined;
    return (row?.['cnt'] as number | null | undefined) ?? 0;
  }

  // ---- Create ----

  create(input: CreateSceneCharacterReferenceInput): SceneCharacterReference {
    const id = generateUuid();
    const now = nowIso();

    this.db
      .prepare(
        `INSERT INTO ${this.tableName} (id, project_id, scene_id, character_id, role, note, created_at, updated_at, deleted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
      )
      .run(
        id,
        input.projectId,
        input.sceneId,
        input.characterId,
        input.role ?? null,
        input.note ?? null,
        now,
        now,
      );

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in scene-character-reference-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, input: UpdateSceneCharacterReferenceInput): SceneCharacterReference {
    const existing = this.findById(id);
    if (!existing) {
      throw new HairuiboError(
        DB_ERROR_CODES.RECORD_NOT_FOUND,
        `Scene character reference not found: ${id}`,
        { id },
      );
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.role !== undefined) {
      sets.push('role = ?');
      params.push(input.role);
    }
    if (input.note !== undefined) {
      sets.push('note = ?');
      params.push(input.note);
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
      'Expected defined value (this.findById(id)) in scene-character-reference-repository.ts',
    );
  }

  // ---- Delete ----

  /** Hard delete a scene character reference by ID within a project */
  deleteById(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }
}
