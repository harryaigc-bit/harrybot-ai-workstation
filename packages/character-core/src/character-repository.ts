/**
 * Character Repository
 *
 * Data access layer for Character entities in project.db.
 * Provides CRUD, filtering, archive, and lifecycle queries.
 */

import type Database from 'better-sqlite3';
import { HairuiboError, CHARACTER_ERROR_CODES } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type {
  Character,
  CreateCharacterInput,
  UpdateCharacterInput,
  CharacterListFilter,
} from './types';
import { assertDefined, characterTagMetaFromMetadata } from '@hairuibo/shared-types';

export class CharacterRepository {
  private readonly db: Database.Database;
  private readonly tableName = 't_character';
  private tableSchemaCache: { readonly hasState: boolean; readonly hasProfile: boolean } | null = null;

  constructor(db: Database.Database) {
    this.db = db;
  }

  private getJoinedSelect(): string {
    if (this.tableSchemaCache === null) {
      const rows = this.db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('t_character_state', 't_char_profile')",
        )
        .all() as { name: string }[];
      const names = new Set(rows.map((r) => r.name));
      this.tableSchemaCache = {
        hasState: names.has('t_character_state'),
        hasProfile: names.has('t_char_profile'),
      };
    }
    const { hasState, hasProfile } = this.tableSchemaCache;
    return `SELECT c.*${hasState ? ', ds.metadata AS default_state_metadata' : ''}${
      hasProfile ? ', dp.identity AS default_identity' : ''
    } FROM ${this.tableName} c${
      hasState ? ' LEFT JOIN t_character_state ds ON ds.id = c.default_state_id' : ''
    }${hasProfile ? ' LEFT JOIN t_char_profile dp ON dp.state_id = c.default_state_id' : ''}`;
  }

  // ---- Mapping ----

  private mapRow(row: Record<string, unknown>): Character {
    const rawIdentity = row['default_identity'];
    const identity = typeof rawIdentity === 'string' ? rawIdentity.trim() || null : null;
    const rawMetadata = row['default_state_metadata'];
    const tagMeta = characterTagMetaFromMetadata(
      typeof rawMetadata === 'string' ? rawMetadata : null,
    );
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      collectionId: row['collection_id'] as string,
      name: row['name'] as string,
      aliases: row['aliases'] as string | null,
      roleLabel: row['role_label'] as string | null,
      ...(identity ? { identity } : {}),
      ...(tagMeta ? { tagMeta } : {}),
      defaultStateId: row['default_state_id'] as string,
      archiveStatus: row['archive_status'] as string,
      archivedAt: row['archived_at'] as string | null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  // ---- Find ----

  findById(id: string): Character | null {
    const row = this.db.prepare(`${this.getJoinedSelect()} WHERE c.id = ?`).get(id) as
      Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByIdAndProject(id: string, projectId: string): Character | null {
    const row = this.db
      .prepare(`${this.getJoinedSelect()} WHERE c.id = ? AND c.project_id = ?`)
      .get(id, projectId) as Record<string, unknown> | undefined;
    return row ? this.mapRow(row) : null;
  }

  findByCollection(collectionId: string): Character[] {
    const rows = this.db
      .prepare(`${this.getJoinedSelect()} WHERE c.collection_id = ? ORDER BY c.name ASC`)
      .all(collectionId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findByProject(projectId: string): Character[] {
    const rows = this.db
      .prepare(`${this.getJoinedSelect()} WHERE c.project_id = ? ORDER BY c.name ASC`)
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  findArchivedByProject(projectId: string): Character[] {
    const rows = this.db
      .prepare(
        `${this.getJoinedSelect()} WHERE c.project_id = ? AND c.archive_status = 'ARCHIVED' ORDER BY c.name ASC`,
      )
      .all(projectId) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  list(filter: CharacterListFilter & { projectId: string }): Character[] {
    const conditions: string[] = ['c.project_id = ?'];
    const params: unknown[] = [filter.projectId];

    if (filter.collectionId) {
      conditions.push('c.collection_id = ?');
      params.push(filter.collectionId);
    }
    if (filter.archiveFilter) {
      conditions.push('c.archive_status = ?');
      params.push(filter.archiveFilter);
    }
    if (filter.nameContains) {
      conditions.push('c.name LIKE ?');
      params.push(`%${filter.nameContains}%`);
    }
    if (filter.roleLabel) {
      conditions.push('c.role_label = ?');
      params.push(filter.roleLabel);
    }

    const where = conditions.join(' AND ');
    let sql = `${this.getJoinedSelect()} WHERE ${where} ORDER BY c.name ASC`;

    if (filter.limit !== undefined) {
      sql += ' LIMIT ?';
      params.push(filter.limit);
      if (filter.offset !== undefined) {
        sql += ' OFFSET ?';
        params.push(filter.offset);
      }
    }

    const rows = this.db.prepare(sql).all(...params) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  countByProject(projectId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE project_id = ?`)
      .get(projectId) as Record<string, unknown> | undefined;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return (row?.['cnt'] as number) ?? 0;
  }

  countByCollection(collectionId: string): number {
    const row = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM ${this.tableName} WHERE collection_id = ?`)
      .get(collectionId) as Record<string, unknown> | undefined;
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    return (row?.['cnt'] as number) ?? 0;
  }

  search(projectId: string, query: string, includeArchived: boolean, limit?: number): Character[] {
    const conditions = ['c.project_id = ?', "c.name LIKE '%' || ? || '%'"];
    const params: unknown[] = [projectId, query];

    if (!includeArchived) {
      conditions.push("c.archive_status = 'ACTIVE'");
    }

    let sql = `${this.getJoinedSelect()} WHERE ${conditions.join(' AND ')} ORDER BY c.name ASC`;
    if (limit) {
      sql += ' LIMIT ?';
      params.push(limit);
    }

    const rows = this.db.prepare(sql).all(...params) as Record<string, unknown>[];
    return rows.map((r) => this.mapRow(r));
  }

  // ---- Create ----

  create(input: CreateCharacterInput, defaultStateId: string): Character {
    const id = generateUuid();
    const now = nowIso();

    try {
      this.db
        .prepare(
          `INSERT INTO ${this.tableName} (id, project_id, collection_id, name, aliases, role_label, default_state_id, archive_status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?)`,
        )
        .run(
          id,
          input.projectId,
          input.collectionId,
          input.name,
          input.aliases ?? null,
          input.roleLabel ?? null,
          defaultStateId,
          now,
          now,
        );
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      if (msg.includes('UNIQUE constraint failed')) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_ALREADY_EXISTS,
          `Character with this name already exists in the collection`,
        );
      }
      throw error;
    }

    return assertDefined(
      this.findById(id),
      'Expected defined value (this.findById(id)) in character-repository.ts',
    );
  }

  // ---- Update ----

  update(id: string, projectId: string, input: UpdateCharacterInput): Character {
    const existing = this.findByIdAndProject(id, projectId);
    if (!existing) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND,
        `Character not found: ${id}`,
      );
    }

    const sets: string[] = [];
    const params: unknown[] = [];

    if (input.name !== undefined) {
      sets.push('name = ?');
      params.push(input.name);
    }
    if (input.aliases !== undefined) {
      sets.push('aliases = ?');
      params.push(input.aliases);
    }
    if (input.roleLabel !== undefined) {
      sets.push('role_label = ?');
      params.push(input.roleLabel);
    }

    if (sets.length === 0) {
      return existing;
    }

    sets.push('updated_at = ?');
    params.push(nowIso());
    params.push(id);
    params.push(projectId);

    this.db
      .prepare(`UPDATE ${this.tableName} SET ${sets.join(', ')} WHERE id = ? AND project_id = ?`)
      .run(...params);

    return assertDefined(
      this.findByIdAndProject(id, projectId),
      'Expected defined value (this.findByIdAndProject(id, projectId)) in character-repository.ts',
    );
  }

  // ---- Lifecycle ----

  updateDefaultStateId(id: string, defaultStateId: string): void {
    this.db
      .prepare(`UPDATE ${this.tableName} SET default_state_id = ?, updated_at = ? WHERE id = ?`)
      .run(defaultStateId, nowIso(), id);
  }

  updateCollectionId(id: string, collectionId: string): void {
    this.db
      .prepare(`UPDATE ${this.tableName} SET collection_id = ?, updated_at = ? WHERE id = ?`)
      .run(collectionId, nowIso(), id);
  }

  archive(id: string, projectId: string): Character {
    const now = nowIso();
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET archive_status = 'ARCHIVED', archived_at = ?, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(now, now, id, projectId);
    return assertDefined(
      this.findByIdAndProject(id, projectId),
      'Expected defined value (this.findByIdAndProject(id, projectId)) in character-repository.ts',
    );
  }

  restore(id: string, projectId: string): Character {
    this.db
      .prepare(
        `UPDATE ${this.tableName} SET archive_status = 'ACTIVE', archived_at = NULL, updated_at = ? WHERE id = ? AND project_id = ?`,
      )
      .run(nowIso(), id, projectId);
    return assertDefined(
      this.findByIdAndProject(id, projectId),
      'Expected defined value (this.findByIdAndProject(id, projectId)) in character-repository.ts',
    );
  }

  deleteById(id: string, projectId: string): boolean {
    const result = this.db
      .prepare(`DELETE FROM ${this.tableName} WHERE id = ? AND project_id = ?`)
      .run(id, projectId);
    return result.changes > 0;
  }
}
