/**
 * Work Entry Service — M14 数据库 › 作品集.
 *
 * The entries a 作品 owns in the professional libraries of the 数据库 (表情库 作品集表情, 场景库 / 服装库 / … entries of one
 * work). The 作品 is the Story the 写作台, the 作品集 and the 角色库 share: a work folder created here IS that work
 * (`bindWork`), and a work created anywhere else is listed here — one registry, one container.
 *
 * Same-name rule (同名联动): a name is compared trimmed, with spaces collapsed, in NFKC form and without case. A work
 * with that name already in the Project is bound, never duplicated; only an unknown name creates a new (empty) work —
 * exactly what the 写作台 creates.
 */
import type Database from 'better-sqlite3';
import { generateUuid, nowIso } from '@hairuibo/database';
import { HairuiboError, STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { WorkLinkService, type WorkCategory, type WorkView } from './work-link-service';

export const WORK_ENTRY_LIBRARIES = [
  'ACTION',
  'EXPRESSION',
  'SCENE',
  'SHOT',
  'LIGHTING',
  'COSTUME',
  'PROP',
  'SOUND',
  'IDIOM',
  'DIALOGUE',
] as const;
export type WorkEntryLibrary = (typeof WORK_ENTRY_LIBRARIES)[number];

export const WORK_ENTRY_LIMITS = {
  NAME_MAX: 100,
  DESCRIPTION_MAX: 2000,
  FIELD_MAX: 4000,
  FIELD_COUNT_MAX: 24,
  FIELD_KEY_MAX: 40,
  CATEGORY_DEPTH_MAX: 3,
  CATEGORY_NAME_MAX: 120,
  TAG_COUNT_MAX: 12,
  TAG_MAX: 24,
  PAGE_MAX: 100,
} as const;

export interface WorkEntry {
  readonly id: string;
  readonly projectId: string;
  readonly workId: string;
  readonly libraryKey: WorkEntryLibrary;
  readonly categoryPath: readonly string[];
  readonly name: string;
  readonly description: string | null;
  readonly fields: Readonly<Record<string, string>>;
  readonly tags: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface WorkEntryInput {
  readonly categoryPath?: readonly string[];
  readonly name: string;
  readonly description?: string | null;
  readonly fields?: Readonly<Record<string, string>>;
  readonly tags?: readonly string[];
}

export interface WorkEntryListQuery {
  readonly projectId: string;
  readonly workId: string;
  readonly libraryKey: WorkEntryLibrary;
  /** Entries at this category path or below it. */
  readonly categoryPath?: readonly string[];
  readonly query?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface WorkEntryListResult {
  readonly entries: readonly WorkEntry[];
  readonly total: number;
  /** First-level categories of the work's entries in this library (before the category / keyword filter). */
  readonly categories: readonly { readonly name: string; readonly count: number }[];
  /** Entries of the work in this library without any category. */
  readonly uncategorized: number;
}

export interface BoundWork {
  readonly work: WorkView;
  /** false: an existing work with that name was bound; true: a new empty work was created. */
  readonly created: boolean;
}

interface Row {
  id: string;
  project_id: string;
  work_id: string;
  library_key: WorkEntryLibrary;
  category_path: string;
  name: string;
  description: string | null;
  fields_json: string;
  tags_json: string;
  created_at: string;
  updated_at: string;
}

const L = WORK_ENTRY_LIMITS;

const bad = (message: string, context?: Record<string, unknown>): HairuiboError =>
  new HairuiboError(STORY_ERROR_CODES.WORK_TITLE_INVALID, message, context);

/** The comparison form of a work name: NFKC, trimmed, one space between words, no case. */
export function normalizeWorkName(value: string): string {
  return value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
}

function parseArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((part): part is string => typeof part === 'string')
      : [];
  } catch {
    return [];
  }
}
function parseFields(value: string): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (pair): pair is [string, string] => typeof pair[1] === 'string',
      ),
    );
  } catch {
    return {};
  }
}

export class WorkEntryService {
  private readonly works: WorkLinkService;

  constructor(private readonly db: Database.Database) {
    this.works = new WorkLinkService(db);
  }

  // ------------------------------------------------------------------ the shared work registry

  /** Every work of the Project (the same list the 写作台, 作品集 and 角色库 read). */
  listWorks(projectId: string): WorkView[] {
    return this.works.list(projectId);
  }

