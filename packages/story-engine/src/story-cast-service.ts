/**
 * Story Cast Service — Pre-M14 G-11
 *
 * The characters a story uses, with the author's 故事定位 (positioning) and 在故事中的目标 (goal)
 * for each (t_cast_member). The library character stays the single source of the name and the
 * 身份标签 (role label); 关联场次 is derived from the scene-character references of the story's
 * own scenes, never copied.
 *
 * Rules: the story and the character belong to the SAME Project; a character is cast once per
 * story; removing a cast member never touches the character or the scene references.
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import { CHARACTER_ERROR_CODES, HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { characterTagMetaFromMetadata, type CharacterTagMeta } from '@hairuibo/shared-types';

export const CAST_TEXT_MAX = 2000;

export interface CastScene {
  readonly sceneId: string;
  readonly title: string | null;
  readonly location: string | null;
  readonly timeOfDay: string | null;
  /** 1-based position among the story's scenes. */
  readonly order: number;
}

export interface CastMember {
  readonly id: string;
  readonly projectId: string;
  readonly storyId: string;
  readonly characterId: string;
  readonly name: string;
  readonly roleLabel: string | null;
  readonly identity?: string | null;
  readonly tagMeta?: CharacterTagMeta | null;
  readonly positioning: string | null;
  readonly goal: string | null;
  readonly scenes: readonly CastScene[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CastFields {
  readonly positioning?: string | null;
  readonly goal?: string | null;
}

interface CastRow {
  id: string;
  project_id: string;
  story_id: string;
  character_id: string;
  positioning: string | null;
  goal: string | null;
  created_at: string;
  updated_at: string;
  name: string;
  role_label: string | null;
  default_identity?: string | null;
  default_state_metadata?: string | null;
}

function invalid(field: string): HairuiboError {
  return new HairuiboError(STORY_ERROR_CODES.STORY_PROFILE_INVALID, '故事资料不符合要求', {
    field,
  });
}

function cleanText(field: string, value: unknown): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw invalid(field);
  const trimmed = value.trim();
  if (trimmed.length > CAST_TEXT_MAX) throw invalid(field);
  return trimmed === '' ? null : trimmed;
}

export class StoryCastService {
  private tableSchemaCache: { readonly hasState: boolean; readonly hasProfile: boolean } | null = null;

  constructor(private readonly db: Database.Database) {}

  private selectClause(): string {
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
    return `
      SELECT m.*, c.name AS name, c.role_label AS role_label${
        hasProfile ? ', dp.identity AS default_identity' : ''
      }${hasState ? ', ds.metadata AS default_state_metadata' : ''}
      FROM t_cast_member m
      JOIN t_character c ON c.id = m.character_id${
        hasState ? ' LEFT JOIN t_character_state ds ON ds.id = c.default_state_id' : ''
      }${hasProfile ? ' LEFT JOIN t_char_profile dp ON dp.state_id = c.default_state_id' : ''}`;
  }

  private boundCollectionCharacters(
    projectId: string,
    storyId: string,
  ): Array<{
    id: string;
    name: string;
    role_label: string | null;
    default_identity?: string | null;
    default_state_metadata?: string | null;
  }> {
    const tables = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('t_work_link', 't_character', 't_character_state', 't_char_profile')",
      )
      .all() as { name: string }[];
    const tableSet = new Set(tables.map((t) => t.name));
    if (!tableSet.has('t_work_link') || !tableSet.has('t_character')) return [];
    const link = this.db
      .prepare(
        'SELECT collection_id FROM t_work_link WHERE project_id = ? AND story_id = ? AND collection_id IS NOT NULL',
      )
      .get(projectId, storyId) as { collection_id: string } | undefined;
    if (!link?.collection_id) return [];
    const hasState = tableSet.has('t_character_state');
    const hasProfile = tableSet.has('t_char_profile');
    return this.db
      .prepare(
        `SELECT c.id, c.name, c.role_label${
          hasProfile ? ', dp.identity AS default_identity' : ''
        }${hasState ? ', ds.metadata AS default_state_metadata' : ''}
         FROM t_character c${
           hasState ? ' LEFT JOIN t_character_state ds ON ds.id = c.default_state_id' : ''
         }${hasProfile ? ' LEFT JOIN t_char_profile dp ON dp.state_id = c.default_state_id' : ''}
         WHERE c.project_id = ? AND c.collection_id = ? AND c.archive_status = 'ACTIVE' AND c.archived_at IS NULL
         ORDER BY c.created_at ASC, c.rowid ASC`,
      )
      .all(projectId, link.collection_id) as Array<{
      id: string;
      name: string;
      role_label: string | null;
      default_identity?: string | null;
      default_state_metadata?: string | null;
    }>;
  }

