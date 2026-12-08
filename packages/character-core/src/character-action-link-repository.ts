import type Database from 'better-sqlite3';
import { CHARACTER_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import type { CharacterActionLink, CharacterActionLinkInput } from '@hairuibo/shared-types';
const LIMITS = {
  actionId: 100,
  name: 200,
  category: 100,
  bodyRegion: 100,
  promptDescription: 1000,
} as const;
export interface NormalizedActionLinkPatch {
  readonly add: readonly {
    readonly actionId: string;
    readonly name: string;
    readonly category: string | null;
    readonly bodyRegion: string | null;
    readonly promptDescription: string | null;
  }[];
  readonly remove: readonly string[];
}
function invalid(reason: string): HairuiboError {
  return new HairuiboError(
    CHARACTER_ERROR_CODES.CHARACTER_ACTION_LINK_INVALID,
    `动作联动不符合要求：${reason}`,
  );
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function required(value: unknown, label: string, limit: number): string {
  if (typeof value !== 'string' || value.trim() === '') throw invalid(`缺少${label}`);
  const text = value.trim();
  if (Array.from(text).length > limit) throw invalid(`${label}最多 ${limit} 个字符`);
  return text;
}
function optional(value: unknown, label: string, limit: number): string | null {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') throw invalid(`${label}必须是文字`);
  const text = value.trim();
  if (text === '') return null;
  if (Array.from(text).length > limit) throw invalid(`${label}最多 ${limit} 个字符`);
  return text;
}
export function normalizeActionLinkPatch(raw: unknown): NormalizedActionLinkPatch {
  if (!isRecord(raw)) throw invalid('必须是对象');
  const unknown = Object.keys(raw).filter((key) => key !== 'add' && key !== 'remove');
  if (unknown.length > 0) throw invalid('包含不支持的字段');
  const add: NormalizedActionLinkPatch['add'][number][] = [];
  if (raw['add'] !== undefined) {
    if (!Array.isArray(raw['add'])) throw invalid('add 必须是列表');
    for (const item of raw['add'] as unknown[]) {
      if (!isRecord(item)) throw invalid('动作必须是对象');
      add.push({
        actionId: required(item['actionId'], '动作编号', LIMITS.actionId),
        name: required(item['name'], '动作名称', LIMITS.name),
        category: optional(item['category'], '大类', LIMITS.category),
        bodyRegion: optional(item['bodyRegion'], '部位', LIMITS.bodyRegion),
        promptDescription: optional(item['promptDescription'], '描述', LIMITS.promptDescription),
      });
    }
  }
  const remove: string[] = [];
  if (raw['remove'] !== undefined) {
    if (!Array.isArray(raw['remove'])) throw invalid('remove 必须是列表');
    for (const id of raw['remove'] as unknown[]) remove.push(required(id, '联动编号', 100));
  }
  return { add, remove };
}
export class CharacterActionLinkRepository {
  constructor(private readonly db: Database.Database) {}
  private mapRow(row: Record<string, unknown>): CharacterActionLink {
    return {
      id: row['id'] as string,
      stateId: row['state_id'] as string,
      actionId: row['action_id'] as string,
      name: row['action_name'] as string,
      category: (row['category'] as string | null) ?? null,
      bodyRegion: (row['body_region'] as string | null) ?? null,
      promptDescription: (row['prompt_description'] as string | null) ?? null,
      createdAt: row['created_at'] as string,
    };
  }
  list(stateId: string): readonly CharacterActionLink[] | null {
    const rows = this.db
      .prepare('SELECT * FROM t_char_action_link WHERE state_id = ? ORDER BY created_at, rowid')
      .all(stateId) as Record<string, unknown>[];
    if (rows.length === 0) return null;
    return rows.map((row) => this.mapRow(row));
  }
  listMapByProject(projectId: string): Map<string, CharacterActionLink[]> {
    const rows = this.db
      .prepare('SELECT * FROM t_char_action_link WHERE project_id = ? ORDER BY created_at, rowid')
      .all(projectId) as Record<string, unknown>[];
    const result = new Map<string, CharacterActionLink[]>();
    for (const row of rows) {
      const item = this.mapRow(row);
      let list = result.get(item.stateId);
      if (!list) {
        list = [];
        result.set(item.stateId, list);
      }
      list.push(item);
    }
    return result;
  }
  apply(projectId: string, stateId: string, patch: NormalizedActionLinkPatch): void {
    const now = nowIso();
    const insert = this.db.prepare(
      `INSERT OR IGNORE INTO t_char_action_link
        (id, project_id, state_id, action_id, action_name, category, body_region, prompt_description, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const item of patch.add) {
      insert.run(
        generateUuid(),
        projectId,
        stateId,
        item.actionId,
        item.name,
        item.category,
        item.bodyRegion,
        item.promptDescription,
        now,
      );
    }
    const remove = this.db.prepare('DELETE FROM t_char_action_link WHERE id = ? AND state_id = ?');
    for (const id of patch.remove) remove.run(id, stateId);
  }
  copy(sourceStateId: string, newStateId: string, newProjectId: string): void {
    const links = this.list(sourceStateId);
    if (!links) return;
    this.apply(newProjectId, newStateId, {
      add: links.map((link) => ({
        actionId: link.actionId,
        name: link.name,
        category: link.category,
        bodyRegion: link.bodyRegion,
        promptDescription: link.promptDescription,
      })),
      remove: [],
    });
  }
}
export type { CharacterActionLinkInput };
