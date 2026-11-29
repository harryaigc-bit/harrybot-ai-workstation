/**
 * Library Catalog Service — Pre-M14 G-07
 *
 * Organises the Global Database into the ten approved professional libraries:
 * a category tree of at most three levels per library, and entries that point at one category.
 *
 * - The six libraries without an M08 domain model (镜头 / 光影 / 服装 / 道具 / 声音 / 俗语) get
 *   validated professional entries here; only the fields declared in library-definitions are
 *   accepted, with bounded sizes. Nothing is pre-filled with knowledge content.
 * - The four dedicated libraries (动作 / 表情 / 场景 / 对话) keep their M08 domain models; this
 *   service only lets their entries be placed in the tree.
 * - Entries are stored in the existing `t_database_entry` (+ tags, versions, source identity) so
 *   the existing Global → Project binding / copy (project-local snapshots, explicit sync) is how a
 *   work uses an entry. Global changes never silently rewrite a Project.
 * - OFFICIAL / built-in entries and SYSTEM categories are protected from user edits.
 */

import type Database from 'better-sqlite3';
import { DATABASE_ENTRY_ERROR_CODES, HairuiboError } from '@hairuibo/error-codes';
import { generateUuid, nowIso } from '@hairuibo/database';
import { DatabaseEntryRepository } from './database-entry-repository';
import { DatabaseEntryTagRepository } from './database-entry-tag-repository';
import {
  LIBRARY_DEFINITIONS,
  LIBRARY_LIMITS,
  getLibraryDefinition,
  libraryOfEntryType,
  type LibraryDefinition,
  type LibraryKey,
} from './library-definitions';

const E = DATABASE_ENTRY_ERROR_CODES;

// ---- Public types -------------------------------------------------------------------------------

export interface LibraryOverview {
  readonly key: LibraryKey;
  readonly nameZh: string;
  readonly kind: 'DEDICATED' | 'GENERIC';
  readonly hasWorkGroups: boolean;
  readonly categoryCount: number;
  readonly entryCount: number;
}

export interface LibraryCategoryNode {
  readonly id: string;
  readonly libraryKey: LibraryKey;
  readonly parentId: string | null;
  readonly depth: number;
  readonly name: string;
  readonly origin: 'SYSTEM' | 'USER';
  readonly sortOrder: number;
  /** Entries directly in this category. */
  readonly entryCount: number;
  /** Entries in this category and everything below it. */
  readonly totalEntryCount: number;
  readonly children: readonly LibraryCategoryNode[];
}

export interface LibraryTag {
  readonly namespace: string;
  readonly tag: string;
}