  /**
   * Ensures every active character in the Story's bound 角色库 collection (`t_work_link.collection_id`)
   * has a corresponding row in `t_cast_member` so 写作台「人物」count stays aligned with 角色库.
   */
  syncBoundCollection(projectId: string, storyId: string): number {
    if (this.db.readonly) return 0;
    const candidates = this.boundCollectionCharacters(projectId, storyId);
    if (candidates.length === 0) return 0;
    const existing = new Set(
      (
        this.db
          .prepare('SELECT character_id FROM t_cast_member WHERE project_id = ? AND story_id = ?')
          .all(projectId, storyId) as { character_id: string }[]
      ).map((r) => r.character_id),
    );
    const now = nowIso();
    const insert = this.db.prepare(
      `INSERT INTO t_cast_member (id, project_id, story_id, character_id, positioning, goal, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)`,
    );
    let inserted = 0;
    for (const c of candidates) {
      if (existing.has(c.id)) continue;
      insert.run(generateUuid(), projectId, storyId, c.id, now, now);
      existing.add(c.id);
      inserted += 1;
    }
    return inserted;
  }

  /**
   * Mirrors a newly created, copied, or moved character into the Story bound to `collectionId`
   * via `t_work_link`. Standalone collections without a bound work are unaffected.
   */
  syncCharacterToBoundWork(projectId: string, collectionId: string, characterId: string): boolean {
    if (this.db.readonly) return false;
    const tables = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('t_work_link', 't_cast_member', 't_story')",
      )
      .all() as { name: string }[];
    if (tables.length < 3) return false;
    const link = this.db
      .prepare(
        `SELECT l.story_id
         FROM t_work_link l
         JOIN t_story s ON s.id = l.story_id AND s.project_id = l.project_id
         WHERE l.project_id = ? AND l.collection_id = ? AND s.deleted_at IS NULL`,
      )
      .get(projectId, collectionId) as { story_id: string } | undefined;
    if (!link?.story_id) return false;
    const exists = this.db
      .prepare('SELECT id FROM t_cast_member WHERE story_id = ? AND character_id = ?')
      .get(link.story_id, characterId);
    if (exists !== undefined) return false;
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO t_cast_member (id, project_id, story_id, character_id, positioning, goal, created_at, updated_at)
         VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)`,
      )
      .run(generateUuid(), projectId, link.story_id, characterId, now, now);
    return true;
  }

  list(
    projectId: string,
    storyId: string,
    options?: { readonly syncBoundCollection?: boolean },
  ): CastMember[] {
    this.requireStory(projectId, storyId);
    if (options?.syncBoundCollection && !this.db.readonly) {
      this.syncBoundCollection(projectId, storyId);
    }
    const rows = this.db
      .prepare(`${this.selectClause()} WHERE m.project_id = ? AND m.story_id = ? ORDER BY m.rowid ASC`)
      .all(projectId, storyId) as CastRow[];
    const scenes = this.scenesByCharacter(projectId, storyId);
    const members = rows.map((row) => this.toMember(row, scenes.get(row.character_id) ?? []));
    if (options?.syncBoundCollection && this.db.readonly) {
      const present = new Set(members.map((m) => m.characterId));
      const now = nowIso();
      for (const c of this.boundCollectionCharacters(projectId, storyId)) {
        if (present.has(c.id)) continue;
        members.push(
          this.toMember(
            {
              id: `bound:${c.id}`,
              project_id: projectId,
              story_id: storyId,
              character_id: c.id,
              positioning: null,
              goal: null,
              created_at: now,
              updated_at: now,
              name: c.name,
              role_label: c.role_label,
              default_identity: c.default_identity,
              default_state_metadata: c.default_state_metadata,
            },
            scenes.get(c.id) ?? [],
          ),
        );
      }
    }
    return members;
  }

  add(
    projectId: string,
    storyId: string,
    characterId: string,
    fields: CastFields = {},
  ): CastMember {
    this.requireStory(projectId, storyId);
    const character = this.db
      .prepare('SELECT id FROM t_character WHERE id = ? AND project_id = ?')
      .get(characterId, projectId);
    if (character === undefined) {
      throw new HairuiboError(CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND, '角色不存在', {
        characterId,
      });
    }
    const exists = this.db
      .prepare('SELECT id FROM t_cast_member WHERE story_id = ? AND character_id = ?')
      .get(storyId, characterId);
    if (exists !== undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.CAST_MEMBER_EXISTS, '该人物已在故事中', {
        characterId,
      });
    }
    const positioning =
      fields.positioning === undefined ? null : cleanText('positioning', fields.positioning);
    const goal = fields.goal === undefined ? null : cleanText('goal', fields.goal);
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO t_cast_member (id, project_id, story_id, character_id, positioning, goal, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(id, projectId, storyId, characterId, positioning, goal, now, now);
    return this.get(projectId, id);
  }

  update(projectId: string, castId: string, fields: CastFields): CastMember {
    const row = this.row(projectId, castId);
    const positioning =
      fields.positioning === undefined
        ? row.positioning
        : cleanText('positioning', fields.positioning);
    const goal = fields.goal === undefined ? row.goal : cleanText('goal', fields.goal);
    this.db
      .prepare(
        'UPDATE t_cast_member SET positioning = ?, goal = ?, updated_at = ? WHERE id = ? AND project_id = ?',
      )
      .run(positioning, goal, nowIso(), castId, projectId);
    return this.get(projectId, castId);
  }

  remove(projectId: string, castId: string): void {
    this.row(projectId, castId);
    this.db
      .prepare('DELETE FROM t_cast_member WHERE id = ? AND project_id = ?')
      .run(castId, projectId);
  }

  private get(projectId: string, castId: string): CastMember {
    const row = this.row(projectId, castId);
    const scenes = this.scenesByCharacter(projectId, row.story_id);
    return this.toMember(row, scenes.get(row.character_id) ?? []);
  }

  private row(projectId: string, castId: string): CastRow {
    const row = this.db
      .prepare(`${this.selectClause()} WHERE m.id = ? AND m.project_id = ?`)
      .get(castId, projectId) as CastRow | undefined;
    if (row === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.CAST_MEMBER_NOT_FOUND, '故事人物不存在', {
        castId,
      });
    }
    return row;
  }

  private requireStory(projectId: string, storyId: string): void {
    const story = this.db
      .prepare('SELECT id FROM t_story WHERE id = ? AND project_id = ? AND deleted_at IS NULL')
      .get(storyId, projectId);
    if (story === undefined) {
      throw new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, '故事不存在', { storyId });
    }
  }

  /** characterId → the story's scenes that reference it, in story order. */
  private scenesByCharacter(projectId: string, storyId: string): Map<string, CastScene[]> {
    const ordered = this.db
      .prepare(
        `SELECT sc.id AS id, sc.title AS title, sc.location AS location, sc.time_of_day AS time_of_day
         FROM t_story_scene sc
         JOIN t_story_sequence q ON q.id = sc.sequence_id AND q.deleted_at IS NULL
         JOIN t_story_act a ON a.id = q.act_id AND a.deleted_at IS NULL
         WHERE a.story_id = ? AND sc.project_id = ? AND sc.deleted_at IS NULL
         ORDER BY a.sort_order ASC, a.rowid ASC, q.sort_order ASC, q.rowid ASC, sc.sort_order ASC, sc.rowid ASC`,
      )
      .all(storyId, projectId) as Array<{
      id: string;
      title: string | null;
      location: string | null;
      time_of_day: string | null;
    }>;
    const orderOf = new Map(ordered.map((scene, index) => [scene.id, index + 1]));
    const refs = this.db
      .prepare(
        `SELECT scene_id, character_id FROM t_scene_character_reference
         WHERE project_id = ? AND deleted_at IS NULL`,
      )
      .all(projectId) as Array<{ scene_id: string; character_id: string }>;
    const byScene = new Map(ordered.map((scene) => [scene.id, scene]));
    const result = new Map<string, CastScene[]>();
    for (const ref of refs) {
      const scene = byScene.get(ref.scene_id);
      if (scene === undefined) continue;
      const list = result.get(ref.character_id) ?? [];
      list.push({
        sceneId: scene.id,
        title: scene.title,
        location: scene.location,
        timeOfDay: scene.time_of_day,
        order: orderOf.get(scene.id) ?? 0,
      });
      result.set(ref.character_id, list);
    }
    for (const list of result.values()) list.sort((a, b) => a.order - b.order);
    return result;
  }

  private toMember(row: CastRow, scenes: readonly CastScene[]): CastMember {
    const identity =
      typeof row.default_identity === 'string' ? row.default_identity.trim() || null : null;
    const tagMeta = characterTagMetaFromMetadata(row.default_state_metadata);
    return {
      id: row.id,
      projectId: row.project_id,
      storyId: row.story_id,
      characterId: row.character_id,
      name: row.name,
      roleLabel: row.role_label,
      ...(identity ? { identity } : {}),
      ...(tagMeta ? { tagMeta } : {}),
      positioning: row.positioning,
      goal: row.goal,
      scenes,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
