/**
 * In-memory stand-in for the reference library Preload API (the delivered database package, read-only). It answers
 * from a handful of entries, keeps the rules the page relies on (paging, filters by value or "no value", a keyword,
 * thumbnails first, tables delivered empty) and records the calls. Test support only.
 */
import { vi } from 'vitest';
import type {
  ReferenceCategoryNode,
  ReferenceDetailBlock,
  ReferenceEntryDetail,
  ReferenceEntrySummary,
  ReferenceFacet,
  ReferenceImage,
  ReferenceLibraryApi,
  ReferenceLibraryDefinition,
  ReferenceLibraryId,
  ReferenceLibraryStatus,
  ReferenceLibraryTree,
  ReferenceTable,
} from '@hairuibo/ipc-contracts';

const local = (path: string): ReferenceImage => ({
  kind: 'local',
  url: `hairuibo-reflib://library/${path}`,
  path,
  bytes: 1000,
});
const remote: ReferenceImage = {
  kind: 'remote',
  url: 'https://upload.example.org/a.png',
  host: 'upload.example.org',
};

interface Item {
  readonly summary: ReferenceEntrySummary;
  readonly detail: ReferenceEntryDetail;
  readonly values: Record<string, string | null>;
  /** The library and category path the row sits in (the package's taxonomy). */
  readonly library: ReferenceLibraryId;
  readonly path: readonly string[];
}

const provenance: ReferenceEntryDetail['provenance'] = {
  source: '来源名',
  sourceUrl: 'https://example.org/source',
  credit: null,
  license: null,
  notice: null,
};

function item(
  table: ReferenceTable,
  id: number,
  title: string,
  values: Record<string, string | null>,
  extra: {
    tags?: string[];
    image?: ReferenceImage | null;
    images?: ReferenceEntryDetail['images'];
    blocks?: ReferenceDetailBlock[];
    restricted?: boolean;
    provenance?: Partial<ReferenceEntryDetail['provenance']>;
    snippet?: string | null;
    home: readonly [ReferenceLibraryId, ...string[]];
  },
): Item {
  const tags = extra.tags ?? [];
  const [library, ...path] = extra.home;
  return {
    values,
    library,
    path,
    summary: {
      table,
      id,
      source: 'builtin',
      readOnly: true,
      entryId: null,
      title,
      subtitle: null,
      tags,
      snippet: extra.snippet ?? null,
      image: extra.image ?? null,
    },
    detail: {
      table,
      id,
      library,
      categoryPath: path,
      title,
      subtitle: null,
      tags,
      images: extra.images ?? [],
      blocks: extra.blocks ?? [],
      provenance: { ...provenance, ...extra.provenance },
      restricted: extra.restricted === true,
    },
  };
}

/** The Action Units have a page of their own (2D 资料): they are not part of the category tree. */
const FACS_UNITS = 'FACS 动作单元（2D 资料）';

const faceNotice =
  '站方请求不二次分发图片数据本身：本库图片仅限自用整合，导出 / 分享时不得带出 images/face_refs/。';

