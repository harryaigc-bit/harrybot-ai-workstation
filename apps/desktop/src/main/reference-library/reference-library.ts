/**
 * The reference library: a STRICTLY READ-ONLY reader of the delivered package (database.db + images/ + manifest.json).
 *
 * - The database is opened `readonly` with `query_only`: no statement of this module can change it, and nothing here
 *   creates, moves or deletes a file of the package.
 * - Rows are mapped by column name through the catalog; columns the package lacks are left out, columns the catalog does
 *   not know are shown as extra fields. Table and column names in SQL come only from the catalog (identifier-checked);
 *   every value is a bound parameter.
 * - Lists are paged and never carry the long-text columns (only a short extract); the detail fetches the whole entry.
 * - Pictures: thumbnail first, the full image as fallback; a remote address stays a link; a file that is not in the
 *   package is skipped without a trace.
 */
import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { V6_SCENE_WORLDS, type PromptReferenceProductionRules, type PromptScenePack } from '@hairuibo/prompt-engine';
import {
  REFERENCE_LIBRARY_IDS,
  REFERENCE_LIBRARY_PROTOCOL,
  type ReferenceFormatTrack,
  type ReferenceCategoryNode,
  type ReferenceDetailBlock,
  type ReferenceDetailField,
  type ReferenceDetailFrame,
  type ReferenceDetailImage,
  type ReferenceEntriesPage,
  type ReferenceEntryDetail,
  type ReferenceEntrySummary,
  type ReferenceFacet,
  type ReferenceFilterSelection,
  type ReferenceImage,
  type ReferenceLibraryDefinition,
  type ReferenceLibraryId,
  type ReferenceLibraryTree,
  type ReferenceLibraryVerification,
  type ReferenceListPage,
  type ReferenceSearchHit,
  type ReferenceSearchResult,
  type ReferenceTable,
  type ReferenceTableCheck,
  type ReferenceViewDefinition,
} from '@hairuibo/ipc-contracts';
import {
  FTS_REF_TO_TABLE,
  IDENTIFIER,
  LIBRARY_NAMES,
  PRODUCTION_RULE_FIELDS,
  TABLES,
  TABLE_BY_KEY,
  type FieldDefinition,
  type TableDefinition,
  type TextSpec,
} from './catalog';
import {
  ETIQUETTE_ACTION_CATEGORY,
  ETIQUETTE_IDIOM_CATEGORY,
  type EtiquetteEntry,
} from './etiquette-retrieval';
import { selectScenePacks } from './scene-packs';

export const DATABASE_FILE = 'database.db';
export const MANIFEST_FILE = 'manifest.json';
export const IMAGES_DIRECTORY = 'images';
export const SEARCH_TABLE = 'search_index';

export const MAX_PAGE_SIZE = 100;
const DEFAULT_PAGE_SIZE = 40;
const SNIPPET_CHARS = 160;
const SEARCH_RANK_LIMIT = 5000;
/** The tables whose presence says "this is the reference library", not the app's own database. */
const SIGNATURE_TABLES = ['actions', 'face_references', 'costumes', 'scenes'];

export class ReferenceLibraryError extends Error {
  constructor(
    readonly reason: 'missing' | 'invalid',
    message: string,
  ) {
    super(message);
    this.name = 'ReferenceLibraryError';
  }
}

export interface ReferenceManifest {
  package?: string;
  version?: string;
  schema_version?: string;
  released_at?: string;
  database?: { file?: string; bytes?: number; sha256?: string; integrity_check?: string };
  tables?: Record<string, number>;
  total_rows?: number;
  fts?: { table?: string; total_rows?: number; per_ref_table?: Record<string, number> };
}

type Row = Record<string, unknown>;

function inTrack(value: unknown, track: ReferenceFormatTrack | undefined): boolean {
  return track === undefined || value == null || value === 'universal' || value === track;
}

/** One entry's title parts, for matching a creative brief against the package (see titleParts). */
export interface TitleParts {
  readonly table: ReferenceTable;
  readonly id: number;
  readonly title: string;
  readonly parts: readonly string[];
  /** The title joins several columns (景别 · 运镜): all parts must be present. */
  readonly joined: boolean;
}

const text = (value: unknown): string | null => {
  if (value === null || value === undefined) return null;
  const result = typeof value === 'string' ? value : String(value);
  return result.trim() === '' ? null : result;
};

/** A package-relative image path that stays inside images/ (no absolute path, no drive, no `..`). */
export function safeImagePath(value: string): string | null {
  if (value.length === 0 || value.length > 500 || value.includes('\0')) return null;
  if (value.includes('\\') || value.startsWith('/') || /^[A-Za-z]:/.test(value)) return null;
  const segments = value.split('/');
  if (segments[0] !== IMAGES_DIRECTORY || segments.length < 2) return null;
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..'))
    return null;
  return value;
}

/** The URL the renderer loads a package image from (served read-only by the main process). */
export function imageUrl(path: string): string {
  return `${REFERENCE_LIBRARY_PROTOCOL}://library/${path.split('/').map(encodeURIComponent).join('/')}`;
}

const likePattern = (token: string): string => `%${token.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const ftsPhrase = (token: string): string => `"${token.replaceAll('"', '""')}"`;
const length = (value: string): number => Array.from(value).length;

function tokensOf(query: string): string[] {
  return query
    .split(/\s+/u)
    .map((token) => token.trim())
    .filter((token) => token !== '')
    .slice(0, 8);
}

function parseJson(value: unknown): unknown {
  const raw = text(value);
  if (raw === null) return null;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}
const isRecord = (value: unknown): value is Row =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const FRAME_STAGES = ['起始', '转折', '终点'];

const CATEGORY_COLUMNS = ['cat_primary', 'cat_secondary', 'cat_tertiary'] as const;

/** Rows of one package table that sit at one category path of one library. */
interface TaxonomyGroup {
  readonly library: ReferenceLibraryId;
  readonly path: readonly string[];
  /** null: a category the product seeds that the package has no rows for yet. */
  readonly table: ReferenceTable | null;
  readonly count: number;
  readonly order: number;
  /** false: the rows have a page of their own (the FACS units on 2D 资料) and are not part of the category tree. */
  readonly browsable: boolean;
}

/** Which rows a list is restricted to: a library and a category path inside it. */
interface Scope {
  readonly library: ReferenceLibraryId;
  readonly category: readonly string[];
}

const BREAKDOWN_FIELDS: readonly FieldDefinition[] = [
  { column: 'start_pose', label: '起始姿势', long: true },
  { column: 'end_pose', label: '结束姿势', long: true },
  { column: 'start_pose_signature', label: '起始姿势签名' },
  { column: 'end_pose_signature', label: '结束姿势签名' },
  { column: 'phase_setup', label: '起势', long: true },
  { column: 'phase_power', label: '发力', long: true },
  { column: 'phase_trajectory', label: '轨迹', long: true },
  { column: 'phase_impact', label: '落点', long: true },
  { column: 'phase_recovery', label: '收势', long: true },
  { column: 'body_description', label: '身体级总述', long: true },
  { column: 'prompt_full', label: '完整生成提示词', long: true },
  { column: 'prompt_full_en', label: '完整英文提示词', long: true },
  { column: 'direction', label: '主方向' },
  { column: 'facing', label: '身体朝向变化' },
  { column: 'weight_shift', label: '重心转移', long: true },
  { column: 'tempo_desc', label: '节奏描述', long: true },
  { column: 'duration_sec', label: '建议时长（秒）' },
  { column: 'speed_curve', label: '速度曲线' },
  { column: 'difficulty', label: '难度' },
  { column: 'requires_partner', label: '需要对手配合' },
  { column: 'requires_prop', label: '所需道具 / 器械' },
  { column: 'space_requirement', label: '空间需求' },
  { column: 'psychological_state', label: '心理状态', long: true },
  { column: 'emotion_intensity', label: '情绪强度（1–5）' },
  { column: 'facial_cue', label: '伴随面部线索', long: true },
  { column: 'film_source_title', label: '来源影片' },
  { column: 'film_source_scene', label: '来源场次', long: true },
  { column: 'film_source_timestamp', label: '片中时间段' },
  { column: 'breakdown_source', label: '拆解依据' },
  { column: 'note', label: '备注', long: true },
];

export interface ReferencePromptEnhancements {
  distilledPrompt?: { zh?: string; en?: string };
  directorFacs?: Record<string, unknown>;
  actingGuide?: string;
  distinctName?: string;
  incrementalStatePromptEn?: string;
  correctedNameZh?: string;
  canonicalCode?: string;
  errataNote?: string;
  phoneticFix?: string;
  productionRules?: PromptReferenceProductionRules;
}

export class ReferenceLibrary {
  private readonly db: Database.Database;
  private readonly tableColumns = new Map<string, Set<string>>();
  private groupCache: TaxonomyGroup[] | null = null;
  private facsCatalogCache: Record<string, unknown>[] | null = null;
  private scenePackCache: Row[] | null = null;
  private etiquetteCache: EtiquetteEntry[] | null = null;
  readonly manifest: ReferenceManifest | null;
  readonly searchAvailable: boolean;
  readonly imagesAvailable: boolean;
  /** size + mtime of database.db when it was opened: a replaced package is noticed by comparing it. */
  readonly signature: string;

  private constructor(
    readonly directory: string,
    db: Database.Database,
    manifest: ReferenceManifest | null,
    signature: string,
  ) {
    this.db = db;
    this.manifest = manifest;
    this.signature = signature;
    const names = (
      db.prepare("SELECT name FROM sqlite_master WHERE type IN ('table','view')").all() as {
        name: string;
      }[]
    ).map((row) => row.name);
    for (const name of names) {
      if (!IDENTIFIER.test(name)) continue;
      const columns = (db.prepare(`PRAGMA table_info(${name})`).all() as { name: string }[]).map(
        (column) => column.name,
      );
      this.tableColumns.set(name, new Set(columns));
    }
    this.searchAvailable = this.tableColumns.has(SEARCH_TABLE);
    this.imagesAvailable = existsSync(join(directory, IMAGES_DIRECTORY));
  }

  /** The file signature of a package directory (null when there is no database.db). */
  static signatureOf(directory: string): string | null {
    try {
      const stats = statSync(join(directory, DATABASE_FILE));
      return stats.isFile() ? `${stats.size}:${Math.round(stats.mtimeMs)}` : null;
    } catch {
      return null;
    }
  }

  static open(directory: string): ReferenceLibrary {
    const file = join(directory, DATABASE_FILE);
    const signature = ReferenceLibrary.signatureOf(directory);
    if (signature === null)
      throw new ReferenceLibraryError('missing', `在这个目录里没有找到 ${DATABASE_FILE}。`);
    let db: Database.Database;
    try {
      db = new Database(file, { readonly: true, fileMustExist: true });
    } catch {
      throw new ReferenceLibraryError('invalid', `${DATABASE_FILE} 无法以只读方式打开。`);
    }
    try {
      db.pragma('query_only = ON');
      const names = new Set(
        (
          db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as {
            name: string;
          }[]
        ).map((row) => row.name),
      );
      if (!SIGNATURE_TABLES.some((name) => names.has(name))) {
        throw new ReferenceLibraryError(
          'invalid',
          names.has('t_database_entry')
            ? `这个 ${DATABASE_FILE} 是应用自己的数据库，不是资料库数据包。`
            : `这个 ${DATABASE_FILE} 里没有资料库的表。`,
        );
      }
      return new ReferenceLibrary(directory, db, readManifest(directory), signature);
    } catch (error) {
      db.close();
      throw error;
    }
  }