  /** Same name → the existing work; unknown name → a new empty work (what the 写作台 creates). */
  bindWork(projectId: string, title: string, category?: WorkCategory): BoundWork {
    if (typeof title !== 'string') throw bad('作品名称不能为空，且不超过 200 个字');
    const wanted = normalizeWorkName(title);
    if (wanted === '') throw bad('作品名称不能为空，且不超过 200 个字');
    const existing = this.works
      .list(projectId)
      .find((work) => normalizeWorkName(work.title) === wanted);
    if (existing !== undefined) return { work: existing, created: false };
    return {
      work:
        category === undefined
          ? this.works.create(projectId, title)
          : this.works.createWithCategory(projectId, title, category),
      created: true,
    };
  }

  // ------------------------------------------------------------------ entries

  private requireWork(projectId: string, workId: string): WorkView {
    return this.works.get(projectId, workId);
  }

  private cleanPath(value: readonly string[] | undefined): string[] {
    const path = (value ?? []).map((part) => (typeof part === 'string' ? part.trim() : ''));
    if (
      path.length > L.CATEGORY_DEPTH_MAX ||
      path.some((part) => part === '' || part.length > L.CATEGORY_NAME_MAX)
    )
      throw bad('分类路径无效');
    return path;
  }

  private clean(input: WorkEntryInput): {
    path: string[];
    name: string;
    description: string | null;
    fields: Record<string, string>;
    tags: string[];
  } {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name === '' || [...name].length > L.NAME_MAX)
      throw bad(`条目名称为 1 到 ${L.NAME_MAX} 个字符`);
    let description: string | null = null;
    if (input.description !== undefined && input.description !== null) {
      if (typeof input.description !== 'string') throw bad('简介必须是文字');
      const text = input.description.trim();
      if (text.length > L.DESCRIPTION_MAX) throw bad(`简介不能超过 ${L.DESCRIPTION_MAX} 个字符`);
      description = text === '' ? null : text;
    }
    const fields: Record<string, string> = {};
    const entries = Object.entries(input.fields ?? {});
    if (entries.length > L.FIELD_COUNT_MAX) throw bad('字段太多');
    for (const [key, value] of entries) {
      if (!/^[A-Za-z][A-Za-z0-9]{0,39}$/u.test(key)) throw bad('字段名无效', { key });
      if (typeof value !== 'string' || value.length > L.FIELD_MAX)
        throw bad(`字段内容不能超过 ${L.FIELD_MAX} 个字符`, { key });
      if (value.trim() !== '') fields[key] = value;
    }
    const tags = [
      ...new Set((input.tags ?? []).map((tag) => (typeof tag === 'string' ? tag.trim() : ''))),
    ].filter((tag) => tag !== '');
    if (tags.length > L.TAG_COUNT_MAX || tags.some((tag) => [...tag].length > L.TAG_MAX))
      throw bad('标签无效');
    return { path: this.cleanPath(input.categoryPath), name, description, fields, tags };
  }

  private toEntry(row: Row): WorkEntry {
    return {
      id: row.id,
      projectId: row.project_id,
      workId: row.work_id,
      libraryKey: row.library_key,
      categoryPath: parseArray(row.category_path),
      name: row.name,
      description: row.description,
      fields: parseFields(row.fields_json),
      tags: parseArray(row.tags_json),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private requireRow(projectId: string, entryId: string): Row {
    const row = this.db
      .prepare('SELECT * FROM t_work_entry WHERE id = ? AND project_id = ?')
      .get(entryId, projectId) as Row | undefined;
    if (row === undefined)
      throw new HairuiboError(STORY_ERROR_CODES.STORY_NOT_FOUND, '作品条目不存在', { entryId });
    return row;
  }

  private assertNameFree(
    row: { projectId: string; workId: string; libraryKey: string; path: string[]; name: string },
    exceptId?: string,
  ): void {
    const taken = this.db
      .prepare(
        'SELECT id FROM t_work_entry WHERE project_id = ? AND work_id = ? AND library_key = ? AND category_path = ? AND name = ?',
      )
      .get(row.projectId, row.workId, row.libraryKey, JSON.stringify(row.path), row.name) as
      { id: string } | undefined;
    if (taken !== undefined && taken.id !== exceptId)
      throw bad('这个作品的该分类下已存在同名条目', { name: row.name });
  }

  list(query: WorkEntryListQuery): WorkEntryListResult {
    this.requireWork(query.projectId, query.workId);
    const limit = Math.min(Math.max(query.limit ?? 48, 1), L.PAGE_MAX);
    const offset = Math.max(query.offset ?? 0, 0);
    const base = this.db
      .prepare(
        'SELECT * FROM t_work_entry WHERE project_id = ? AND work_id = ? AND library_key = ? ORDER BY created_at ASC, rowid ASC',
      )
      .all(query.projectId, query.workId, query.libraryKey) as Row[];
    const all = base.map((row) => this.toEntry(row));
    const counts = new Map<string, number>();
    let uncategorized = 0;
    for (const entry of all) {
      const first = entry.categoryPath[0];
      if (first === undefined) uncategorized += 1;
      else counts.set(first, (counts.get(first) ?? 0) + 1);
    }
    const path = query.categoryPath ?? [];
    const needle = query.query?.trim().toLowerCase() ?? '';
    const shown = all.filter(
      (entry) =>
        path.every((part, index) => entry.categoryPath[index] === part) &&
        (needle === '' ||
          `${entry.name} ${entry.description ?? ''} ${Object.values(entry.fields).join(' ')}`
            .toLowerCase()
            .includes(needle)),
    );
    return {
      entries: shown.slice(offset, offset + limit),
      total: shown.length,
      categories: [...counts].map(([name, count]) => ({ name, count })),
      uncategorized,
    };
  }

  /** Entries per work in one library (the numbers next to the works in the 数据库's left column). */
  counts(projectId: string, libraryKey: WorkEntryLibrary): Record<string, number> {
    const rows = this.db
      .prepare(
        'SELECT work_id, COUNT(*) AS n FROM t_work_entry WHERE project_id = ? AND library_key = ? GROUP BY work_id',
      )
      .all(projectId, libraryKey) as { work_id: string; n: number }[];
    return Object.fromEntries(rows.map((row) => [row.work_id, row.n]));
  }

  get(projectId: string, entryId: string): WorkEntry {
    return this.toEntry(this.requireRow(projectId, entryId));
  }

  create(
    projectId: string,
    workId: string,
    libraryKey: WorkEntryLibrary,
    input: WorkEntryInput,
  ): WorkEntry {
    this.requireWork(projectId, workId);
    if (!WORK_ENTRY_LIBRARIES.includes(libraryKey)) throw bad('未知的专业库');
    const clean = this.clean(input);
    this.assertNameFree({ projectId, workId, libraryKey, path: clean.path, name: clean.name });
    const id = generateUuid();
    const now = nowIso();
    this.db
      .prepare(
        `INSERT INTO t_work_entry (id, project_id, work_id, library_key, category_path, name, description, fields_json, tags_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        projectId,
        workId,
        libraryKey,
        JSON.stringify(clean.path),
        clean.name,
        clean.description,
        JSON.stringify(clean.fields),
        JSON.stringify(clean.tags),
        now,
        now,
      );
    return this.get(projectId, id);
  }

  update(projectId: string, entryId: string, input: WorkEntryInput): WorkEntry {
    const row = this.requireRow(projectId, entryId);
    const clean = this.clean(input);
    this.assertNameFree(
      {
        projectId,
        workId: row.work_id,
        libraryKey: row.library_key,
        path: clean.path,
        name: clean.name,
      },
      entryId,
    );
    this.db
      .prepare(
        `UPDATE t_work_entry SET category_path = ?, name = ?, description = ?, fields_json = ?, tags_json = ?, updated_at = ?
         WHERE id = ? AND project_id = ?`,
      )
      .run(
        JSON.stringify(clean.path),
        clean.name,
        clean.description,
        JSON.stringify(clean.fields),
        JSON.stringify(clean.tags),
        nowIso(),
        entryId,
        projectId,
      );
    return this.get(projectId, entryId);
  }

  delete(projectId: string, entryId: string): void {
    this.requireRow(projectId, entryId);
    this.db
      .prepare('DELETE FROM t_work_entry WHERE id = ? AND project_id = ?')
      .run(entryId, projectId);
  }
}