export function seedItems(): Map<ReferenceTable, Item[]> {
  const items = new Map<ReferenceTable, Item[]>();
  items.set('face_references', [
    item(
      'face_references',
      1,
      '纯脸 · 短发',
      { section_zh: '纯脸', hairstyle_zh: '短发', style_zh: null },
      {
        home: ['COSTUME', '造型库', '纯脸参考', '短发'],
        tags: ['纯脸', '短发'],
        image: local('images/thumbs/face_refs/f1.webp'),
        images: [{ label: '纯脸原图', credit: null, image: local('images/face_refs/f1.png') }],
        restricted: true,
        provenance: { license: 'CC0；站方请求不二次分发', credit: '站方', notice: faceNotice },
      },
    ),
    item(
      'face_references',
      2,
      '造型 · 长发',
      { section_zh: '造型', hairstyle_zh: '长发', style_zh: '波波头' },
      {
        home: ['COSTUME', '造型库', '整体造型', '长发'],
        tags: ['造型', '长发'],
        image: local('images/thumbs/face_refs/s1.webp'),
        images: [{ label: '造型原图', credit: null, image: local('images/face_refs/s1.png') }],
        restricted: true,
        provenance: { license: 'CC0；站方请求不二次分发', credit: '站方', notice: faceNotice },
      },
    ),
    item(
      'face_references',
      3,
      '纯脸 · 中长发',
      { section_zh: '纯脸', hairstyle_zh: '中长发', style_zh: null },
      {
        home: ['COSTUME', '造型库', '纯脸参考', '中长发'],
        tags: ['纯脸', '中长发'],
        image: null,
        restricted: true,
        provenance: { notice: faceNotice },
      },
    ),
  ]);
  items.set('costumes', [
    item(
      'costumes',
      1,
      '旗袍',
      { category: '中国传统', tier: '高定' },
      {
        home: ['COSTUME', '服装', '中国传统'],
        tags: ['中国传统', '高定'],
        image: local('images/thumbs/costumes/c.webp'),
        images: [
          { label: '穿着图', credit: 'Wikimedia', image: local('images/costumes/c.jpg') },
          { label: '平面线稿', credit: 'AI 生成', image: local('images/costumes_flats/c1.webp') },
          { label: '平面参考图', credit: 'AI 生成', image: local('images/costumes_flats/c2.webp') },
        ],
        blocks: [
          {
            kind: 'fields',
            title: null,
            fields: [{ key: 'description', label: '描述', value: '第一行\n第二行', kind: 'long' }],
          },
        ],
      },
    ),
    item(
      'costumes',
      2,
      '西装',
      { category: '西方正装礼服', tier: null },
      { home: ['COSTUME', '服装', '西方正装礼服'], tags: ['西方正装礼服'] },
    ),
  ]);
  items.set('expression_dynamics', [
    item(
      'expression_dynamics',
      1,
      '1 · 忍泪到笑',
      {},
      {
        home: ['EXPRESSION', '动态表情', '由抑到放'],
        image: local('images/expression_instances/dyn_p1.webp'),
        blocks: [
          {
            kind: 'frames',
            title: '三帧序列',
            frames: ['起始', '转折', '终点'].map((stage, index) => ({
              order: index + 1,
              stage,
              label: `相位${index + 1}`,
              recipe: [{ au: 'AU12', intensity: 'C' }],
              hold: '2s',
              image: local(`images/expression_instances/dyn_p${index + 1}.webp`),
              credit: 'AI',
            })),
          },
        ],
      },
    ),
  ]);
  items.set('expression_instances', [
    item(
      'expression_instances',
      1,
      '1 · 中性静息',
      {},
      {
        home: ['EXPRESSION', '静态表情', '中性与空洞'],
        image: local('images/expression_instances/s1.webp'),
      },
    ),
  ]);
  items.set('visual_styles', [
    item(
      'visual_styles',
      1,
      '海盗朋克',
      { applicable_type: '奇幻' },
      { home: ['LIGHTING', '影视光影风格', '现代与写实'], image: remote, tags: ['奇幻'] },
    ),
    item(
      'visual_styles',
      2,
      '本地风格',
      { applicable_type: '写实' },
      {
        home: ['LIGHTING', '影视光影风格', '现代与写实'],
        image: local('images/thumbs/styles/s.webp'),
      },
    ),
  ]);
  items.set('sounds', [
    item(
      'sounds',
      1,
      '雨声',
      { category: '自然天气', license: 'CC0' },
      {
        home: ['SOUND', '自然天气'],
        tags: ['自然天气', 'CC0'],
        blocks: [
          {
            kind: 'fields',
            title: null,
            fields: [
              {
                key: 'source_url',
                label: 'Freesound 原始页面',
                value: 'https://freesound.org/s/1/',
                kind: 'link',
              },
            ],
          },
        ],
        provenance: { license: 'CC0' },
      },
    ),
  ]);
  items.set('expressions', [
    item(
      'expressions',
      1,
      'AU1 · 内侧眉毛上提',
      {},
      {
        home: ['EXPRESSION', FACS_UNITS, '上脸部动作（眉与眼）'],
        tags: [],
        image: local('images/au_units/au1.webp'),
      },
    ),
  ]);
  items.set('actions', [
    item(
      'actions',
      1,
      '咏春拳',
      { category: '中华武术', detail_level: '3' },
      { home: ['ACTION', '中华武术', '咏春'], tags: ['中华武术'], snippet: '守中线连环冲拳' },
    ),
    item(
      'actions',
      2,
      '喝水',
      { category: '日常动作', detail_level: '0' },
      { home: ['ACTION', '日常动作'], tags: ['日常动作'] },
    ),
  ]);
  return items;
}