  close(): void {
    if (this.db.open) this.db.close();
  }

  // ---------------------------------------------------------------- structure

  private columnsOf(table: string): Set<string> {
    return this.tableColumns.get(table) ?? new Set<string>();
  }
  private has(table: string, column: string): boolean {
    return this.columnsOf(table).has(column);
  }
  private present(table: string, columns: readonly string[]): string[] {
    return columns.filter((column) => IDENTIFIER.test(column) && this.has(table, column));
  }
  private tableExists(table: string): boolean {
    return this.tableColumns.has(table);
  }
  private countRows(table: string): number {
    if (!this.tableExists(table) || !IDENTIFIER.test(table)) return 0;
    return (this.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;
  }

  /** The package carries the ten-library taxonomy (lib_key / cat_* on its list tables, library_entries). */
  get hasTaxonomy(): boolean {
    return this.tableExists('library_entries') && this.has('actions', 'lib_key');
  }

  /**
   * Where every package row sits: library → category path → table, with row counts and the order of the product's
   * category tree. Without the taxonomy (a plain v1.9 package) each table is one category of its own library.
   */
  private taxonomyGroups(): TaxonomyGroup[] {
    if (this.groupCache !== null) return this.groupCache;
    const known = new Set<string>(REFERENCE_LIBRARY_IDS);
    const tableRank = new Map(TABLES.map((def, index) => [def.table as string, index]));
    const pathOf = (row: Row): string[] =>
      CATEGORY_COLUMNS.map((column) => text(row[column])).filter(
        (part): part is string => part !== null,
      );
    const groups: TaxonomyGroup[] = [];
    if (this.hasTaxonomy) {
      const order = new Map<string, number>();
      const pages = new Set<string>();
      if (this.tableExists('library_taxonomy')) {
        const seeds = this.db
          .prepare(
            `SELECT lib_key, cat_primary, cat_secondary, cat_tertiary, sort_order, row_count${
              this.has('library_taxonomy', 'browsable') ? ', browsable' : ', 1 AS browsable'
            } FROM library_taxonomy ORDER BY sort_order`,
          )
          .all() as Row[];
        for (const seed of seeds) {
          const library = String(seed['lib_key']);
          const path = pathOf(seed);
          order.set(`${library}|${path.join('/')}`, Number(seed['sort_order']));
          if (Number(seed['browsable']) === 0) pages.add(`${library}|${path[0] ?? ''}`);
          if (Number(seed['row_count']) === 0 && known.has(library))
            groups.push({
              library: library as ReferenceLibraryId,
              path,
              table: null,
              count: 0,
              order: Number(seed['sort_order']),
              browsable: Number(seed['browsable']) !== 0,
            });
        }
      }
      const rows = this.db
        .prepare(
          'SELECT lib_key, cat_primary, cat_secondary, cat_tertiary, source_table, COUNT(*) AS n FROM library_entries GROUP BY lib_key, cat_primary, cat_secondary, cat_tertiary, source_table',
        )
        .all() as Row[];
      for (const row of rows) {
        const library = String(row['lib_key']);
        const table = String(row['source_table']);
        if (!known.has(library) || !TABLE_BY_KEY.has(table as ReferenceTable)) continue;
        const path = pathOf(row);
        groups.push({
          library: library as ReferenceLibraryId,
          path,
          table: table as ReferenceTable,
          count: Number(row['n']),
          order: order.get(`${library}|${path.join('/')}`) ?? 100_000,
          browsable: !pages.has(`${library}|${path[0] ?? ''}`),
        });
      }
    } else {
      TABLES.forEach((def, index) =>
        groups.push({
          library: def.library,
          path: [def.label],
          table: def.table,
          count: this.countRows(def.table),
          order: index,
          browsable: true,
        }),
      );
    }
    // the product's own order first (library_taxonomy.sort_order); rows it does not list: bigger categories first
    groups.sort(
      (a, b) =>
        a.order - b.order ||
        b.count - a.count ||
        a.path.join('/').localeCompare(b.path.join('/'), 'zh') ||
        (tableRank.get(a.table ?? '') ?? 0) - (tableRank.get(b.table ?? '') ?? 0),
    );
    this.groupCache = groups;
    return groups;
  }

  /** The tables that hold rows of a library (or of one category path of it), in catalog order. */
  private tablesOf(
    library: ReferenceLibraryId,
    category: readonly string[] = [],
    /** only the rows of the category tree (not the ones that have a page of their own) */
    browsableOnly = false,
  ): ReferenceTable[] {
    const found = new Set<ReferenceTable>();
    for (const group of this.taxonomyGroups())
      if (
        group.library === library &&
        (!browsableOnly || group.browsable) &&
        group.table !== null &&
        group.count > 0 &&
        category.every((part, index) => group.path[index] === part)
      )
        found.add(group.table);
    return TABLES.map((def) => def.table).filter((table) => found.has(table));
  }

  catalog(): ReferenceLibraryDefinition[] {
    return REFERENCE_LIBRARY_IDS.map((id) => ({
      id,
      name: LIBRARY_NAMES[id],
      views: this.tablesOf(id).map((table): ReferenceViewDefinition => {
        const def = TABLE_BY_KEY.get(table) as TableDefinition;
        return {
          table,
          label: def.label,
          rowCount: this.taxonomyGroups()
            .filter((group) => group.library === id && group.table === table)
            .reduce((sum, group) => sum + group.count, 0),
          filters: def.filters
            .filter((filter) => this.has(table, filter.column))
            .map((filter) => ({ column: filter.column, label: filter.label })),
          hasImages: def.listImage !== undefined || def.listImageFromPhases === true,
          fullText: this.searchAvailable && def.ftsRefTables.length > 0,
          emptyText: def.emptyText,
        };
      }),
    }));
  }

  /** One category tree per library (the package's part; the user's own entries are merged in by the federation). */
  tree(): ReferenceLibraryTree[] {
    const groups = this.taxonomyGroups();
    const rank = new Map(TABLES.map((def, index) => [def.table, index]));
    return REFERENCE_LIBRARY_IDS.map((id) => {
      const roots: ReferenceCategoryNode[] = [];
      const tables = new Map<ReferenceCategoryNode, Set<ReferenceTable>>();
      let paged = 0;
      for (const group of groups.filter((item) => item.library === id)) {
        if (!group.browsable) {
          paged += group.count;
          continue;
        }
        let level = roots;
        const walked: ReferenceCategoryNode[] = [];
        for (const name of group.path) {
          let node = level.find((item) => item.name === name);
          if (node === undefined) {
            node = {
              name,
              builtinCount: 0,
              localCount: 0,
              tables: [],
              localCategoryId: null,
              children: [],
            };
            level.push(node);
          }
          walked.push(node);
          level = node.children;
        }
        for (const node of walked) {
          node.builtinCount += group.count;
          if (group.table !== null && group.count > 0) {
            const set = tables.get(node) ?? new Set<ReferenceTable>();
            set.add(group.table);
            tables.set(node, set);
          }
        }
      }
      for (const [node, set] of tables)
        node.tables = [...set].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
      return {
        id,
        name: LIBRARY_NAMES[id],
        builtinCount: roots.reduce((sum, node) => sum + node.builtinCount, 0),
        pagedCount: paged,
        localCount: 0,
        categories: roots,
      };
    });
  }

  libraryOf(table: ReferenceTable): ReferenceLibraryId {
    return (TABLE_BY_KEY.get(table) as TableDefinition).library;
  }

  // ---------------------------------------------------------------- images

  resolveImage(value: unknown): ReferenceImage | null {
    const raw = text(value);
    if (raw === null) return null;
    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw);
        return { kind: 'remote', url: parsed.href, host: parsed.host };
      } catch {
        return null;
      }
    }
    const path = safeImagePath(raw);
    if (path === null) return null;
    try {
      const stats = statSync(join(this.directory, path));
      if (stats.isFile()) return { kind: 'local', url: imageUrl(path), path, bytes: stats.size };
    } catch {
      // check webp fallback below
    }
    if (/\.(png|jpe?g)$/i.test(path)) {
      const webpRel = path.replace(/\.(png|jpe?g)$/i, '.webp');
      if (safeImagePath(webpRel) !== null) {
        try {
          const stats = statSync(join(this.directory, webpRel));
          if (stats.isFile())
            return { kind: 'local', url: imageUrl(webpRel), path: webpRel, bytes: stats.size };
        } catch {
          // not in the package
        }
      }
    }
    // not in the package (e.g. the grey-model pictures the package leaves out): skipped without a trace
    return null;
  }

  /** Thumbnail first, then the full-image fields in order; a remote address counts as a (link-only) image. */
  private listImage(def: TableDefinition, row: Row): ReferenceImage | null {
    if (def.listImageFromPhases === true) {
      const phases = parseJson(row['phases']);
      if (Array.isArray(phases))
        for (const phase of phases as unknown[])
          if (isRecord(phase)) {
            const image = this.resolveImage(phase['image_path']);
            if (image) return image;
          }
      return null;
    }
    if (!def.listImage) return null;
    const order = [...(def.listImage.thumb ? [def.listImage.thumb] : []), ...def.listImage.full];
    let remote: ReferenceImage | null = null;
    for (const column of order) {
      const image = this.resolveImage(row[column]);
      if (image?.kind === 'local') return image;
      if (image?.kind === 'remote' && remote === null) remote = image;
    }
    return remote;
  }

  // ---------------------------------------------------------------- text helpers

  private spec(spec: TextSpec | undefined, row: Row): string | null {
    if (!spec) return null;
    if ('first' in spec) {
      for (const column of spec.first) {
        const value = text(row[column]);
        if (value !== null) return value;
      }
      return null;
    }
    const parts = spec.join
      .map((column) => text(row[column]))
      .filter((v): v is string => v !== null);
    return parts.length === 0 ? null : parts.join(spec.sep);
  }
  private specColumns(spec: TextSpec | undefined): readonly string[] {
    if (!spec) return [];
    return 'first' in spec ? spec.first : spec.join;
  }

  private readonly trackByTable = new Map<ReferenceTable, Map<number, unknown>>();

  isInTrack(table: ReferenceTable, id: number, track?: ReferenceFormatTrack): boolean {
    if (track === undefined || !this.has(table, 'format_track')) return true;
    let tracks = this.trackByTable.get(table);
    if (!tracks) {
      const rows = this.db.prepare(`SELECT rowid AS id, format_track FROM ${table}`).all() as
        { id: number; format_track: unknown }[];
      tracks = new Map(rows.map((row) => [row.id, row.format_track]));
      this.trackByTable.set(table, tracks);
    }
    return tracks.has(id) && inTrack(tracks.get(id), track);
  }

  /** Exact text-only projections for the external creative exchange; calls use fixed column allowlists. */
  exchangeTextRows(
    table: ReferenceTable | 'action_breakdowns' | 'douyin_short_drama_rules',
    columns: readonly string[],
    ids?: readonly number[],
    track?: ReferenceFormatTrack,
  ): (Row & { id: number })[] {
    if (!IDENTIFIER.test(table) || !this.tableExists(table) || ids?.length === 0) return [];
    const selected = this.present(table, [...new Set(columns)]).filter((column) => column !== 'id');
    const criteria: string[] = [];
    const bindings: string[] = [];
    if (ids) {
      criteria.push('rowid IN (SELECT value FROM json_each(?))');
      bindings.push(JSON.stringify(ids));
    }
    if (track && this.has(table, 'format_track')) {
      criteria.push("(format_track IS NULL OR format_track IN ('universal', ?))");
      bindings.push(track);
    }
    const where = criteria.length ? `WHERE ${criteria.join(' AND ')}` : '';
    return this.db.prepare(
      `SELECT ${['rowid AS id', ...selected].join(', ')} FROM ${table} ${where} ORDER BY rowid`,
    ).all(...bindings) as (Row & { id: number })[];
  }

  private titlePartCache: TitleParts[] | null = null;
  /**
   * Every entry's title parts (the values of its title columns), for finding the entries a creative brief names.
   * Built once per opened package; `joined` titles (e.g. 景别 · 运镜) need all their parts present.
   */
  titleParts(tables: ReadonlySet<ReferenceTable>): readonly TitleParts[] {
    if (this.titlePartCache === null) {
      const all: TitleParts[] = [];
      for (const def of TABLES) {
        if (!this.tableExists(def.table)) continue;
        const columns = this.present(def.table, this.specColumns(def.title));
        if (columns.length === 0) continue;
        const rows = this.db
          .prepare(`SELECT rowid AS _id, ${columns.join(', ')} FROM ${def.table}`)
          .all() as Row[];
        for (const row of rows)
          all.push({
            table: def.table,
            id: Number(row['_id']),
            title: this.spec(def.title, row) ?? '',
            parts: columns
              .map((column) => text(row[column]))
              .filter((v): v is string => v !== null),
            joined: 'join' in def.title,
          });
      }
      this.titlePartCache = all;
    }
    return this.titlePartCache.filter((entry) => tables.has(entry.table));
  }

  private tags(def: TableDefinition, row: Row): string[] {
    const seen = new Set<string>();
    for (const column of def.tagColumns) {
      const value = text(row[column]);
      if (value !== null) seen.add(value.length > 24 ? `${value.slice(0, 24)}…` : value);
    }
    return [...seen];
  }

  // ---------------------------------------------------------------- list

  private summaryColumns(def: TableDefinition): string[] {
    const wanted = new Set<string>([
      ...this.specColumns(def.title),
      ...this.specColumns(def.subtitle),
      ...def.tagColumns,
      ...(def.listImage
        ? [...(def.listImage.thumb ? [def.listImage.thumb] : []), ...def.listImage.full]
        : []),
      ...(def.listImageFromPhases === true ? ['phases'] : []),
    ]);
    return this.present(def.table, [...wanted]);
  }

  private summarize(def: TableDefinition, row: Row): ReferenceEntrySummary {
    const id = Number(row['_id']);
    return {
      table: def.table,
      id,
      source: 'builtin',
      readOnly: true,
      entryId: null,
      title: this.spec(def.title, row) ?? `#${id}`,
      subtitle: this.spec(def.subtitle, row),
      tags: this.tags(def, row),
      snippet: text(row['_snippet']),
      image: this.listImage(def, row),
    };
  }

  /** Short rows (no long text) for the given ids, in the given order. */
  private summaries(def: TableDefinition, ids: readonly number[]): ReferenceEntrySummary[] {
    if (ids.length === 0) return [];
    const columns = this.summaryColumns(def);
    const snippet =
      def.snippetColumn && this.has(def.table, def.snippetColumn)
        ? `, substr(${def.snippetColumn}, 1, ${SNIPPET_CHARS}) AS _snippet`
        : '';
    const select = ['rowid AS _id', ...columns].join(', ');
    const rows = this.db
      .prepare(
        `SELECT ${select}${snippet} FROM ${def.table} WHERE rowid IN (SELECT value FROM json_each(?))`,
      )
      .all(JSON.stringify(ids)) as Row[];
    const byId = new Map(rows.map((row) => [Number(row['_id']), row]));
    return ids.flatMap((id) => {
      const row = byId.get(id);
      return row ? [this.summarize(def, row)] : [];
    });
  }

  private filterSql(
    def: TableDefinition,
    filters: readonly ReferenceFilterSelection[] | undefined,
  ): { sql: string; params: unknown[] } {
    const clauses: string[] = [];
    const params: unknown[] = [];
    for (const selection of filters ?? []) {
      const known = def.filters.find((filter) => filter.column === selection.column);
      if (!known || !this.has(def.table, known.column) || selection.values.length === 0) continue;
      const values = selection.values.filter((value): value is string => value !== null);
      const none = selection.values.includes(null);
      const parts: string[] = [];
      if (values.length > 0) {
        parts.push(`${known.column} IN (${values.map(() => '?').join(', ')})`);
        params.push(...values);
      }
      if (none) parts.push(`${known.column} IS NULL OR ${known.column} = ''`);
      clauses.push(`(${parts.join(' OR ')})`);
    }
    return { sql: clauses.join(' AND '), params };
  }

  /** The SQL of a library + category restriction (nothing when the table has no taxonomy columns). */
  private scopeSql(table: string, scope: Scope | undefined): { sql: string; params: string[] } {
    if (scope === undefined || !this.has(table, 'lib_key')) return { sql: '', params: [] };
    const clauses = ['lib_key = ?'];
    const params: string[] = [scope.library];
    scope.category.slice(0, CATEGORY_COLUMNS.length).forEach((name, index) => {
      const column = CATEGORY_COLUMNS[index] as string;
      if (!this.has(table, column)) return;
      clauses.push(`${column} = ?`);
      params.push(name);
    });
    return { sql: clauses.join(' AND '), params };
  }

  /** The library of each row (the package's taxonomy), or the table's own library without one. */
  private rowLibraries(
    table: ReferenceTable,
    ids: readonly number[],
  ): Map<number, ReferenceLibraryId> {
    const def = TABLE_BY_KEY.get(table) as TableDefinition;
    const result = new Map<number, ReferenceLibraryId>();
    if (!this.has(table, 'lib_key')) {
      for (const id of ids) result.set(id, def.library);
      return result;
    }
    const known = new Set<string>(REFERENCE_LIBRARY_IDS);
    for (let start = 0; start < ids.length; start += 2000) {
      const rows = this.db
        .prepare(
          `SELECT rowid AS id, lib_key FROM ${table} WHERE rowid IN (SELECT value FROM json_each(?))`,
        )
        .all(JSON.stringify(ids.slice(start, start + 2000))) as {
        id: number;
        lib_key: string | null;
      }[];
      for (const row of rows)
        result.set(
          row.id,
          row.lib_key !== null && known.has(row.lib_key)
            ? (row.lib_key as ReferenceLibraryId)
            : def.library,
        );
    }
    return result;
  }

  /** The ids a keyword matches in one table, best first (FTS5 when the query allows it, else LIKE). */
  private matchIds(
    def: TableDefinition,
    query: string,
  ): { ids: number[]; mode: 'full-text' | 'like' } {
    const tokens = tokensOf(query);
    if (tokens.length === 0) return { ids: [], mode: 'like' };
    const refs = def.ftsRefTables;
    if (this.searchAvailable && refs.length > 0) {
      const ranked = this.ftsIds(tokens, refs);
      return { ids: ranked.ids, mode: ranked.mode };
    }
    const columns = this.present(def.table, def.searchColumns);
    if (columns.length === 0) return { ids: [], mode: 'like' };
    const clause = tokens
      .map(() => `(${columns.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`)
      .join(' AND ');
    const params = tokens.flatMap((token) => columns.map(() => likePattern(token)));
    const rows = this.db
      .prepare(
        `SELECT rowid AS id FROM ${def.table} WHERE ${clause} ORDER BY ${def.order} LIMIT ${SEARCH_RANK_LIMIT}`,
      )
      .all(...params) as { id: number }[];
    return { ids: rows.map((row) => row.id), mode: 'like' };
  }

  private ftsIds(
    tokens: readonly string[],
    refs: readonly string[],
  ): { ids: number[]; mode: 'full-text' | 'like' } {
    const rows = this.ftsRows(tokens, refs);
    const ids: number[] = [];
    const seen = new Set<number>();
    for (const row of rows) {
      if (seen.has(row.ref_id)) continue;
      seen.add(row.ref_id);
      ids.push(row.ref_id);
    }
    return { ids, mode: tokens.every((token) => length(token) >= 3) ? 'full-text' : 'like' };
  }

  /** search_index rows, best first. A trigram index holds 3-character pieces only: shorter words fall back to LIKE. */
  private ftsRows(
    tokens: readonly string[],
    refs: readonly string[],
  ): { ref_table: string; ref_id: number }[] {
    const marks = refs.map(() => '?').join(', ');
    if (tokens.every((token) => length(token) >= 3)) {
      const match = tokens.map(ftsPhrase).join(' ');
      return this.db
        .prepare(
          `SELECT ref_table, ref_id FROM ${SEARCH_TABLE} WHERE ${SEARCH_TABLE} MATCH ? AND ref_table IN (${marks}) ORDER BY bm25(${SEARCH_TABLE}) LIMIT ${SEARCH_RANK_LIMIT}`,
        )
        .all(match, ...refs) as { ref_table: string; ref_id: number }[];
    }
    const clause = tokens
      .map(() => "(title LIKE ? ESCAPE '\\' OR tags LIKE ? ESCAPE '\\' OR body LIKE ? ESCAPE '\\')")
      .join(' AND ');
    const params = tokens.flatMap((token) => [
      likePattern(token),
      likePattern(token),
      likePattern(token),
    ]);
    return this.db
      .prepare(
        `SELECT ref_table, ref_id FROM ${SEARCH_TABLE} WHERE ref_table IN (${marks}) AND ${clause} LIMIT ${SEARCH_RANK_LIMIT}`,
      )
      .all(...refs, ...params) as { ref_table: string; ref_id: number }[];
  }

  list(request: {
    table: ReferenceTable;
    query?: string;
    filters?: readonly ReferenceFilterSelection[];
    page?: number;
    pageSize?: number;
    /** Overrides `page × pageSize` (the federated list starts the package's part in the middle of a page). */
    offset?: number;
    /** Restrict to a library and a category path (rows carry them with the package's taxonomy). */
    scope?: Scope;
  }): ReferenceListPage {
    const def = TABLE_BY_KEY.get(request.table);
    if (!def) throw new ReferenceLibraryError('invalid', '未知的资料库表。');
    const pageSize = Math.min(Math.max(request.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const page = Math.max(request.page ?? 0, 0);
    const start = Math.max(request.offset ?? page * pageSize, 0);
    if (!this.tableExists(def.table))
      return { table: def.table, total: 0, page, pageSize, entries: [] };

    const structured = this.filterSql(def, request.filters);
    const scoped = this.scopeSql(def.table, request.scope);
    const filter = {
      sql: [structured.sql, scoped.sql].filter((part) => part !== '').join(' AND '),
      params: [...structured.params, ...scoped.params],
    };
    const query = request.query?.trim() ?? '';
    const where = filter.sql === '' ? '' : `WHERE ${filter.sql}`;

    if (query === '') {
      const total = (
        this.db
          .prepare(`SELECT COUNT(*) AS n FROM ${def.table} ${where}`)
          .get(...filter.params) as {
          n: number;
        }
      ).n;
      const rows = this.db
        .prepare(
          `SELECT rowid AS id FROM ${def.table} ${where} ORDER BY ${def.order} LIMIT ? OFFSET ?`,
        )
        .all(...filter.params, pageSize, start) as { id: number }[];
      return {
        table: def.table,
        total,
        page,
        pageSize,
        entries: this.summaries(
          def,
          rows.map((row) => row.id),
        ),
      };
    }

    // a keyword: the matching ids come best-first; the filters narrow them; the page is cut from that order
    const matched = this.matchIds(def, query).ids;
    if (matched.length === 0) return { table: def.table, total: 0, page, pageSize, entries: [] };
    const allowed = this.db
      .prepare(
        `SELECT rowid AS id FROM ${def.table} WHERE rowid IN (SELECT value FROM json_each(?))${
          filter.sql === '' ? '' : ` AND ${filter.sql}`
        }`,
      )
      .all(JSON.stringify(matched), ...filter.params) as { id: number }[];
    const keep = new Set(allowed.map((row) => row.id));
    const ordered = matched.filter((id) => keep.has(id));
    return {
      table: def.table,
      total: ordered.length,
      page,
      pageSize,
      entries: this.summaries(def, ordered.slice(start, start + pageSize)),
    };
  }

  /**
   * One page of a library or of one of its categories: the rows of every package table that sit there, table after table
   * (the user's own entries are put in front of them by the federation).
   */
  listEntries(request: {
    library: ReferenceLibraryId;
    category?: readonly string[];
    table?: ReferenceTable;
    query?: string;
    filters?: readonly ReferenceFilterSelection[];
    page?: number;
    pageSize?: number;
    offset?: number;
  }): ReferenceEntriesPage {
    const category = (request.category ?? []).slice(0, CATEGORY_COLUMNS.length);
    const pageSize = Math.min(Math.max(request.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const page = Math.max(request.page ?? 0, 0);
    const start = Math.max(request.offset ?? page * pageSize, 0);
    const scope: Scope = { library: request.library, category };
    const tables =
      request.table !== undefined
        ? [request.table]
        : this.tablesOf(request.library, category, true);
    const base = {
      scope,
      ...(request.query !== undefined ? { query: request.query } : {}),
      ...(request.table !== undefined && request.filters ? { filters: request.filters } : {}),
    };
    const counts = tables.map((table) => this.list({ table, ...base, page: 0, pageSize: 1 }).total);
    const entries: ReferenceEntrySummary[] = [];
    let cursor = 0;
    tables.forEach((table, index) => {
      const count = counts[index] ?? 0;
      if (entries.length < pageSize && start < cursor + count)
        entries.push(
          ...this.list({
            table,
            ...base,
            offset: Math.max(0, start - cursor),
            pageSize: pageSize - entries.length,
          }).entries,
        );
      cursor += count;
    });
    return {
      library: request.library,
      category: [...category],
      total: counts.reduce((sum, count) => sum + count, 0),
      page,
      pageSize,
      entries,
    };
  }

  facets(table: ReferenceTable, scope?: Scope): ReferenceFacet[] {
    const def = TABLE_BY_KEY.get(table);
    if (!def || !this.tableExists(table)) return [];
    const scoped = this.scopeSql(table, scope);
    return def.filters
      .filter((filter) => this.has(table, filter.column))
      .map((filter) => {
        const rows = this.db
          .prepare(
            `SELECT NULLIF(${filter.column}, '') AS value, COUNT(*) AS n FROM ${table} ${
              scoped.sql === '' ? '' : `WHERE ${scoped.sql}`
            } GROUP BY NULLIF(${filter.column}, '') ORDER BY n DESC, value`,
          )
          .all(...scoped.params) as { value: string | number | null; n: number }[];
        return {
          column: filter.column,
          label: filter.label,
          values: rows.map((row) => {
            const value = row.value === null ? null : String(row.value);
            return {
              value,
              label: value === null ? '（无）' : (filter.valueLabels?.[value] ?? value),
              count: row.n,
            };
          }),
        };
      });
  }

  // ---------------------------------------------------------------- detail

  private fieldValue(field: FieldDefinition, raw: unknown): ReferenceDetailField | null {
    const value = text(raw);
    if (value === null) return null;
    const link = field.link === true && /^https?:\/\//i.test(value);
    return {
      key: field.column,
      label: field.label,
      value,
      kind: link ? 'link' : field.long === true ? 'long' : 'text',
    };
  }

  private fieldsBlock(
    title: string | null,
    fields: readonly FieldDefinition[],
    row: Row,
  ): ReferenceDetailBlock | null {
    const out = fields
      .map((field) => this.fieldValue(field, row[field.column]))
      .filter((field): field is ReferenceDetailField => field !== null);
    return out.length === 0 ? null : { kind: 'fields', title, fields: out };
  }

  private recipe(value: unknown): { au: string; intensity: string }[] {
    const parsed = parseJson(value);
    if (!Array.isArray(parsed)) return [];
    return (parsed as unknown[]).flatMap((item) =>
      isRecord(item)
        ? [{ au: text(item['au']) ?? '', intensity: text(item['intensity']) ?? '' }]
        : [],
    );
  }

  get(table: ReferenceTable, id: number): ReferenceEntryDetail | null {
    const def = TABLE_BY_KEY.get(table);
    if (!def || !this.tableExists(table) || !Number.isSafeInteger(id)) return null;
    const row = this.db
      .prepare(`SELECT rowid AS _rowid, * FROM ${table} WHERE rowid = ?`)
      .get(id) as Row | undefined;
    if (!row) return null;

    const images: ReferenceDetailImage[] = [];
    for (const slot of def.detailImages) {
      const image = this.resolveImage(row[slot.column]);
      if (image === null) continue;
      images.push({
        label: slot.label,
        credit: slot.creditColumn ? text(row[slot.creditColumn]) : null,
        image,
      });
    }

    const blocks: ReferenceDetailBlock[] = [];
    const main = this.fieldsBlock(null, def.fields, row);
    if (main) blocks.push(main);
    const rules = this.fieldsBlock('参考制作规则', PRODUCTION_RULE_FIELDS, row);
    if (rules) blocks.push(rules);
    this.addSpecialBlocks(def, row, id, blocks);
    const extra = this.extraFields(def, row);
    if (extra) blocks.push(extra);

    const column = (name: string | undefined): string | null =>
      name === undefined ? null : text(row[name]);
    return {
      table,
      id,
      library: this.rowLibraries(table, [id]).get(id) ?? null,
      categoryPath: CATEGORY_COLUMNS.map((name) => text(row[name])).filter(
        (part): part is string => part !== null,
      ),
      title: this.spec(def.title, row) ?? `#${id}`,
      subtitle: this.spec(def.subtitle, row),
      tags: this.tags(def, row),
      images,
      blocks,
      provenance: {
        source: column(def.provenance.source),
        sourceUrl: httpOnly(column(def.provenance.sourceUrl)),
        credit: column(def.provenance.credit),
        license: column(def.provenance.license),
        notice: def.notice ?? null,
      },
      restricted: def.restricted === true,
    };
  }

  /** Columns a newer package appended that this catalog does not know yet: shown as plain fields. */
  private extraFields(def: TableDefinition, row: Row): ReferenceDetailBlock | null {
    const known = new Set<string>([
      '_rowid',
      'id',
      ...def.fields.map((field) => field.column),
      ...PRODUCTION_RULE_FIELDS.map((field) => field.column),
      ...def.detailImages.flatMap((slot) => [
        slot.column,
        ...(slot.creditColumn ? [slot.creditColumn] : []),
      ]),
      ...Object.values(def.provenance),
      ...(def.listImage
        ? [...(def.listImage.thumb ? [def.listImage.thumb] : []), ...def.listImage.full]
        : []),
      'phases',
      'film_reference',
      'au_recipe',
      'director_facs_json',
      'created_at',
      'render_credit',
      'lib_key',
      ...CATEGORY_COLUMNS,
    ]);
    const fields: ReferenceDetailField[] = [];
    for (const [key, value] of Object.entries(row)) {
      if (known.has(key) || /(_path|_image|_url|image_credit)$/.test(key)) continue;
      const shown = text(value);
      if (shown !== null)
        fields.push({ key, label: key, value: shown, kind: shown.length > 80 ? 'long' : 'text' });
    }
    return fields.length === 0 ? null : { kind: 'fields', title: '其他字段', fields };
  }

  private addSpecialBlocks(
    def: TableDefinition,
    row: Row,
    id: number,
    blocks: ReferenceDetailBlock[],
  ): void {
    if (def.table === 'actions') {
      if (this.tableExists('action_breakdowns')) {
        const breakdown = this.db
          .prepare('SELECT * FROM action_breakdowns WHERE action_id = ?')
          .get(id) as Row | undefined;
        const block = breakdown ? this.fieldsBlock('动作拆解', BREAKDOWN_FIELDS, breakdown) : null;
        if (block) blocks.push(block);
      }
      if (this.tableExists('action_beats')) {
        const beats = this.db
          .prepare('SELECT * FROM action_beats WHERE action_id = ? ORDER BY beat_index, id')
          .all(id) as Row[];
        if (beats.length > 0)
          blocks.push({
            kind: 'table',
            title: '节拍表',
            columns: ['拍', '拍内细分', '这一拍做什么', '肢体形态', '节拍点', '运镜提示'],
            rows: beats.map((beat) => [
              text(beat['beat_index']) ?? '',
              text(beat['beat_label']) ?? '',
              text(beat['action_on_beat']) ?? '',
              text(beat['pose_on_beat']) ?? '',
              beat['is_accent'] === 1 ? '是' : '',
              text(beat['camera_cue']) ?? '',
            ]),
          });
      }
      if (this.tableExists('action_links')) {
        const links = this.db
          .prepare('SELECT * FROM action_links WHERE from_action_id = ? OR to_action_id = ?')
          .all(id, id) as Row[];
        if (links.length > 0)
          blocks.push({
            kind: 'table',
            title: '动作衔接',
            columns: ['上一动作 id', '下一动作 id', '衔接类型', '过渡办法'],
            rows: links.map((link) => [
              text(link['from_action_id']) ?? '',
              text(link['to_action_id']) ?? '',
              text(link['match_type']) ?? '',
              text(link['transition_desc']) ?? '',
            ]),
          });
      }
    }
    if (def.table === 'action_sequences' && this.tableExists('action_sequence_items')) {
      const items = this.db
        .prepare(
          'SELECT i.seq_order AS seq_order, i.action_id AS action_id, a.action_name AS action_name FROM action_sequence_items i LEFT JOIN actions a ON a.id = i.action_id WHERE i.sequence_id = ? ORDER BY i.seq_order',
        )
        .all(id) as Row[];
      if (items.length > 0)
        blocks.push({
          kind: 'table',
          title: '序列明细',
          columns: ['顺序', '动作 id', '动作'],
          rows: items.map((item) => [
            text(item['seq_order']) ?? '',
            text(item['action_id']) ?? '',
            text(item['action_name']) ?? '',
          ]),
        });
    }
    if (def.table === 'expression_instances') {
      const recipe = this.recipe(row['au_recipe']);
      if (recipe.length > 0) blocks.push({ kind: 'recipe', title: 'AU 配方', recipe });
    }
    if (def.table === 'expression_dynamics') {
      const film = parseJson(row['film_reference']);
      if (isRecord(film)) {
        const block = this.fieldsBlock(
          '影片参照',
          [
            { column: 'film', label: '影片' },
            { column: 'scene', label: '场次与观察点', long: true },
          ],
          film,
        );
        if (block) blocks.push(block);
      }
      const frames = this.frames(row['phases']);
      if (frames.length > 0) blocks.push({ kind: 'frames', title: '三帧序列', frames });
    }
  }

  /** The ordered frames of a dynamic expression (起始 / 转折 / 终点). A frame whose picture is not in the package keeps its text. */
  private frames(value: unknown): ReferenceDetailFrame[] {
    const parsed = parseJson(value);
    if (!Array.isArray(parsed)) return [];
    const phases = (parsed as unknown[])
      .filter(isRecord)
      .sort((a, b) => Number(a['phase']) - Number(b['phase']));
    return phases.map((phase, index) => ({
      order: index + 1,
      stage:
        phases.length === FRAME_STAGES.length
          ? (FRAME_STAGES[index] as string)
          : `阶段 ${index + 1}`,
      label: text(phase['phase_label']),
      recipe: this.recipe(JSON.stringify(phase['au_recipe'] ?? null)),
      hold: text(phase['hold']),
      image: this.resolveImage(phase['image_path']),
      credit: text(phase['image_credit']),
    }));
  }

  // ---------------------------------------------------------------- search

  search(request: {
    query: string;
    keywords?: readonly string[];
    library?: ReferenceLibraryId;
    page?: number;
    pageSize?: number;
    track?: ReferenceFormatTrack;
  }): ReferenceSearchResult {
    const pageSize = Math.min(Math.max(request.pageSize ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
    const page = Math.max(request.page ?? 0, 0);
    const terms = [...new Set([request.query, ...(request.keywords ?? [])].map((term) => term.trim()))]
      .map((value) => ({ value, tokens: tokensOf(value) }))
      .filter(({ tokens }) => tokens.length > 0);
    const query = request.keywords ? terms.map(({ value }) => value).join(' / ') : request.query.trim();
    const empty: ReferenceSearchResult = {
      query,
      mode: 'full-text',
      total: 0,
      page,
      pageSize,
      hits: [],
      perTable: [],
    };
    if (!terms.length) return empty;
    const inLibrary =
      request.library === undefined
        ? null
        : new Set<ReferenceTable>(this.tablesOf(request.library));
    const defs = TABLES.filter(
      (def) => (inLibrary === null || inLibrary.has(def.table)) && this.tableExists(def.table),
    );
    let found: { table: ReferenceTable; id: number }[] = [];
    const seen = new Set<string>();
    const push = (table: ReferenceTable, id: number): void => {
      const key = `${table}:${id}`;
      if (seen.has(key) || !this.isInTrack(table, id, request.track)) return;
      seen.add(key);
      found.push({ table, id });
    };
    // 1. the indexed tables, best first across all of them
    const refs = [...new Set(defs.flatMap((def) => def.ftsRefTables))];
    const fullText = terms.every(({ tokens }) => tokens.every((token) => length(token) >= 3));
    if (this.searchAvailable && refs.length > 0)
      for (const row of terms.flatMap(({ tokens }) => this.ftsRows(tokens, refs))) {
        const table = FTS_REF_TO_TABLE.get(row.ref_table);
        if (table) push(table, row.ref_id);
      }
    // 2. the tables the index does not hold: a LIKE search of their own columns
    for (const def of defs)
      if (def.ftsRefTables.length === 0 || !this.searchAvailable)
        for (const { value } of terms)
          for (const id of this.matchIds(def, value).ids) push(def.table, id);

    // a table can hold rows of several libraries (镜头技法 → 镜头库 / 光影库 / 声音库): keep the rows of the asked library
    const libraries = new Map<string, ReferenceLibraryId>();
    for (const table of new Set(found.map((hit) => hit.table)))
      for (const [id, library] of this.rowLibraries(
        table,
        found.filter((hit) => hit.table === table).map((hit) => hit.id),
      ))
        libraries.set(`${table}:${id}`, library);
    if (request.library !== undefined)
      found = found.filter((hit) => libraries.get(`${hit.table}:${hit.id}`) === request.library);

    const perTable = defs
      .map((def) => ({
        table: def.table,
        count: found.filter((hit) => hit.table === def.table).length,
      }))
      .filter((entry) => entry.count > 0);
    const slice = found.slice(page * pageSize, (page + 1) * pageSize);
    const hits: ReferenceSearchHit[] = [];
    for (const table of new Set(slice.map((hit) => hit.table))) {
      const def = TABLE_BY_KEY.get(table) as TableDefinition;
      const summaries = new Map(
        this.summaries(
          def,
          slice.filter((hit) => hit.table === table).map((hit) => hit.id),
        ).map((s) => [s.id, s]),
      );
      for (const hit of slice)
        if (hit.table === table) {
          const summary = summaries.get(hit.id);
          if (summary)
            hits.push({
              table,
              library: libraries.get(`${table}:${hit.id}`) ?? def.library,
              id: hit.id,
              title: summary.title,
              subtitle: summary.subtitle,
              image: summary.image,
            });
        }
    }
    // keep the relevance order of the slice
    const position = new Map(slice.map((hit, index) => [`${hit.table}:${hit.id}`, index]));
    hits.sort(
      (a, b) =>
        (position.get(`${a.table}:${a.id}`) ?? 0) - (position.get(`${b.table}:${b.id}`) ?? 0),
    );
    return {
      query,
      mode: fullText && this.searchAvailable ? 'full-text' : 'like',
      total: found.length,
      page,
      pageSize,
      hits,
      perTable,
    };
  }

  // ---------------------------------------------------------------- v2.0.0 prompt & FACS enhancements

  /** Read v2.0.0 distilled prompt columns and per-row structured FACS payload directly by column name. */
  promptEnhancements(table: ReferenceTable, id: number): ReferencePromptEnhancements | null {
    const def = TABLE_BY_KEY.get(table);
    if (!def || !this.tableExists(table) || !Number.isSafeInteger(id)) return null;
    const row = this.db
      .prepare(`SELECT * FROM ${table} WHERE rowid = ?`)
      .get(id) as Row | undefined;
    if (!row) return null;

    let zh: string | null = null;
    let en: string | null = null;
    switch (table) {
      case 'shot_techniques':
        zh = text(row['video_prompt_zh']);
        en = text(row['video_prompt_en']);
        break;
      case 'actions':
        zh = text(row['video_atomic_prompt_zh']);
        en = text(row['video_atomic_prompt_en']);
        if (
          en === null &&
          this.tableExists('action_breakdowns') &&
          this.has('action_breakdowns', 'prompt_full_en')
        ) {
          const breakdown = this.db
            .prepare('SELECT prompt_full_en FROM action_breakdowns WHERE action_id = ?')
            .get(id) as Row | undefined;
          en = breakdown ? text(breakdown['prompt_full_en']) : null;
        }
        break;
      case 'dialogues':
      case 'cases':
        zh = text(row['distilled_prompt_zh']);
        en = text(row['distilled_prompt_en']);
        break;
      case 'props':
        zh = text(row['prompt_zh']);
        en = text(row['prompt_en']);
        break;
      case 'scenes':
        zh = text(row['spatial_anchor_prompt_zh']);
        en = text(row['spatial_anchor_prompt_en']);
        break;
      case 'sounds':
        zh = text(row['audio_prompt_zh']);
        en = text(row['audio_prompt_en']);
        break;
      case 'expression_instances':
        zh = text(row['observable_prompt_zh']);
        en = text(row['observable_prompt_en']);
        break;
      case 'expression_dynamics':
        zh = text(row['observable_arc_zh']);
        break;
      default:
        break;
    }

    const parsedFacs = parseJson(row['director_facs_json']);
    const directorFacs = isRecord(parsedFacs) ? parsedFacs : undefined;
    const actingGuide = table === 'dialogues' ? text(row['corrected_acting_guide']) : null;
    const distinctName =
      table === 'props'
        ? text(row['distinct_name_zh'])
        : table === 'scenes'
          ? text(row['distinct_location_zh'])
          : null;
    const incrementalStatePromptEn =
      table === 'costumes' ? text(row['incremental_state_prompt_en']) : null;
    const correctedNameZh = table === 'expressions' ? text(row['corrected_name_zh']) : null;
    const canonicalCode =
      table === 'expressions' ? text(row['facs_2002_canonical_code']) : null;
    const errataNote = table === 'expressions' ? text(row['errata_note']) : null;
    const phoneticFix = table === 'slang' ? text(row['phonetic_or_gloss_fix']) : null;
    const promptZh = text(row['foolproof_prompt_zh']);
    const negative = text(row['anti_hallucination_ban']);
    const combination = text(row['recommended_combo']);

    if (
      zh === null &&
      en === null &&
      directorFacs === undefined &&
      actingGuide === null &&
      distinctName === null &&
      incrementalStatePromptEn === null &&
      correctedNameZh === null &&
      canonicalCode === null &&
      errataNote === null &&
      phoneticFix === null &&
      promptZh === null &&
      negative === null &&
      combination === null
    )
      return null;
    return {
      ...(zh !== null || en !== null
        ? { distilledPrompt: { ...(zh !== null ? { zh } : {}), ...(en !== null ? { en } : {}) } }
        : {}),
      ...(directorFacs ? { directorFacs } : {}),
      ...(actingGuide ? { actingGuide } : {}),
      ...(distinctName ? { distinctName } : {}),
      ...(incrementalStatePromptEn ? { incrementalStatePromptEn } : {}),
      ...(correctedNameZh ? { correctedNameZh } : {}),
      ...(canonicalCode ? { canonicalCode } : {}),
      ...(errataNote ? { errataNote } : {}),
      ...(phoneticFix ? { phoneticFix } : {}),
      ...(promptZh || negative || combination
        ? { productionRules: {
            ...(promptZh ? { promptZh } : {}),
            ...(negative ? { negative } : {}),
            ...(combination ? { combination } : {}),
          } }
        : {}),
    };
  }

  etiquetteEntries(): readonly EtiquetteEntry[] {
    if (this.etiquetteCache !== null) return this.etiquetteCache;
    const entries: EtiquetteEntry[] = [];
    if (this.has('actions', 'cat_primary')) {
      const rows = this.db
        .prepare('SELECT rowid AS id, action_name AS title FROM actions WHERE cat_primary = ? ORDER BY rowid')
        .all(ETIQUETTE_ACTION_CATEGORY) as Omit<EtiquetteEntry, 'table'>[];
      entries.push(...rows.map((row): EtiquetteEntry => ({ ...row, table: 'actions' })));
    }
    if (this.has('slang', 'cat_secondary')) {
      const rows = this.db
        .prepare('SELECT rowid AS id, term AS title FROM slang WHERE cat_secondary = ? ORDER BY rowid')
        .all(ETIQUETTE_IDIOM_CATEGORY) as Omit<EtiquetteEntry, 'table'>[];
      entries.push(...rows.map((row): EtiquetteEntry => ({ ...row, table: 'slang' })));
    }
    this.etiquetteCache = entries;
    return entries;
  }

  matchScenePacks(
    brief: string,
    explicitIds: readonly number[] = [],
    track?: ReferenceFormatTrack,
  ): PromptScenePack[] {
    if ((!brief.trim() && explicitIds.length === 0) || !this.tableExists('foolproof_scene_packs')) return [];
    this.scenePackCache ??= this.db.prepare('SELECT * FROM foolproof_scene_packs ORDER BY id').all() as Row[];
    return selectScenePacks(this.scenePackCache.filter((row) => inTrack(row['format_track'], track)), brief, explicitIds);
  }

  /** Match v2.1.0 curated five-model gold prompt exemplars for few-shot style anchoring. */
  matchGoldExemplars(options: {
    brief: string;
    generationMode?: string;
    targetModel?: string;
    limit?: number;
  }): {
    exemplarCode: string;
    titleZh: string;
    genre: string;
    dramaticBeat: string;
    generationMode: string;
    targetModel: string;
    recommendedDurationSec?: number;
    sceneBriefZh?: string;
    exemplarPrompt: string;
    whyItWorks?: string;
  }[] {
    if (!this.tableExists('gold_prompt_exemplars')) return [];
    const brief = options.brief.trim();
    const limit = Math.max(1, options.limit ?? 2);
    const model = (options.targetModel ?? 'minimax_h3').toLowerCase();
    const promptColumn = model.includes('omni')
      ? 'prompt_google_omni_1_2'
      : model.includes('veo')
        ? 'prompt_veo_3_1'
        : model.includes('kling')
          ? 'prompt_kling_3'
          : model.includes('seedance')
            ? 'prompt_seedance_2'
            : 'prompt_minimax_h3';
    if (!this.has('gold_prompt_exemplars', promptColumn)) return [];
    const rows = this.db
      .prepare('SELECT * FROM gold_prompt_exemplars ORDER BY id')
      .all() as Row[];
    if (rows.length === 0) return [];

    const THEME_HINTS: readonly [RegExp, readonly string[]][] = [
      [/商战|协议|会议室|总裁|股权|谈判/u, ['GS001', 'GS008']],
      [/雨夜|透明伞|重逢|红眼|伞下/u, ['GS002']],
      [/审讯|刑侦|台灯|心虚|闪躲|警方/u, ['GS003']],
      [/竹林|拔剑|风雪|武侠|侠客|古装打戏/u, ['GS004']],
      [/宴会|摘戒|香槟|豪门|礼服/u, ['GS005']],
      [/科幻|太空|舱门|警报|飞船|宇航/u, ['GS006']],
      [/油灯|缝补|军装|年代|煤油灯/u, ['GS007']],
      [/职场|打脸|逆袭|铁证/u, ['GS008']],
      [/祠堂|烛火|古宅|中式悬疑|惊回首/u, ['GS009']],
      [/车库|滑铲|追逃|栏杆|追逐/u, ['GS010']],
      [/病房|医院|ICU|苍老|病床|催泪/u, ['GS011']],
      [/仙侠|云海|剑阵|悬崖|掐诀|法阵/u, ['GS012']],
      [/车内|后视镜|夜车|副驾|驾驶座/u, ['GS013']],
      [/深宫|红墙|雪巷|宫廷|擦肩/u, ['GS014']],
      [/换装|大衣|夹克|局部改片|局部修改/u, ['GS015']],
      [/运镜|动作迁移|参考视频/u, ['GS016']],
      [/咖啡馆|泼水|石化|轻喜|喜剧/u, ['GS017']],
      [/法庭|庭审|证人|律政|质问/u, ['GS018', 'GS029']],
      [/盛唐|长安|夜宴|胡姬|飞帛|上元|大唐/u, ['GS019', 'GS020', 'GS021', 'GS022', 'GS033', 'GS034']],
      [/不良帅|不良人|坊巷|横刀|探案|明光铠|鱼符/u, ['GS020', 'GS034']],
      [/大婚|嫁衣|花钗|却扇/u, ['GS021', 'GS048']],
      [/大明宫|朝会|丹墀|持笏|象牙笏|死谏|早朝/u, ['GS022', 'GS033']],
      [/先秦|大秦|咸阳宫|青铜剑/u, ['GS035']],
      [/两宋|北宋|点茶|大娘子|茶轩/u, ['GS036']],
      [/大明|明代|午门|锦衣卫|飞鱼服/u, ['GS037']],
      [/清宫|红墙|贵妃|白狐裘|红梅|snow|清代/u, ['GS038', 'GS014']],
      [/楚汉|三国|枭雄|誓师/u, ['GS039']],
      [/民国|海派|谍战|留声机|旗袍|袖珍枪/u, ['GS023', 'GS040']],
      [/梨园|戏楼|青衣|水袖/u, ['GS040']],
      [/民俗|惊悚|古戏台|红灯/u, ['GS024']],
      [/废土|末日|沙暴|防毒面具|绿洲/u, ['GS025']],
      [/八角笼|格斗|运动|拳击|竞技/u, ['GS026']],
      [/西方|奇幻|史诗|巨龙|圣剑/u, ['GS027']],
      [/赛博|赛博朋克|霓虹|义体|天桥|记忆/u, ['GS028', 'GS016']],
      [/拍案|铁证|翻盘|翻案|法槌/u, ['GS029', 'GS018']],
      [/气闸|舷窗|硬科幻|太空|安全扣|星图|舰桥/u, ['GS030', 'GS045', 'GS006']],
      [/西部|荒野|黄沙|酒馆|拔枪/u, ['GS031']],
      [/八十年代|绿皮火车|蒸汽|怀旧|塞信/u, ['GS032']],
      [/掉马甲|主讲台|豪门|峰会/u, ['GS041', 'GS001']],
      [/鲁米诺|法医|重案|血脚印/u, ['GS042', 'GS003']],
      [/消防|火场|呼吸面罩|灾难/u, ['GS043']],
      [/航母|军旅|战机|飞行员/u, ['GS044']],
      [/维多利亚|贝克街|雾都|侦探/u, ['GS046']],
      [/校园|青春|盛夏|同桌|教室/u, ['GS047']],
      [/红盖头|喜堂|扯下|拔匕/u, ['GS048', 'GS021']],
    ];
    const hintedCodes = new Set<string>();
    for (const [pattern, codes] of THEME_HINTS) {
      if (pattern.test(brief)) codes.forEach((code) => hintedCodes.add(code));
    }
    const briefPhrases = brief
      .split(/[\s，。、：；！？,.;:!?“”"'《》（）()\n·]+/u)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const mode = options.generationMode?.trim().toLowerCase();

    const scored = rows
      .map((row, index) => {
        const prompt = text(row[promptColumn]);
        if (!prompt) return null;
        const code = text(row['exemplar_code']) ?? `EX${index + 1}`;
        const rowMode = (text(row['generation_mode']) ?? '').toLowerCase();
        const title = text(row['title_zh']) ?? '';
        const genre = text(row['genre']) ?? '';
        const beat = text(row['dramatic_beat']) ?? '';
        const summary = text(row['scene_brief_zh']) ?? '';
        const haystack = `${title} ${genre} ${beat} ${summary}`;

        let score = 0;
        if (mode && rowMode === mode) score += 12;
        if (hintedCodes.has(code)) score += 14;
        for (const token of [
          ...title.split(/[·\s]+/u),
          ...genre.split(/[/·\s]+/u),
          ...beat.split(/[/·\s]+/u),
        ]) {
          if (token.length >= 2 && brief.includes(token)) score += 5;
        }
        for (const phrase of briefPhrases) {
          if (haystack.includes(phrase)) score += 4;
        }
        const rawDur = Number(row['recommended_duration_sec']);
        return {
          score,
          index,
          anchor: {
            exemplarCode: code,
            titleZh: title,
            genre,
            dramaticBeat: beat,
            generationMode: text(row['generation_mode']) ?? 't2v',
            targetModel: options.targetModel ?? 'minimax_h3',
            ...(Number.isFinite(rawDur) && rawDur > 0 ? { recommendedDurationSec: rawDur } : {}),
            ...(summary ? { sceneBriefZh: summary } : {}),
            exemplarPrompt: prompt,
            ...(text(row['why_it_works']) ? { whyItWorks: text(row['why_it_works'])! } : {}),
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null && item.score > 0);

    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, limit).map((item) => item.anchor);
  }

  /** Match v2.1.0 curated lighting + soundscape audiovisual recipes. */
  matchSensoryRecipes(
    brief: string,
    limit = 2,
  ): {
    recipeCode: string;
    nameZh: string;
    applicableGenre: string;
    lightingPromptZh: string;
    lightingPromptEn: string;
    soundscapePromptZh: string;
    soundscapePromptEn: string;
  }[] {
    const query = brief.trim();
    if (!query || !this.tableExists('director_sensory_recipes')) return [];
    const rows = this.db
      .prepare('SELECT * FROM director_sensory_recipes ORDER BY id')
      .all() as Row[];
    const TRIGGERS: Readonly<Record<string, RegExp>> = {
      SR01: /审讯|刑侦|审问|台灯|口供|警察/u,
      SR02: /雨夜|霓虹|伞|码头|雨|湿滑|水洼/u,
      SR03: /豪门|晚宴|宴会|香槟|水晶灯|礼服/u,
      SR04: /职场|商战|会议室|办公室|总裁|落地窗|协议/u,
      SR05: /古宅|祠堂|古装|权谋|宫廷|烛火|月光|雪巷/u,
      SR06: /落日|黄昏|夕阳|青春|治愈|告别|重逢/u,
      SR07: /ICU|病房|医院|急救|病床|监护仪/u,
      SR08: /科幻|全息|太空|飞船|机舱/u,
      SR09: /盛唐|长安|上元|花灯|夜宴|大唐|大明宫/u,
      SR10: /暮鼓|唐长安|不良|探案|青石|暴雨/u,
      SR11: /敦煌|石窟|丁达尔|神话|仙侠|剑阵/u,
      SR12: /宋代|两宋|天青|雨窗|文人/u,
      SR13: /赛博|义体|霓虹|天桥|暗巷/u,
      SR14: /维多利亚|哥特|古堡/u,
      SR15: /西部|荒野|黄沙|决斗/u,
      SR16: /律政|法庭|庭审|审判庭|翻案|法槌/u,
      SR17: /手术室|抢救|急诊/u,
      SR18: /民俗|惊悚|子夜|古戏台|红灯/u,
      SR19: /八十年代|绿皮|站台|怀旧/u,
      SR20: /气闸|零重力|深空|硬科幻/u,
      SR21: /先秦|秦汉|战国|咸阳|三国/u,
      SR22: /魏晋|竹林|南北朝|七贤/u,
      SR23: /清宫|清代|红墙|旗装|莫兰迪/u,
      SR24: /急诊|火场|消防|灾难|救援/u,
    };
    const scored = rows
      .map((row, index) => {
        const code = text(row['recipe_code']) ?? '';
        const name = text(row['name_zh']) ?? '';
        const genre = text(row['applicable_genre']) ?? '';
        const lZh = text(row['lighting_prompt_zh']) ?? '';
        const lEn = text(row['lighting_prompt_en']) ?? '';
        const sZh = text(row['soundscape_prompt_zh']) ?? '';
        const sEn = text(row['soundscape_prompt_en']) ?? '';
        if (!name || !lZh || !sZh) return null;

        let score = 0;
        const trigger = TRIGGERS[code];
        if (trigger?.test(query)) score += 12;
        for (const term of genre.split(/[/·、\s]+/u)) {
          if (term.length >= 2 && query.includes(term)) score += 6;
        }
        if (query.includes(name)) score += 10;
        return {
          score,
          index,
          recipe: {
            recipeCode: code,
            nameZh: name,
            applicableGenre: genre,
            lightingPromptZh: lZh,
            lightingPromptEn: lEn || lZh,
            soundscapePromptZh: sZh,
            soundscapePromptEn: sEn || sZh,
          },
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null && item.score > 0);
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, Math.max(1, limit)).map((item) => item.recipe);
  }

  /** Match v3.0.0 screenwriting story beats & dramatic reversals. */
  matchStoryBeats(brief: string, limit = 3, track?: ReferenceFormatTrack): {
    beatCode: string;
    beatNameZh: string;
    genre: string;
    actPosition: string;
    dramaticGoal: string;
    conflictCore: string;
    visualTurningPoint: string;
    cameraAndPacing: string;
    soundCue: string;
    directorPromptSeedZh: string;
  }[] {
    const query = brief.trim();
    if (!query || !this.tableExists('director_story_beats')) return [];
    const rows = (this.db.prepare('SELECT * FROM director_story_beats ORDER BY id').all() as Row[])
      .filter((row) => inTrack(row['format_track'], track));
    const tokens = query
      .split(/[\s，。、：；！？,.;:!?“”"'《》（）()\n·]+/u)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const scored = rows
      .map((row, index) => {
        const beatNameZh = text(row['beat_name_zh']) ?? '';
        const genre = text(row['genre']) ?? '';
        const conflictCore = text(row['conflict_core']) ?? '';
        const visualTurningPoint = text(row['visual_turning_point']) ?? '';
        const seed = text(row['director_prompt_seed_zh']) ?? '';
        if (!beatNameZh || !seed) return null;
        const haystack = `${genre} ${beatNameZh} ${conflictCore} ${visualTurningPoint} ${seed}`;
        let score = 0;
        for (const t of genre.split(/[/·、\s]+/u)) {
          if (t.length >= 2 && query.includes(t)) score += 8;
        }
        for (const tok of tokens) {
          if (haystack.includes(tok)) score += tok.length >= 3 ? 5 : 3;
        }
        if (/唐|大唐|大明宫|长安|宋|明|清|宫廷|权谋/u.test(query) && /权谋|宫廷|朝堂|探案/u.test(genre + beatNameZh))
          score += 6;
        if (/民国|谍战|海派/u.test(query) && /谍战|民国/u.test(genre + haystack)) score += 8;
        if (/法庭|律政|翻案|法槌/u.test(query) && /律政|庭审|法庭/u.test(genre + haystack)) score += 8;
        if (/赛博|全息|义体/u.test(query) && /科幻|赛博/u.test(genre + haystack)) score += 8;
        if (score <= 0) return null;
        return {
          score,
          index,
          item: {
            beatCode: text(row['beat_code']) ?? `SB${index + 1}`,
            beatNameZh,
            genre,
            actPosition: text(row['act_position']) ?? '',
            dramaticGoal: text(row['dramatic_goal']) ?? '',
            conflictCore,
            visualTurningPoint,
            cameraAndPacing: text(row['camera_and_pacing']) ?? '',
            soundCue: text(row['sound_cue']) ?? '',
            directorPromptSeedZh: seed,
          },
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, Math.max(1, limit)).map((x) => x.item);
  }

  /** Match v3.0.0 character archetypes & FACS restraint anchors. */
  matchCharacterArchetypes(brief: string, limit = 3): {
    archetypeCode: string;
    archetypeNameZh: string;
    genre: string;
    restraintIndex: number;
    signatureBehaviorHabit: string;
    speechStyle: string;
    actingAnchorZh: string;
    defaultCostumeHint?: string;
  }[] {
    const query = brief.trim();
    if (!query || !this.tableExists('director_character_archetypes')) return [];
    const rows = this.db
      .prepare('SELECT * FROM director_character_archetypes ORDER BY id')
      .all() as Row[];
    const tokens = query
      .split(/[\s，。、：；！？,.;:!?“”"'《》（）()\n·]+/u)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const scored = rows
      .map((row, index) => {
        const archetypeNameZh = text(row['archetype_name_zh']) ?? '';
        const genre = text(row['genre']) ?? '';
        const actingAnchorZh = text(row['acting_anchor_zh']) ?? '';
        const costumeHint = text(row['default_costume_hint']);
        if (!archetypeNameZh || !actingAnchorZh) return null;
        const haystack = `${genre} ${archetypeNameZh} ${actingAnchorZh} ${costumeHint ?? ''}`;
        let score = 0;
        for (const t of genre.split(/[/·、\s]+/u)) {
          if (t.length >= 2 && query.includes(t)) score += 7;
        }
        for (const tok of tokens) {
          if (haystack.includes(tok)) score += tok.length >= 3 ? 5 : 3;
        }
        if (/唐|宋|明|清|古装|权谋|宫廷/u.test(query) && /古装|权谋|宫廷|唐|宋|武侠/u.test(haystack))
          score += 5;
        if (/民国|谍战|旗袍/u.test(query) && /民国|谍战|特工|旗袍/u.test(haystack)) score += 7;
        if (/法庭|律师|法槌|翻案/u.test(query) && /律政|律师|检察|法官|悬疑/u.test(haystack))
          score += 7;
        if (/赛博|黑客|义体/u.test(query) && /赛博|科幻|黑客/u.test(haystack)) score += 7;
        if (score <= 0) return null;
        return {
          score,
          index,
          item: {
            archetypeCode: text(row['archetype_code']) ?? `CA${index + 1}`,
            archetypeNameZh,
            genre,
            restraintIndex: Number(row['restraint_index'] ?? 0.5),
            signatureBehaviorHabit: text(row['signature_behavior_habit']) ?? '',
            speechStyle: text(row['speech_style']) ?? '',
            actingAnchorZh,
            ...(costumeHint ? { defaultCostumeHint: costumeHint } : {}),
          },
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, Math.max(1, limit)).map((x) => x.item);
  }

  /** Match v3.0.0 montage & continuity transition grammars. */
  matchTransitionGrammars(brief: string, limit = 2): {
    transitionCode: string;
    nameZh: string;
    category: string;
    visualBridgeRule: string;
    soundBridgeRule: string;
    promptInstructionEn: string;
  }[] {
    const query = brief.trim();
    if (!query || !this.tableExists('director_transition_grammars')) return [];
    const rows = this.db
      .prepare('SELECT * FROM director_transition_grammars ORDER BY id')
      .all() as Row[];
    const tokens = query
      .split(/[\s，。、：；！？,.;:!?“”"'《》（）()\n·]+/u)
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const scored = rows
      .map((row, index) => {
        const nameZh = text(row['name_zh']) ?? '';
        const visualBridgeRule = text(row['visual_bridge_rule']) ?? '';
        const soundBridgeRule = text(row['sound_bridge_rule']) ?? '';
        const category = text(row['category']) ?? '';
        const promptInstructionEn = text(row['prompt_instruction_en']) ?? '';
        if (!nameZh || !promptInstructionEn) return null;
        const haystack = `${nameZh} ${category} ${visualBridgeRule} ${soundBridgeRule}`;
        let score = 0;
        for (const tok of tokens) {
          if (haystack.includes(tok)) score += 4;
        }
        if (score === 0 && /转场|蒙太奇|闪回|对比|悬疑|追|时间|回忆|雨|鼓/u.test(query)) score = 1;
        if (score <= 0) return null;
        return {
          score,
          index,
          item: {
            transitionCode: text(row['transition_code']) ?? `TR${index + 1}`,
            nameZh,
            category,
            visualBridgeRule,
            soundBridgeRule,
            promptInstructionEn,
          },
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, Math.max(1, limit)).map((x) => x.item);
  }

  /** Match v3.0.0 dynasty & genre wardrobe, prop & spatial scene anti-anachronism anchors. */
  matchEraAnchors(brief: string, track?: ReferenceFormatTrack): {
    wardrobeAndPropAnchors: string[];
    spatialSceneAnchors: string[];
  } {
    const query = brief.trim();
    if (!query) return { wardrobeAndPropAnchors: [], spatialSceneAnchors: [] };
    const ERA_RULES: readonly [RegExp, readonly string[]][] = [
      [/大唐|盛唐|长安|大明宫|不良|明光铠|鱼符|唐代/u, ['唐代', '中国历史·唐代', '长安']],
      [/两宋|宋代|北宋|南宋|汴京|临安|大宋/u, ['两宋', '中国历史·两宋', '宋代']],
      [/大明|明代|锦衣卫|飞鱼服|午门/u, ['明代', '中国历史·明代', '明朝']],
      [/魏晋|南北朝|竹林/u, ['魏晋南北朝', '中国历史·魏晋南北朝', '魏晋']],
      [/先秦|战国|秦汉|汉代|三国|咸阳/u, ['先秦与秦汉三国', '中国历史·先秦秦汉三国', '秦']],
      [/大清|清代|旗装|八旗|清宫/u, ['清代与民族古风', '中国历史·清代', '清代']],
      [/民国|海派|上海滩|旗袍|谍战|梨园/u, ['近代民国', '近代民国与年代怀旧', '民国']],
      [/年代怀旧|70s|80s|90s|绿皮|知青/u, ['年代怀旧（70s–90s）', '近代民国与年代怀旧']],
      [/豪门|商战|总裁|峰会/u, ['现代豪门商战与都市人设', '现代豪门商战与都市情感']],
      [/法庭|律政|翻案|法槌|刑侦|法医|医疗|消防|军旅|现代/u, ['现代警律·医护·军旅与学府制服', '现代悬疑·律政与医疗', '法庭', '律政']],
      [/赛博|赛博朋克|霓虹|义体|全息|太空|科幻|废土|末日|沙暴/u, ['科幻太空·赛博与废土', '近未来科幻与赛博废土', '赛博']],
      [/西方|维多利亚|哥特|西部/u, ['西方奇幻·哥特古典与西片', '世界奇幻·古典西片与军旅竞技']],
      [/仙侠|玄幻|剑阵|修仙|修真/u, ['仙侠修真与东方神话', '东方仙侠与神话秘境', '仙侠·武侠与中式奇幻']],
      [/传统武侠|江湖|侠客|侠女/u, ['传统武侠与江湖百态', '传统武侠与江湖胜景', '仙侠·武侠与中式奇幻']],
      [/中式民俗|志怪|画皮|聊斋/u, ['中式志怪与民俗悬疑', '中式民俗与志怪诡境', '仙侠武侠与中式民俗']],
    ];
    const eraTerms: string[] = [];
    for (const [pat, terms] of ERA_RULES) {
      if (pat.test(query)) eraTerms.push(...terms);
    }
    if (eraTerms.length === 0) return { wardrobeAndPropAnchors: [], spatialSceneAnchors: [] };

    const wardrobeAndPropAnchors: string[] = [];
    const seenWp = new Set<string>();
    const addWp = (line: string): void => {
      if (line && !seenWp.has(line) && wardrobeAndPropAnchors.length < 8) {
        seenWp.add(line);
        wardrobeAndPropAnchors.push(line);
      }
    };
    if (this.tableExists('costumes')) {
      const costumeWhereCols = ['cat_tertiary', 'subcategory', 'style_tags', 'name_zh', 'cat_secondary'].filter(
        (col) => this.has('costumes', col),
      );
      if (costumeWhereCols.length > 0 && this.has('costumes', 'name_zh') && this.has('costumes', 'description')) {
        const hasInc = this.has('costumes', 'incremental_state_prompt_en');
        const whereSql = costumeWhereCols.map((col) => `${col} LIKE ? ESCAPE '\\'`).join(' OR ');
        const sql = `SELECT name_zh, description${hasInc ? ', incremental_state_prompt_en' : ''} FROM costumes
          WHERE ${whereSql}
          ORDER BY id DESC LIMIT 4`;
        for (const term of eraTerms.slice(0, 3)) {
          const pat = likePattern(term);
          const rows = this.db.prepare(sql).all(...costumeWhereCols.map(() => pat)) as Row[];
          for (const r of rows) {
            const name = text(r['name_zh']);
            const desc = text(r['description']);
            if (name && desc) {
              const inc = hasInc ? text(r['incremental_state_prompt_en']) : null;
              addWp(`【服饰考据·${name}】${desc}${inc ? ` (${inc})` : ''}`);
            }
          }
        }
      }
    }
    if (this.tableExists('props')) {
      const hasPrompt = this.has('props', 'prompt_zh');
      const hasDistinct = this.has('props', 'distinct_name_zh');
      const propWhereCols = [
        ...(['cat_secondary', 'applicable_scene', 'name', 'category'].filter((col) =>
          this.has('props', col),
        )),
        ...(hasDistinct ? ["COALESCE(distinct_name_zh, '')"] : []),
      ];
      if (propWhereCols.length > 0) {
        const whereSql = propWhereCols.map((col) => `${col} LIKE ? ESCAPE '\\'`).join(' OR ');
        const sql = `SELECT ${hasDistinct ? 'COALESCE(distinct_name_zh, name)' : 'name'} AS pname, ${hasPrompt ? 'COALESCE(prompt_zh, applicable_scene)' : 'applicable_scene'} AS pdesc
          FROM props WHERE ${whereSql} ORDER BY id DESC LIMIT 4`;
        for (const term of eraTerms.slice(0, 3)) {
          const pat = likePattern(term);
          const rows = this.db.prepare(sql).all(...propWhereCols.map(() => pat)) as Row[];
          for (const r of rows) {
            const pname = text(r['pname']);
            const pdesc = text(r['pdesc']);
            if (pname && pdesc) addWp(`【道具考据·${pname}】${pdesc}`);
          }
        }
      }
    }

    const spatialSceneAnchors: string[] = [];
    const seenSc = new Set<string>();
    if (this.tableExists('scenes')) {
      const hasSpatial = this.has('scenes', 'spatial_anchor_prompt_zh');
      const hasDistinctLoc = this.has('scenes', 'distinct_location_zh');
      const sceneWhereCols = [
        ...(['cat_secondary', 'worldview', 'location_tag', 'style'].filter((col) =>
          this.has('scenes', col),
        )),
        ...(hasSpatial ? ["COALESCE(spatial_anchor_prompt_zh, '')"] : []),
      ];
      if (sceneWhereCols.length > 0) {
        const whereSql = sceneWhereCols.map((col) => `${col} LIKE ? ESCAPE '\\'`).join(' OR ');
        const hasOverhead = this.has('scenes', 'overhead_layout_anchor');
        const trackSql = track && this.has('scenes', 'format_track')
          ? " AND COALESCE(format_track, 'universal') IN ('universal', ?)"
          : '';
        const trackArgs = trackSql ? [track] : [];
        const select = `SELECT ${hasDistinctLoc ? 'COALESCE(distinct_location_zh, location_tag)' : 'location_tag'} AS sname,
          ${hasSpatial ? 'COALESCE(spatial_anchor_prompt_zh, environment)' : 'environment'} AS sanchor${hasOverhead ? ', overhead_layout_anchor' : ''} FROM scenes`;
        const exactCols = ['cat_secondary', 'worldview'].filter((col) => this.has('scenes', col));
        const exactGroups = [...new Set(eraTerms)].filter((term) =>
          V6_SCENE_WORLDS.some((group) => group === term),
        );
        const addScenes = (rows: Row[]): void => {
          for (const r of rows) {
            const sname = text(r['sname']);
            const sanchor = text(r['sanchor']);
            if (sname && sanchor) {
              const overhead = text(r['overhead_layout_anchor']);
              const line = `【场景空间·${sname}】${sanchor}${overhead ? `｜鸟瞰机位：${overhead}` : ''}`;
              if (!seenSc.has(line) && spatialSceneAnchors.length < 4) {
                seenSc.add(line);
                spatialSceneAnchors.push(line);
              }
            }
          }
        };
        if (exactCols.length > 0 && exactGroups.length > 0) {
          const exactSql = exactCols.map((col) => `${col} = ?`).join(' OR ');
          for (const group of exactGroups) {
            addScenes(this.db.prepare(`${select} WHERE (${exactSql})${trackSql} ORDER BY id DESC LIMIT 3`)
              .all(...exactCols.map(() => group), ...trackArgs) as Row[]);
          }
        }
        if (spatialSceneAnchors.length === 0) {
          const statement = this.db.prepare(`${select} WHERE (${whereSql})${trackSql} ORDER BY id DESC LIMIT 3`);
          const legacyGroup = [
            ...(['中国历史·两宋', '中国历史·明代', '中国历史·清代'].some(
              (group) => exactGroups.includes(group),
            ) ? ['中国历史·两宋与明清'] : []),
            ...(['东方仙侠与神话秘境', '传统武侠与江湖胜景', '中式民俗与志怪诡境'].some(
              (group) => exactGroups.includes(group),
            ) ? ['仙侠武侠与中式民俗'] : []),
          ];
          for (const term of [...eraTerms.slice(0, 3), ...legacyGroup]) {
            addScenes(statement.all(...sceneWhereCols.map(() => likePattern(term)), ...trackArgs) as Row[]);
          }
        }
      }
    }
    return { wardrobeAndPropAnchors, spatialSceneAnchors };
  }

  /** Read and cache all structured entries from v2.0.0 `director_facs_catalog` when present. */
  facsCatalog(): Record<string, unknown>[] {
    if (this.facsCatalogCache !== null) return this.facsCatalogCache;
    if (!this.tableExists('director_facs_catalog') || !this.has('director_facs_catalog', 'payload_json')) {
      this.facsCatalogCache = [];
      return this.facsCatalogCache;
    }
    const rows = this.db
      .prepare('SELECT payload_json FROM director_facs_catalog')
      .all() as { payload_json: unknown }[];
    const items: Record<string, unknown>[] = [];
    for (const row of rows) {
      const parsed = parseJson(row.payload_json);
      if (isRecord(parsed)) items.push(parsed);
      else if (Array.isArray(parsed)) {
        for (const entry of parsed) if (isRecord(entry)) items.push(entry);
      }
    }
    this.facsCatalogCache = items;
    return items;
  }

  /** Match top `director_facs_catalog` entries whose label or keywords occur in the brief. */
  matchFacsCatalog(brief: string, limit = 6): Record<string, unknown>[] {
    const query = brief.trim();
    const catalog = this.facsCatalog();
    if (!query || catalog.length === 0) return [];
    const termOccurs = (term: string): boolean => {
      const trimmed = term.trim();
      if (trimmed.length < 2) return false;
      if (/^[A-Za-z0-9_-]+$/u.test(trimmed)) {
        const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
        return new RegExp(`(?<![A-Za-z0-9])${escaped}(?![A-Za-z0-9])`, 'iu').test(query);
      }
      return query.includes(trimmed);
    };
    const scored: { item: Record<string, unknown>; score: number; index: number }[] = [];
    catalog.forEach((item, index) => {
      let score = 0;
      const label = text(item['label']) ?? text(item['name']);
      if (label && termOccurs(label)) score += 10;
      const rawKeywords = item['keywords'];
      const keywords = Array.isArray(rawKeywords)
        ? rawKeywords.flatMap((k) => (typeof k === 'string' ? [k] : []))
        : typeof rawKeywords === 'string'
          ? rawKeywords.split(/[，,；;、|/]+/u)
          : [];
      const seenKw = new Set<string>();
      for (const kw of keywords) {
        const trimmed = kw.trim();
        if (!trimmed || trimmed === label || seenKw.has(trimmed)) continue;
        if (termOccurs(trimmed)) {
          seenKw.add(trimmed);
          score += 5;
        }
      }
      if (score > 0) scored.push({ item, score, index });
    });
    scored.sort((a, b) => b.score - a.score || a.index - b.index);
    return scored.slice(0, limit).map((entry) => entry.item);
  }

  // ---------------------------------------------------------------- verification

  /** Read-only integrity check: PRAGMA integrity_check, the row counts of the manifest, and the database hash. */
  async verify(): Promise<ReferenceLibraryVerification> {
    const integrity = this.db.pragma('integrity_check') as { integrity_check: string }[];
    const integrityMessage = integrity.map((row) => row.integrity_check).join('; ');
    const integrityOk = integrityMessage === 'ok';
    const manifest = this.manifest;
    const tables: ReferenceTableCheck[] = Object.entries(manifest?.tables ?? {}).map(
      ([table, expected]) => {
        const actual = this.tableExists(table) ? this.countRows(table) : null;
        return { table, expected, actual, ok: actual === expected };
      },
    );
    let databaseHashOk: boolean | null = null;
    const expectedHash = manifest?.database?.sha256;
    if (expectedHash)
      databaseHashOk = (await sha256File(join(this.directory, DATABASE_FILE))) === expectedHash;
    let searchIndexOk: boolean | null = null;
    const expectedFts = manifest?.fts?.total_rows;
    if (expectedFts !== undefined)
      searchIndexOk = this.searchAvailable && this.countRows(SEARCH_TABLE) === expectedFts;
    const ok =
      integrityOk &&
      tables.every((table) => table.ok) &&
      databaseHashOk !== false &&
      searchIndexOk !== false;
    return { integrityOk, integrityMessage, databaseHashOk, tables, searchIndexOk, ok };
  }
}

const httpOnly = (value: string | null): string | null =>
  value !== null && /^https?:\/\//i.test(value) ? value : null;

function readManifest(directory: string): ReferenceManifest | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(join(directory, MANIFEST_FILE), 'utf8'));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

async function sha256File(path: string): Promise<string> {
  const hash = createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(path);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', resolve);
  });
  return hash.digest('hex');
}
