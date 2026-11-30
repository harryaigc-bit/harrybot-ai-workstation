/**
 * Character Relation Service — Pre-M14 G-08
 *
 * The single canonical store of directed character relationships (t_char_relation):
 * from-character → to-character, a short label (同盟 / 对立 / 旧识 …) and a tone.
 *
 * Rules:
 * - Both endpoints must be characters of the SAME Project (cross-project and unknown ids are
 *   refused with CHARACTER_NOT_FOUND; nothing is guessed or created).
 * - A relation cannot point at its own character and the same (from, to, label) is stored once.
 * - Endpoints are immutable: to re-point a relation, delete it and create another.
 * - Deleting a character removes only its relation rows (foreign key cascade).
 * - Existing free-text relationship notes on character states are untouched.
 */

import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import { CHARACTER_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';

export const CHARACTER_RELATION_TONES = ['POSITIVE', 'NEGATIVE', 'NEUTRAL'] as const;
export type CharacterRelationTone = (typeof CHARACTER_RELATION_TONES)[number];

export const CHARACTER_RELATION_LABEL_MAX = 40;
export const CHARACTER_RELATION_NOTE_MAX = 500;

export interface CharacterRelation {
  readonly id: string;
  readonly projectId: string;
  readonly fromCharacterId: string;
  readonly fromName: string;
  readonly toCharacterId: string;
  readonly toName: string;
  readonly label: string;
  readonly tone: CharacterRelationTone;
  readonly note: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface CreateCharacterRelationInput {
  readonly projectId: string;
  readonly fromCharacterId: string;
  readonly toCharacterId: string;
  readonly label: string;
  readonly tone?: CharacterRelationTone;
  readonly note?: string | null;
  readonly reverseLabel?: string;
}

export interface UpdateCharacterRelationInput {
  readonly label?: string;
  readonly tone?: CharacterRelationTone;
  readonly note?: string | null;
}

const SELECT = `
  SELECT r.*, f.name AS from_name, t.name AS to_name
  FROM t_char_relation r
  JOIN t_character f ON f.id = r.from_character_id
  JOIN t_character t ON t.id = r.to_character_id`;

function invalid(message: string, field: string): HairuiboError {
  return new HairuiboError(CHARACTER_ERROR_CODES.CHARACTER_RELATION_INVALID, message, { field });
}

function cleanLabel(value: unknown): string {
  if (typeof value !== 'string') throw invalid('关系名称必须是文字', 'label');
  const label = value.trim();
  if (label.length === 0) throw invalid('关系名称不能为空', 'label');
  if (label.length > CHARACTER_RELATION_LABEL_MAX) {
    throw invalid(`关系名称不能超过 ${CHARACTER_RELATION_LABEL_MAX} 个字符`, 'label');
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(label)) throw invalid('关系名称包含不允许的字符', 'label');
  return label;
}

function cleanTone(value: unknown): CharacterRelationTone {
  if (!(CHARACTER_RELATION_TONES as readonly unknown[]).includes(value)) {
    throw invalid('关系倾向无效', 'tone');
  }
  return value as CharacterRelationTone;
}

function cleanNote(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') throw invalid('备注必须是文字', 'note');
  const note = value.trim();
  if (note.length === 0) return null;
  if (note.length > CHARACTER_RELATION_NOTE_MAX) {
    throw invalid(`备注不能超过 ${CHARACTER_RELATION_NOTE_MAX} 个字符`, 'note');
  }
  return note;
}

export class CharacterRelationService {
  constructor(private readonly db: Database.Database) {}

  private map(row: Record<string, unknown>): CharacterRelation {
    return {
      id: row['id'] as string,
      projectId: row['project_id'] as string,
      fromCharacterId: row['from_character_id'] as string,
      fromName: row['from_name'] as string,
      toCharacterId: row['to_character_id'] as string,
      toName: row['to_name'] as string,
      label: row['label'] as string,
      tone: row['tone'] as CharacterRelationTone,
      note: (row['note'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  private requireCharacter(projectId: string, characterId: string): void {
    const row = this.db
      .prepare('SELECT 1 FROM t_character WHERE id = ? AND project_id = ?')
      .get(characterId, projectId);
    if (row === undefined) {
      throw new HairuiboError(CHARACTER_ERROR_CODES.CHARACTER_NOT_FOUND, '角色不存在', {
        characterId,
      });
    }
  }

  /** Every relation in the Project (for the relationship graph), stable order. */
  listForProject(projectId: string): CharacterRelation[] {
    return (
      this.db
        .prepare(`${SELECT} WHERE r.project_id = ? ORDER BY r.rowid ASC`)
        .all(projectId) as Record<string, unknown>[]
    ).map((row) => this.map(row));
  }

  /** Relations that start at, and relations that end at, one character. */
  listForCharacter(
    projectId: string,
    characterId: string,
  ): { outgoing: CharacterRelation[]; incoming: CharacterRelation[] } {
    this.requireCharacter(projectId, characterId);
    const all = this.listForProject(projectId);
    return {
      outgoing: all.filter((r) => r.fromCharacterId === characterId),
      incoming: all.filter((r) => r.toCharacterId === characterId),
    };
  }

  get(projectId: string, relationId: string): CharacterRelation {
    const row = this.db
      .prepare(`${SELECT} WHERE r.id = ? AND r.project_id = ?`)
      .get(relationId, projectId) as Record<string, unknown> | undefined;
    if (row === undefined) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_RELATION_NOT_FOUND,
        '人物关系不存在',
        {
          relationId,
        },
      );
    }
    return this.map(row);
  }

  create({ reverseLabel, ...forward }: CreateCharacterRelationInput): CharacterRelation {
    if (reverseLabel === undefined) return this.insert(forward);
    return this.db.transaction(() => {
      const relation = this.insert(forward);
      this.insert({
        ...forward,
        fromCharacterId: forward.toCharacterId,
        toCharacterId: forward.fromCharacterId,
        label: reverseLabel,
      });
      return relation;
    })();
  }

  private insert(input: CreateCharacterRelationInput): CharacterRelation {
    const label = cleanLabel(input.label);
    const tone = cleanTone(input.tone ?? 'NEUTRAL');
    const note = cleanNote(input.note);
    if (input.fromCharacterId === input.toCharacterId) {
      throw invalid('角色不能与自己建立关系', 'toCharacterId');
    }
    this.requireCharacter(input.projectId, input.fromCharacterId);
    this.requireCharacter(input.projectId, input.toCharacterId);

    const duplicate = this.db
      .prepare(
        'SELECT 1 FROM t_char_relation WHERE from_character_id = ? AND to_character_id = ? AND label = ?',
      )
      .get(input.fromCharacterId, input.toCharacterId, label);
    if (duplicate !== undefined) {
      throw new HairuiboError(
        CHARACTER_ERROR_CODES.CHARACTER_RELATION_ALREADY_EXISTS,
        '这两个角色之间已存在同名关系',
        { label },
      );
    }
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO t_char_relation
           (id, project_id, from_character_id, to_character_id, label, tone, note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.projectId,
        input.fromCharacterId,
        input.toCharacterId,
        label,
        tone,
        note,
        now,
        now,
      );
    return this.get(input.projectId, id);
  }

  update(
    projectId: string,
    relationId: string,
    input: UpdateCharacterRelationInput,
  ): CharacterRelation {
    const existing = this.get(projectId, relationId);
    const label = input.label !== undefined ? cleanLabel(input.label) : existing.label;
    const tone = input.tone !== undefined ? cleanTone(input.tone) : existing.tone;
    const note = input.note !== undefined ? cleanNote(input.note) : existing.note;
    if (label !== existing.label) {
      const clash = this.db
        .prepare(
          'SELECT 1 FROM t_char_relation WHERE from_character_id = ? AND to_character_id = ? AND label = ? AND id <> ?',
        )
        .get(existing.fromCharacterId, existing.toCharacterId, label, relationId);
      if (clash !== undefined) {
        throw new HairuiboError(
          CHARACTER_ERROR_CODES.CHARACTER_RELATION_ALREADY_EXISTS,
          '这两个角色之间已存在同名关系',
          { label },
        );
      }
    }
    this.db
      .prepare(
        'UPDATE t_char_relation SET label = ?, tone = ?, note = ?, updated_at = ? WHERE id = ? AND project_id = ?',
      )
      .run(label, tone, note, nowIso(), relationId, projectId);
    return this.get(projectId, relationId);
  }

  delete(projectId: string, relationId: string): void {
    this.get(projectId, relationId);
    this.db
      .prepare('DELETE FROM t_char_relation WHERE id = ? AND project_id = ?')
      .run(relationId, projectId);
  }
}