const FILTERS: Partial<Record<ReferenceTable, { column: string; label: string }[]>> = {
  face_references: [
    { column: 'section_zh', label: '类别' },
    { column: 'hairstyle_zh', label: '发型' },
    { column: 'style_zh', label: '造型风格' },
  ],
  costumes: [
    { column: 'category', label: '大类' },
    { column: 'tier', label: '高奢档次' },
  ],
  actions: [{ column: 'category', label: '大类' }],
  visual_styles: [{ column: 'applicable_type', label: '适用类型' }],
};

export interface ReferenceFake {
  readonly api: ReferenceLibraryApi;
  readonly calls: Record<keyof ReferenceLibraryApi, ReturnType<typeof vi.fn>>;
  setStatus(status: Partial<ReferenceLibraryStatus>): void;
  /** The user's own entries of a library (the federated list puts them first, in the library's first view). */
  setLocal(library: string, entries: { id: string; name: string }[]): void;
}

export function createFakeReferenceApi(
  options: { state?: 'ready' | 'missing' | 'invalid'; items?: Map<ReferenceTable, Item[]> } = {},
): ReferenceFake {
  const items = options.items ?? seedItems();
  const mine = new Map<string, { id: string; name: string }[]>();
  const firstViews: Record<string, ReferenceTable> = {
    ACTION: 'actions',
    EXPRESSION: 'expressions',
    LIGHTING: 'visual_styles',
    COSTUME: 'costumes',
    SOUND: 'sounds',
  };
  let status: ReferenceLibraryStatus = {
    state: options.state ?? 'missing',
    directory: 'D:/db/v1.9',
    directorySource: 'saved',
    defaultDirectory: 'C:/data/reference-library',
    version: options.state === 'ready' ? '1.9' : null,
    schemaVersion: options.state === 'ready' ? '1.9' : null,
    releasedAt: null,
    totalRows: options.state === 'ready' ? 5306 : null,
    searchAvailable: options.state === 'ready',
    imagesAvailable: true,
    message: options.state === 'ready' ? null : '在 D:/db/v1.9 里没有找到 database.db。',
  };
  const LABELS: Partial<Record<ReferenceTable, [string, boolean, boolean]>> = {
    expressions: ['AU 条目', true, true],
    expression_dynamics: ['表情实例（动态）', true, false],
    expression_instances: ['表情实例（静态）', true, false],
    actions: ['动作', true, true],
    visual_styles: ['视觉风格', true, false],
    costumes: ['服装', true, true],
    sounds: ['音效', false, false],
    face_references: ['造型参考', true, true],
  };
  const LIBRARY_NAMES: Record<ReferenceLibraryId, string> = {
    ACTION: '动作库',
    EXPRESSION: '表情库',
    SCENE: '场景库',
    SHOT: '镜头库',
    LIGHTING: '光影库',
    COSTUME: '服装库',
    PROP: '道具库',
    SOUND: '声音库',
    IDIOM: '俗语库',
    DIALOGUE: '对话库',
  };
  /** Categories the product seeds that the package has no rows for yet. */
  const EMPTY_SEEDS: [ReferenceLibraryId, string][] = [['LIGHTING', '布光方案']];
  const definitions = (): ReferenceLibraryDefinition[] =>
    (Object.keys(LIBRARY_NAMES) as ReferenceLibraryId[]).map((id) => ({
      id,
      name: LIBRARY_NAMES[id],
      views: [...items.entries()]
        .filter(([, list]) => list.some((entry) => entry.library === id))
        .map(([table, list]): ReferenceLibraryDefinition['views'][number] => {
          const [label, hasImages, fullText] = LABELS[table] ?? [table, false, false];
          return {
            table,
            label,
            rowCount: list.filter((entry) => entry.library === id).length,
            filters: FILTERS[table] ?? [],
            hasImages,
            fullText,
            emptyText: `${label}在这个版本里还没有内容。`,
          };
        }),
    }));
  const treeOf = (id: ReferenceLibraryId): ReferenceLibraryTree => {
    const roots: ReferenceCategoryNode[] = [];
    const seen = new Map<ReferenceCategoryNode, Set<ReferenceTable>>();
    const walk = (path: readonly string[], table: ReferenceTable | null, count: number): void => {
      let level = roots;
      for (const name of path) {
        let node = level.find((candidate) => candidate.name === name);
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
        node.builtinCount += count;
        if (table !== null) {
          const set = seen.get(node) ?? new Set<ReferenceTable>();
          set.add(table);
          seen.set(node, set);
          node.tables = [...set];
        }
        level = node.children;
      }
    };
    let paged = 0;
    for (const [table, list] of items)
      for (const entry of list)
        if (entry.library === id) {
          if (entry.path[0] === FACS_UNITS) paged += 1;
          else walk(entry.path, table, 1);
        }
    for (const [library, name] of EMPTY_SEEDS) if (library === id) walk([name], null, 0);
    const own = mine.get(id)?.length ?? 0;
    return {
      id,
      name: LIBRARY_NAMES[id],
      builtinCount: roots.reduce((sum, node) => sum + node.builtinCount, 0),
      pagedCount: paged,
      localCount: own,
      categories: roots,
    };
  };
  const inScope = (
    entry: Item,
    scope: { library?: ReferenceLibraryId; category?: readonly string[] },
  ): boolean =>
    (scope.library === undefined || entry.library === scope.library) &&
    (scope.category ?? []).every((name, index) => entry.path[index] === name);

  const calls = {
    STATUS: vi.fn(async () => status),
    VERIFY: vi.fn(async () => ({
      integrityOk: true,
      integrityMessage: 'ok',
      databaseHashOk: true,
      tables: [{ table: 'actions', expected: 2, actual: 2, ok: true }],
      searchIndexOk: true,
      ok: true,
    })),
    CATALOG: vi.fn(async () => ({ libraries: definitions() })),
    TREE: vi.fn(async () => ({
      libraries: (Object.keys(LIBRARY_NAMES) as ReferenceLibraryId[]).map(treeOf),
    })),
    ENTRIES: vi.fn(
      async (request: {
        library: ReferenceLibraryId;
        category?: string[];
        table?: ReferenceTable;
        source?: 'all' | 'builtin' | 'local';
        query?: string;
        filters?: { column: string; values: (string | null)[] }[];
        page?: number;
        pageSize?: number;
      }) => {
        const category = request.category ?? [];
        let list = [...items.values()]
          .flat()
          .filter(
            (entry) =>
              entry.path[0] !== FACS_UNITS &&
              inScope(entry, { library: request.library, category }) &&
              (request.table === undefined || entry.summary.table === request.table),
          );
        for (const filter of request.filters ?? [])
          list = list.filter((entry) =>
            filter.values.includes(entry.values[filter.column] ?? null),
          );
        const query = request.query?.trim();
        if (query) list = list.filter((entry) => entry.summary.title.includes(query));
        const structured = (request.filters ?? []).some((filter) => filter.values.length > 0);
        const home = firstViews[request.library] ?? 'actions';
        // the user's own entries sit at the library's root (no counterpart category among the user's own here)
        const own =
          request.source !== undefined &&
          request.source !== 'builtin' &&
          request.table === undefined &&
          !structured &&
          category.length === 0
            ? (mine.get(request.library) ?? []).filter(
                (entry) => !query || entry.name.includes(query),
              )
            : [];
        const ownSummaries: ReferenceEntrySummary[] = own.map((entry) => ({
          table: home,
          id: 0,
          source: 'local' as const,
          readOnly: false,
          entryId: entry.id,
          title: entry.name,
          subtitle: null,
          tags: ['我的自建'],
          snippet: null,
          image: null,
        }));
        const all =
          request.source === 'local'
            ? ownSummaries
            : [...ownSummaries, ...list.map((entry) => entry.summary)];
        const pageSize = request.pageSize ?? 40;
        const page = request.page ?? 0;
        return {
          library: request.library,
          category,
          total: all.length,
          page,
          pageSize,
          entries: all.slice(page * pageSize, (page + 1) * pageSize),
        };
      },
    ),
    FACETS: vi.fn(
      async (request: {
        table: ReferenceTable;
        library?: ReferenceLibraryId;
        category?: string[];
      }) => {
        const list = (items.get(request.table) ?? []).filter((entry) =>
          inScope(entry, {
            ...(request.library ? { library: request.library } : {}),
            category: request.category ?? [],
          }),
        );
        const facets: ReferenceFacet[] = (FILTERS[request.table] ?? []).map((filter) => {
          const counts = new Map<string | null, number>();
          for (const entry of list) {
            const value = entry.values[filter.column] ?? null;
            counts.set(value, (counts.get(value) ?? 0) + 1);
          }
          return {
            column: filter.column,
            label: filter.label,
            values: [...counts.entries()].map(([value, count]) => ({
              value,
              label: value === null ? '（无）' : value,
              count,
            })),
          };
        });
        return { table: request.table, facets };
      },
    ),
    LIST: vi.fn(
      async (request: {
        table: ReferenceTable;
        source?: 'all' | 'builtin' | 'local';
        query?: string;
        filters?: { column: string; values: (string | null)[] }[];
        page?: number;
        pageSize?: number;
      }) => {
        let list = items.get(request.table) ?? [];
        for (const filter of request.filters ?? [])
          list = list.filter((entry) =>
            filter.values.includes(entry.values[filter.column] ?? null),
          );
        const query = request.query?.trim();
        if (query) list = list.filter((entry) => entry.summary.title.includes(query));
        const pageSize = request.pageSize ?? 40;
        const page = request.page ?? 0;
        // the federated list: the user's own entries of the library first, in its first view, when no structured filter is set
        const library = Object.entries(firstViews).find(
          ([, table]) => table === request.table,
        )?.[0];
        const structured = (request.filters ?? []).some((filter) => filter.values.length > 0);
        const own =
          request.source !== undefined && request.source !== 'builtin' && library && !structured
            ? (mine.get(library) ?? []).filter((entry) => !query || entry.name.includes(query))
            : [];
        const ownSummaries = own.map((entry) => ({
          table: request.table,
          id: 0,
          source: 'local' as const,
          readOnly: false,
          entryId: entry.id,
          title: entry.name,
          subtitle: null,
          tags: ['我的自建'],
          snippet: null,
          image: null,
        }));
        const all = [...ownSummaries, ...list.map((entry) => entry.summary)];
        return {
          table: request.table,
          total: all.length,
          page,
          pageSize,
          entries: all.slice(page * pageSize, (page + 1) * pageSize),
        };
      },
    ),
    GET: vi.fn(async (request: { table: ReferenceTable; id: number }) => {
      const found = (items.get(request.table) ?? []).find(
        (entry) => entry.summary.id === request.id,
      );
      return found ? found.detail : null;
    }),
    SEARCH: vi.fn(async (request: { query: string }) => {
      const hits = [...items.entries()].flatMap(([table, list]) =>
        list
          .filter((entry) => entry.summary.title.includes(request.query))
          .map((entry) => ({
            table,
            library: entry.library,
            id: entry.summary.id,
            title: entry.summary.title,
            subtitle: null,
            image: entry.summary.image,
          })),
      );
      return {
        query: request.query,
        mode: Array.from(request.query).length >= 3 ? ('full-text' as const) : ('like' as const),
        total: hits.length,
        page: 0,
        pageSize: 60,
        hits,
        perTable: [...new Set(hits.map((hit) => hit.table))].map((table) => ({
          table,
          count: hits.filter((hit) => hit.table === table).length,
        })),
      };
    }),
    CHECK_UPDATE: vi.fn(async () => '9.0.0'),
    DOWNLOAD: vi.fn(async () => {
      status = {
        ...status,
        state: 'ready',
        directory: 'C:/data/reference-library-v9.0.0',
        version: '9.0.0',
        totalRows: 8537,
        searchAvailable: true,
        message: null,
      };
      return status;
    }),
    CHOOSE_DIRECTORY: vi.fn(async () => {
      status = {
        ...status,
        state: 'ready',
        version: '1.9',
        totalRows: 5306,
        searchAvailable: true,
        message: null,
      };
      return status;
    }),
    RESET_DIRECTORY: vi.fn(async () => {
      status = {
        ...status,
        state: 'missing',
        directorySource: 'default',
        version: null,
        message: '还没有资料库数据包。',
      };
      return status;
    }),
    BRIEF_HITS: vi.fn(async () => ({ available: true, packageVersion: '1.9', hits: [] })),
  };
  return {
    api: calls,
    calls,
    setStatus: (patch) => {
      status = { ...status, ...patch };
    },
    setLocal: (library, entries) => {
      mine.set(library, entries);
    },
  };
}