export interface LibraryEntrySummary {
  readonly id: string;
  readonly libraryKey: LibraryKey;
  readonly entryType: string;
  readonly categoryId: string | null;
  readonly name: string;
  readonly description: string | null;
  readonly sourceIdentity: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface LibraryRefView {
  readonly id: string;
  readonly name: string | null;
  /** The referenced entry was deleted (or is not of the expected kind any more). */
  readonly missing: boolean;
}

export interface LibraryEntryDetail extends LibraryEntrySummary {
  readonly categoryPath: readonly string[];
  /** Generic libraries: the validated professional fields. Dedicated libraries: {}. */
  readonly fields: Readonly<Record<string, unknown>>;
  readonly tags: readonly LibraryTag[];
  readonly expressionRefs: readonly LibraryRefView[];
  readonly actionRefs: readonly LibraryRefView[];
}

export interface LibraryEntryListQuery {
  readonly libraryKey: string;
  readonly categoryId?: string;
  readonly includeDescendants?: boolean;
  readonly query?: string;
  /** Leave out the system's own (OFFICIAL) entries: only what the user made. */
  readonly excludeOfficial?: boolean;
  readonly tag?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface CreateLibraryEntryInput {
  readonly libraryKey: string;
  readonly categoryId?: string | null;
  readonly name: string;
  readonly description?: string | null;
  readonly fields?: unknown;
  readonly tags?: readonly { namespace?: string; tag: string }[];
}

export interface UpdateLibraryEntryInput {
  readonly name?: string;
  readonly description?: string | null;
  readonly fields?: unknown;
  readonly tags?: readonly { namespace?: string; tag: string }[];
  readonly categoryId?: string | null;
}

// ---- Errors ------------------------------------------------------------------------------------------

const fail = (
  code: (typeof E)[keyof typeof E],
  message: string,
  context?: Record<string, unknown>,
): HairuiboError => new HairuiboError(code, message, context);

function cleanName(
  value: unknown,
  label: string,
  max: number,
  code: (typeof E)[keyof typeof E],
): string {
  if (typeof value !== 'string') throw fail(code, `${label}必须是文字`);
  const name = value.trim();
  if (name.length === 0) throw fail(code, `${label}不能为空`);
  if (name.length > max) throw fail(code, `${label}不能超过 ${max} 个字符`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) throw fail(code, `${label}包含不允许的字符`);
  return name;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

type CategoryRow = {
  id: string;
  library_key: LibraryKey;
  parent_id: string | null;
  depth: number;
  name: string;
  origin: 'SYSTEM' | 'USER';
  sort_order: number;
};

// ---- Service -------------------------------------------------------------------------------------------

export class LibraryCatalogService {
  private readonly entries: DatabaseEntryRepository;
  private readonly tags: DatabaseEntryTagRepository;

  constructor(private readonly db: Database.Database) {
    this.entries = new DatabaseEntryRepository(db);
    this.tags = new DatabaseEntryTagRepository(db);
  }

  // ---- Libraries ----

  requireLibrary(key: string): LibraryDefinition {
    const definition = getLibraryDefinition(key);
    if (definition === undefined)
      throw fail(E.LIBRARY_NOT_FOUND, '专业库不存在', { libraryKey: key });
    return definition;
  }

  overview(): LibraryOverview[] {
    return LIBRARY_DEFINITIONS.map((definition) => {
      const categoryCount = (
        this.db
          .prepare('SELECT COUNT(*) AS n FROM t_library_category WHERE library_key = ?')
          .get(definition.key) as { n: number }
      ).n;
      const marks = definition.entryTypes.map(() => '?').join(', ');
      const entryCount = (
        this.db
          .prepare(
            `SELECT COUNT(*) AS n FROM t_database_entry WHERE deleted_at IS NULL AND entry_type IN (${marks})`,
          )
          .get(...definition.entryTypes) as { n: number }
      ).n;
      return {
        key: definition.key,
        nameZh: definition.nameZh,
        kind: definition.kind,
        hasWorkGroups: definition.hasWorkGroups,
        categoryCount,
        entryCount,
      };
    });
  }

  // ---- Categories ----

  private categoryRows(libraryKey: string): CategoryRow[] {
    return this.db
      .prepare(
        'SELECT id, library_key, parent_id, depth, name, origin, sort_order FROM t_library_category WHERE library_key = ? ORDER BY depth ASC, sort_order ASC, rowid ASC',
      )
      .all(libraryKey) as CategoryRow[];
  }

  private requireCategory(categoryId: string): CategoryRow {
    const row = this.db
      .prepare(
        'SELECT id, library_key, parent_id, depth, name, origin, sort_order FROM t_library_category WHERE id = ?',
      )
      .get(categoryId) as CategoryRow | undefined;
    if (row === undefined) {
      throw fail(E.LIBRARY_CATEGORY_NOT_FOUND, '分类不存在', { categoryId });
    }
    return row;
  }

  private entryCountByCategory(libraryKey: string): Map<string, number> {
    const rows = this.db
      .prepare(
        `SELECT library_category_id AS id, COUNT(*) AS n FROM t_database_entry
         WHERE deleted_at IS NULL AND library_category_id IN (SELECT id FROM t_library_category WHERE library_key = ?)
         GROUP BY library_category_id`,
      )
      .all(libraryKey) as { id: string; n: number }[];
    return new Map(rows.map((r) => [r.id, r.n]));
  }

  categoryTree(libraryKey: string): LibraryCategoryNode[] {
    this.requireLibrary(libraryKey);
    const rows = this.categoryRows(libraryKey);
    const counts = this.entryCountByCategory(libraryKey);
    const build = (parentId: string | null): LibraryCategoryNode[] =>
      rows
        .filter((r) => r.parent_id === parentId)
        .map((r) => {
          const children = build(r.id);
          const entryCount = counts.get(r.id) ?? 0;
          return {
            id: r.id,
            libraryKey: r.library_key,
            parentId: r.parent_id,
            depth: r.depth,
            name: r.name,
            origin: r.origin,
            sortOrder: r.sort_order,
            entryCount,
            totalEntryCount: entryCount + children.reduce((sum, c) => sum + c.totalEntryCount, 0),
            children,
          };
        });
    return build(null);
  }

  private assertSiblingNameFree(
    libraryKey: string,
    parentId: string | null,
    name: string,
    exceptId?: string,
  ): void {
    const row = (
      parentId === null
        ? this.db
            .prepare(
              'SELECT id FROM t_library_category WHERE library_key = ? AND parent_id IS NULL AND name = ?',
            )
            .get(libraryKey, name)
        : this.db
            .prepare('SELECT id FROM t_library_category WHERE parent_id = ? AND name = ?')
            .get(parentId, name)
    ) as { id: string } | undefined;
    if (row !== undefined && row.id !== exceptId) {
      throw fail(E.LIBRARY_CATEGORY_ALREADY_EXISTS, '同一层级下已存在同名分类', { name });
    }
  }

  createCategory(input: {
    libraryKey: string;
    parentId?: string | null;
    name: string;
  }): LibraryCategoryNode {
    this.requireLibrary(input.libraryKey);
    const name = cleanName(
      input.name,
      '分类名称',
      LIBRARY_LIMITS.CATEGORY_NAME_MAX,
      E.LIBRARY_CATEGORY_INVALID,
    );
    let depth = 1;
    let parentId: string | null = null;
    if (input.parentId !== undefined && input.parentId !== null) {
      const parent = this.requireCategory(input.parentId);
      if (parent.library_key !== input.libraryKey) {
        throw fail(E.LIBRARY_CATEGORY_INVALID, '父分类不属于该专业库');
      }
      depth = parent.depth + 1;
      parentId = parent.id;
    }
    if (depth > LIBRARY_LIMITS.CATEGORY_MAX_DEPTH) {
      throw fail(E.LIBRARY_CATEGORY_DEPTH_EXCEEDED, '分类最多三级', { depth });
    }
    this.assertSiblingNameFree(input.libraryKey, parentId, name);
    const id = generateUuid();
    const now = nowIso();
    const order = (
      this.db
        .prepare(
          parentId === null
            ? 'SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM t_library_category WHERE library_key = ? AND parent_id IS NULL'
            : 'SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM t_library_category WHERE library_key = ? AND parent_id = ?',
        )
        .get(...(parentId === null ? [input.libraryKey] : [input.libraryKey, parentId])) as {
        n: number;
      }
    ).n;
    this.db
      .prepare(
        `INSERT INTO t_library_category (id, library_key, parent_id, depth, name, origin, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'USER', ?, ?, ?)`,
      )
      .run(id, input.libraryKey, parentId, depth, name, order, now, now);
    return this.nodeOf(id);
  }

  private nodeOf(categoryId: string): LibraryCategoryNode {
    const row = this.requireCategory(categoryId);
    const find = (nodes: readonly LibraryCategoryNode[]): LibraryCategoryNode | undefined => {
      for (const node of nodes) {
        if (node.id === categoryId) return node;
        const hit = find(node.children);
        if (hit) return hit;
      }
      return undefined;
    };
    const node = find(this.categoryTree(row.library_key));
    if (node === undefined) throw fail(E.LIBRARY_CATEGORY_NOT_FOUND, '分类不存在', { categoryId });
    return node;
  }

  renameCategory(categoryId: string, nameInput: string): LibraryCategoryNode {
    const row = this.requireCategory(categoryId);
    if (row.origin === 'SYSTEM') {
      throw fail(E.LIBRARY_CATEGORY_PROTECTED, '系统分类不能重命名', { categoryId });
    }
    const name = cleanName(
      nameInput,
      '分类名称',
      LIBRARY_LIMITS.CATEGORY_NAME_MAX,
      E.LIBRARY_CATEGORY_INVALID,
    );
    this.assertSiblingNameFree(row.library_key, row.parent_id, name, row.id);
    this.db
      .prepare('UPDATE t_library_category SET name = ?, updated_at = ? WHERE id = ?')
      .run(name, nowIso(), categoryId);
    return this.nodeOf(categoryId);
  }

  moveCategory(categoryId: string, newParentId: string | null): LibraryCategoryNode {
    const row = this.requireCategory(categoryId);
    if (row.origin === 'SYSTEM') {
      throw fail(E.LIBRARY_CATEGORY_PROTECTED, '系统分类不能移动', { categoryId });
    }
    const rows = this.categoryRows(row.library_key);
    const childrenOf = (id: string): CategoryRow[] => rows.filter((r) => r.parent_id === id);
    const subtree: CategoryRow[] = [];
    const walk = (node: CategoryRow): void => {
      subtree.push(node);
      for (const child of childrenOf(node.id)) walk(child);
    };
    walk(row);
    let newDepth = 1;
    if (newParentId !== null) {
      const parent = this.requireCategory(newParentId);
      if (parent.library_key !== row.library_key) {
        throw fail(E.LIBRARY_CATEGORY_INVALID, '不能移动到其他专业库');
      }
      if (subtree.some((n) => n.id === parent.id)) {
        throw fail(E.LIBRARY_CATEGORY_INVALID, '不能移动到自己的子分类下');
      }
      newDepth = parent.depth + 1;
    }
    const shift = newDepth - row.depth;
    const deepest = Math.max(...subtree.map((n) => n.depth)) + shift;
    if (deepest > LIBRARY_LIMITS.CATEGORY_MAX_DEPTH) {
      throw fail(E.LIBRARY_CATEGORY_DEPTH_EXCEEDED, '移动后分类将超过三级', { depth: deepest });
    }
    this.assertSiblingNameFree(row.library_key, newParentId, row.name, row.id);
    const now = nowIso();
    this.db.transaction(() => {
      // parent and depth change together (the table CHECK ties them), then the descendants.
      this.db
        .prepare(
          'UPDATE t_library_category SET parent_id = ?, depth = ?, updated_at = ? WHERE id = ?',
        )
        .run(newParentId, newDepth, now, categoryId);
      for (const node of subtree) {
        if (node.id === categoryId) continue;
        this.db
          .prepare('UPDATE t_library_category SET depth = ? WHERE id = ?')
          .run(node.depth + shift, node.id);
      }
    })();
    return this.nodeOf(categoryId);
  }

  deleteCategory(categoryId: string): void {
    const row = this.requireCategory(categoryId);
    if (row.origin === 'SYSTEM') {
      throw fail(E.LIBRARY_CATEGORY_PROTECTED, '系统分类不能删除', { categoryId });
    }
    const children = (
      this.db
        .prepare('SELECT COUNT(*) AS n FROM t_library_category WHERE parent_id = ?')
        .get(categoryId) as {
        n: number;
      }
    ).n;
    const entries = (
      this.db
        .prepare(
          'SELECT COUNT(*) AS n FROM t_database_entry WHERE library_category_id = ? AND deleted_at IS NULL',
        )
        .get(categoryId) as { n: number }
    ).n;
    if (children > 0 || entries > 0) {
      throw fail(E.LIBRARY_CATEGORY_NOT_EMPTY, '分类下仍有子分类或条目，不能删除', {
        children,
        entries,
      });
    }
    this.db.prepare('DELETE FROM t_library_category WHERE id = ?').run(categoryId);
  }

  // ---- Entries ----

  private descendantIds(categoryId: string): string[] {
    const out = [categoryId];
    for (let i = 0; i < out.length; i += 1) {
      const kids = this.db
        .prepare('SELECT id FROM t_library_category WHERE parent_id = ?')
        .all(out[i]) as { id: string }[];
      out.push(...kids.map((k) => k.id));
    }
    return out;
  }

  private summaryOf(row: Record<string, unknown>): LibraryEntrySummary {
    const entryType = (row['entry_type'] as string | null) ?? (row['category'] as string);
    const definition = libraryOfEntryType(entryType);
    return {
      id: row['id'] as string,
      libraryKey: definition?.key ?? 'ACTION',
      entryType,
      categoryId: (row['library_category_id'] as string | null) ?? null,
      name: row['name'] as string,
      description: (row['description'] as string | null) ?? null,
      sourceIdentity: row['source_identity'] as string,
      createdAt: row['created_at'] as string,
      updatedAt: row['updated_at'] as string,
    };
  }

  listEntries(query: LibraryEntryListQuery): { entries: LibraryEntrySummary[]; total: number } {
    const definition = this.requireLibrary(query.libraryKey);
    const conditions = [
      'e.deleted_at IS NULL',
      `COALESCE(e.entry_type, e.category) IN (${definition.entryTypes.map(() => '?').join(', ')})`,
    ];
    const params: unknown[] = [...definition.entryTypes];
    if (query.categoryId !== undefined) {
      const category = this.requireCategory(query.categoryId);
      if (category.library_key !== definition.key) {
        throw fail(E.LIBRARY_CATEGORY_INVALID, '分类不属于该专业库');
      }
      const ids =
        query.includeDescendants === false ? [category.id] : this.descendantIds(category.id);
      conditions.push(`e.library_category_id IN (${ids.map(() => '?').join(', ')})`);
      params.push(...ids);
    }
    if (query.excludeOfficial === true) conditions.push("e.source_identity <> 'OFFICIAL'");
    if (query.query !== undefined && query.query.trim().length > 0) {
      const like = `%${query.query.trim().replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
      conditions.push("(e.name LIKE ? ESCAPE '\\' OR e.description LIKE ? ESCAPE '\\')");
      params.push(like, like);
    }
    if (query.tag !== undefined && query.tag.length > 0) {
      conditions.push(
        'EXISTS (SELECT 1 FROM t_database_entry_tag t WHERE t.entry_id = e.id AND t.tag = ?)',
      );
      params.push(query.tag);
    }
    const where = conditions.join(' AND ');
    const limit = Math.min(Math.max(query.limit ?? 50, 1), LIBRARY_LIMITS.LIST_PAGE_MAX);
    const offset = Math.max(query.offset ?? 0, 0);
    const total = (
      this.db
        .prepare(`SELECT COUNT(*) AS n FROM t_database_entry e WHERE ${where}`)
        .get(...params) as {
        n: number;
      }
    ).n;
    const rows = this.db
      .prepare(
        `SELECT e.* FROM t_database_entry e WHERE ${where} ORDER BY e.sort_order ASC, e.name ASC, e.rowid ASC LIMIT ? OFFSET ?`,
      )
      .all(...params, limit, offset) as Record<string, unknown>[];
    return { entries: rows.map((row) => this.summaryOf(row)), total };
  }

  private requireEntryRow(entryId: string): Record<string, unknown> {
    const row = this.db
      .prepare('SELECT * FROM t_database_entry WHERE id = ? AND deleted_at IS NULL')
      .get(entryId) as Record<string, unknown> | undefined;
    if (row === undefined) throw fail(E.LIBRARY_ENTRY_NOT_FOUND, '条目不存在', { entryId });
    return row;
  }

  private categoryPath(categoryId: string | null): string[] {
    const path: string[] = [];
    let current = categoryId;
    while (current !== null) {
      const row = this.db
        .prepare('SELECT name, parent_id FROM t_library_category WHERE id = ?')
        .get(current) as { name: string; parent_id: string | null } | undefined;
      if (row === undefined) break;
      path.unshift(row.name);
      current = row.parent_id;
    }
    return path;
  }

  private refView(id: string, entryType: string): LibraryRefView {
    const row = this.db
      .prepare(
        'SELECT name FROM t_database_entry WHERE id = ? AND deleted_at IS NULL AND COALESCE(entry_type, category) = ?',
      )
      .get(id, entryType) as { name: string } | undefined;
    return { id, name: row?.name ?? null, missing: row === undefined };
  }

  getEntry(entryId: string): LibraryEntryDetail {
    const row = this.requireEntryRow(entryId);
    const summary = this.summaryOf(row);
    const definition = libraryOfEntryType(summary.entryType);
    if (definition === undefined) {
      throw fail(E.LIBRARY_ENTRY_NOT_FOUND, '该条目不属于任何专业库', { entryId });
    }
    let fields: Record<string, unknown> = {};
    const content = row['content_json'] as string | null;
    if (definition.kind === 'GENERIC' && content !== null) {
      try {
        const parsed: unknown = JSON.parse(content);
        if (isRecord(parsed) && isRecord(parsed['fields'])) fields = parsed['fields'];
      } catch {
        fields = {};
      }
    }
    const idsOf = (key: string): string[] =>
      Array.isArray(fields[key])
        ? (fields[key] as unknown[]).filter((v): v is string => typeof v === 'string')
        : [];
    return {
      ...summary,
      libraryKey: definition.key,
      categoryPath: this.categoryPath(summary.categoryId),
      fields,
      tags: this.tags.findByEntryId(entryId).map((t) => ({ namespace: t.namespace, tag: t.tag })),
      expressionRefs: idsOf('expressionRefs').map((id) => this.refView(id, 'EXPRESSION')),
      actionRefs: idsOf('actionRefs').map((id) => this.refView(id, 'ACTION')),
    };
  }

  // ---- Field validation (generic libraries) ----

  private cleanFields(definition: LibraryDefinition, value: unknown): Record<string, unknown> {
    const invalid = (message: string, field?: string): HairuiboError =>
      fail(E.LIBRARY_ENTRY_INVALID, message, field ? { field } : undefined);
    if (value === undefined || value === null) return {};
    if (!isRecord(value)) throw invalid('专业字段必须是对象', 'fields');
    const allowed = new Map(definition.fields.map((f) => [f.key, f]));
    const out: Record<string, unknown> = {};
    for (const [key, raw] of Object.entries(value)) {
      const field = allowed.get(key);
      if (field === undefined) throw invalid(`不支持的专业字段：${key.slice(0, 40)}`, key);
      switch (field.kind) {
        case 'text': {
          if (typeof raw !== 'string') throw invalid(`${field.label}必须是文字`, key);
          if (raw.length > LIBRARY_LIMITS.TEXT_FIELD_MAX) {
            throw invalid(`${field.label}不能超过 ${LIBRARY_LIMITS.TEXT_FIELD_MAX} 个字符`, key);
          }
          out[key] = raw;
          break;
        }
        case 'textList': {
          if (!Array.isArray(raw) || raw.length > LIBRARY_LIMITS.LIST_MAX_ITEMS) {
            throw invalid(`${field.label}最多 ${LIBRARY_LIMITS.LIST_MAX_ITEMS} 项`, key);
          }
          out[key] = raw.map((item) => {
            if (
              typeof item !== 'string' ||
              item.trim().length === 0 ||
              item.length > LIBRARY_LIMITS.LIST_ITEM_MAX
            ) {
              throw invalid(
                `${field.label}的每一项必须是 1 到 ${LIBRARY_LIMITS.LIST_ITEM_MAX} 个字符`,
                key,
              );
            }
            return item.trim();
          });
          break;
        }
        case 'parts': {
          if (!Array.isArray(raw) || raw.length > LIBRARY_LIMITS.PARTS_MAX) {
            throw invalid(`${field.label}最多 ${LIBRARY_LIMITS.PARTS_MAX} 件`, key);
          }
          out[key] = raw.map((item) => {
            if (
              !isRecord(item) ||
              typeof item['name'] !== 'string' ||
              item['name'].trim().length === 0
            ) {
              throw invalid(`${field.label}的每一件需要名称`, key);
            }
            const note = item['note'];
            if (note !== undefined && (typeof note !== 'string' || note.length > 200)) {
              throw invalid(`${field.label}的备注不能超过 200 个字符`, key);
            }
            for (const extra of Object.keys(item)) {
              if (extra !== 'name' && extra !== 'note')
                throw invalid(`${field.label}包含不支持的字段`, key);
            }
            return {
              name: item['name'].trim().slice(0, LIBRARY_LIMITS.CATEGORY_NAME_MAX),
              ...(note !== undefined ? { note } : {}),
            };
          });
          break;
        }
        case 'expressionRefs':
        case 'actionRefs': {
          const entryType = field.kind === 'expressionRefs' ? 'EXPRESSION' : 'ACTION';
          if (!Array.isArray(raw) || raw.length > LIBRARY_LIMITS.REFS_MAX) {
            throw invalid(`${field.label}最多 ${LIBRARY_LIMITS.REFS_MAX} 项`, key);
          }
          const seen = new Set<string>();
          for (const item of raw) {
            if (typeof item !== 'string' || item.length === 0 || item.length > 64) {
              throw invalid(`${field.label}必须是条目标识`, key);
            }
            if (seen.has(item)) throw invalid(`${field.label}不能重复`, key);
            seen.add(item);
            if (this.refView(item, entryType).missing) {
              throw fail(
                E.LIBRARY_ENTRY_REF_INVALID,
                `${field.label}中包含不存在或类型不符的条目`,
                {
                  field: key,
                },
              );
            }
          }
          out[key] = [...seen];
          break;
        }
      }
    }
    return out;
  }

  private cleanTags(tags: unknown): { namespace: string; tag: string }[] {
    if (tags === undefined) return [];
    const invalid = (message: string): HairuiboError =>
      fail(E.LIBRARY_ENTRY_INVALID, message, { field: 'tags' });
    if (!Array.isArray(tags) || tags.length > LIBRARY_LIMITS.TAGS_MAX) {
      throw invalid(`标签最多 ${LIBRARY_LIMITS.TAGS_MAX} 个`);
    }
    const seen = new Set<string>();
    return tags.map((item: unknown) => {
      if (!isRecord(item) || typeof item['tag'] !== 'string') throw invalid('标签格式不正确');
      const tag = item['tag'].trim();
      const namespace = item['namespace'] === undefined ? 'default' : item['namespace'];
      if (tag.length === 0 || tag.length > LIBRARY_LIMITS.TAG_MAX) {
        throw invalid(`标签必须是 1 到 ${LIBRARY_LIMITS.TAG_MAX} 个字符`);
      }
      if (typeof namespace !== 'string' || !/^[a-z][a-z_]{0,23}$/.test(namespace)) {
        throw invalid('标签分组无效');
      }
      const key = `${namespace}\u0000${tag}`;
      if (seen.has(key)) throw invalid('标签不能重复');
      seen.add(key);
      return { namespace, tag };
    });
  }

  private assertCategoryFor(
    definition: LibraryDefinition,
    categoryId: string | null | undefined,
  ): void {
    if (categoryId === undefined || categoryId === null) return;
    const category = this.requireCategory(categoryId);
    if (category.library_key !== definition.key) {
      throw fail(E.LIBRARY_CATEGORY_INVALID, '分类不属于该专业库');
    }
  }

  private assertEntryNameFree(
    definition: LibraryDefinition,
    categoryId: string | null,
    name: string,
    exceptId?: string,
  ): void {
    const marks = definition.entryTypes.map(() => '?').join(', ');
    const row = this.db
      .prepare(
        `SELECT id FROM t_database_entry WHERE deleted_at IS NULL AND name = ?
         AND COALESCE(entry_type, category) IN (${marks})
         AND ${categoryId === null ? 'library_category_id IS NULL' : 'library_category_id = ?'}`,
      )
      .get(name, ...definition.entryTypes, ...(categoryId === null ? [] : [categoryId])) as
      { id: string } | undefined;
    if (row !== undefined && row.id !== exceptId) {
      throw fail(E.LIBRARY_ENTRY_ALREADY_EXISTS, '该分类下已存在同名条目', { name });
    }
  }

  private assertEditable(row: Record<string, unknown>): void {
    if (row['source_identity'] === 'OFFICIAL' || Number(row['is_built_in']) === 1) {
      throw fail(E.LIBRARY_ENTRY_PROTECTED, '官方条目不能修改或删除', { entryId: row['id'] });
    }
  }

  createEntry(input: CreateLibraryEntryInput): LibraryEntryDetail {
    const definition = this.requireLibrary(input.libraryKey);
    if (definition.kind === 'DEDICATED') {
      throw fail(
        E.LIBRARY_ENTRY_DEDICATED,
        `${definition.nameZh}的条目请使用对应的专业编辑功能创建`,
        {
          libraryKey: definition.key,
        },
      );
    }
    const name = cleanName(
      input.name,
      '条目名称',
      LIBRARY_LIMITS.ENTRY_NAME_MAX,
      E.LIBRARY_ENTRY_INVALID,
    );
    const description = this.cleanDescription(input.description);
    const categoryId = input.categoryId ?? null;
    this.assertCategoryFor(definition, categoryId);
    const fields = this.cleanFields(definition, input.fields);
    const tags = this.cleanTags(input.tags);
    this.assertEntryNameFree(definition, categoryId, name);

    const entryType = definition.entryTypes[0] as string;
    return this.db.transaction(() => {
      const created = this.entries.create({
        entryType,
        category: entryType,
        name,
        ...(description !== null ? { description } : {}),
        contentJson: JSON.stringify({ schema: 1, fields }),
        sourceIdentity: 'USER_CREATED',
      });
      if (categoryId !== null) {
        this.db
          .prepare('UPDATE t_database_entry SET library_category_id = ? WHERE id = ?')
          .run(categoryId, created.id);
      }
      if (tags.length > 0) this.tags.replaceTagsForEntry(created.id, tags);
      return this.getEntry(created.id);
    })();
  }

  private cleanDescription(value: unknown): string | null {
    if (value === undefined || value === null) return null;
    if (typeof value !== 'string')
      throw fail(E.LIBRARY_ENTRY_INVALID, '简介必须是文字', { field: 'description' });
    const text = value.trim();
    if (text.length > LIBRARY_LIMITS.DESCRIPTION_MAX) {
      throw fail(E.LIBRARY_ENTRY_INVALID, `简介不能超过 ${LIBRARY_LIMITS.DESCRIPTION_MAX} 个字符`, {
        field: 'description',
      });
    }
    return text.length === 0 ? null : text;
  }

  updateEntry(entryId: string, input: UpdateLibraryEntryInput): LibraryEntryDetail {
    const row = this.requireEntryRow(entryId);
    this.assertEditable(row);
    const current = this.summaryOf(row);
    const definition = this.requireLibrary(libraryOfEntryType(current.entryType)?.key ?? '');
    if (
      definition.kind === 'DEDICATED' &&
      (input.fields !== undefined || input.tags !== undefined)
    ) {
      throw fail(
        E.LIBRARY_ENTRY_DEDICATED,
        `${definition.nameZh}的专业内容请使用对应的专业编辑功能修改`,
      );
    }
    const name =
      input.name !== undefined
        ? cleanName(input.name, '条目名称', LIBRARY_LIMITS.ENTRY_NAME_MAX, E.LIBRARY_ENTRY_INVALID)
        : current.name;
    const categoryId = input.categoryId !== undefined ? input.categoryId : current.categoryId;
    this.assertCategoryFor(definition, categoryId);
    if (name !== current.name || categoryId !== current.categoryId) {
      this.assertEntryNameFree(definition, categoryId, name, entryId);
    }
    const description =
      input.description !== undefined
        ? this.cleanDescription(input.description)
        : current.description;
    const fields =
      input.fields !== undefined ? this.cleanFields(definition, input.fields) : undefined;
    const tags = input.tags !== undefined ? this.cleanTags(input.tags) : undefined;

    return this.db.transaction(() => {
      this.entries.update(entryId, {
        name,
        description,
        ...(fields !== undefined ? { contentJson: JSON.stringify({ schema: 1, fields }) } : {}),
      });
      this.db
        .prepare('UPDATE t_database_entry SET library_category_id = ? WHERE id = ?')
        .run(categoryId, entryId);
      if (tags !== undefined) this.tags.replaceTagsForEntry(entryId, tags);
      return this.getEntry(entryId);
    })();
  }

  /** Place any library entry (dedicated or generic) in a category of its own library. */
  setEntryCategory(entryId: string, categoryId: string | null): LibraryEntryDetail {
    const row = this.requireEntryRow(entryId);
    const current = this.summaryOf(row);
    const definition = libraryOfEntryType(current.entryType);
    if (definition === undefined) {
      throw fail(E.LIBRARY_ENTRY_NOT_FOUND, '该条目不属于任何专业库', { entryId });
    }
    this.assertCategoryFor(definition, categoryId);
    this.db
      .prepare('UPDATE t_database_entry SET library_category_id = ?, updated_at = ? WHERE id = ?')
      .run(categoryId, nowIso(), entryId);
    return this.getEntry(entryId);
  }

  deleteEntry(entryId: string): void {
    const row = this.requireEntryRow(entryId);
    this.assertEditable(row);
    const definition = libraryOfEntryType(this.summaryOf(row).entryType);
    if (definition?.kind === 'DEDICATED') {
      throw fail(
        E.LIBRARY_ENTRY_DEDICATED,
        `${definition.nameZh}的条目请使用对应的专业删除功能（含引用检查）`,
      );
    }
    this.entries.softDelete(entryId);
  }
}
