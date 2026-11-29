/**
 * Stateful in-memory stand-in for the Preload methods the 数据库 uses: the Library Catalog, the
 * Global → Project use / compare / explicit sync, and the dedicated libraries' domain models. It
 * keeps the rules the page relies on (generic fields are replaced as a whole, a repeated use is
 * refused, a read-only project refuses writes). Test support only.
 */
import { vi } from 'vitest';
import type {
  LibraryCategoryDto,
  LibraryEntryDetailDto,
  LibraryKeyDto,
} from '@hairuibo/ipc-contracts';
import type {
  Action,
  DialogueTimelineDTO,
  Expression,
  FACSExtensionSet,
  FACSUnit,
  GlobalSceneTemplate,
} from '@hairuibo/shared-types';
import { LIBRARIES } from '../library-meta';

const NOW = '2026-10-21T00:00:00.000Z';

export interface FakeEntry {
  id: string;
  libraryKey: LibraryKeyDto;
  entryType: string;
  categoryId: string | null;
  name: string;
  description: string | null;
  sourceIdentity: 'OFFICIAL' | 'USER_CREATED';
  fields: Record<string, unknown>;
  tags: { namespace: string; tag: string }[];
}

interface FakeBinding {
  bindingId: string;
  sourceEntryId: string;
  status: string;
  snapshot: {
    name: string;
    description: string | null;
    entryType: string;
    fields: Record<string, unknown>;
  };
}

const ENTRY_TYPE: Readonly<Record<LibraryKeyDto, string>> = {
  ACTION: 'ACTION',
  EXPRESSION: 'EXPRESSION',
  SCENE: 'SCENE_TEMPLATE',
  SHOT: 'SHOT',
  LIGHTING: 'LIGHTING',
  COSTUME: 'COSTUME',
  PROP: 'PROP',
  SOUND: 'SOUND',
  IDIOM: 'IDIOM',
  DIALOGUE: 'DIALOGUE',
};

export interface FakeWork {
  storyId: string;
  projectId: string;
  title: string;
  category: null;
  locked: boolean;
  collectionId: null;
  inPortfolio: boolean;
  createdAt: string;
  updatedAt: string;
}
export interface FakeWorkEntry {
  id: string;
  projectId: string;
  workId: string;
  libraryKey: LibraryKeyDto;
  categoryPath: string[];
  name: string;
  description: string | null;
  fields: Record<string, string>;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createFakeDatabaseApi(options: { readOnly: boolean }) {
  let counter = 0;
  const next = (prefix: string): string => `${prefix}-${(counter += 1)}`;
  const categories: (Omit<LibraryCategoryDto, 'children' | 'entryCount' | 'totalEntryCount'> & {
    parentId: string | null;
  })[] = [];
  const entries: FakeEntry[] = [];
  const bindings: FakeBinding[] = [];
  const actions: Action[] = [];
  const expressions: Expression[] = [];
  const sceneTemplates: GlobalSceneTemplate[] = [];
  const dialogues = new Map<string, DialogueTimelineDTO>();
  const facsUnits: FACSUnit[] = [];
  // the work registry the shared modules read, and the entries a work owns in the libraries
  const works: FakeWork[] = [];
  const workEntries: FakeWorkEntry[] = [];
  const normalizeName = (value: string): string =>
    value.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase();
  const seedWork = (title: string): FakeWork => {
    const work: FakeWork = {
      storyId: next('work'),
      projectId: 'p-1',
      title,
      category: null,
      locked: false,
      collectionId: null,
      inPortfolio: false,
      createdAt: NOW,
      updatedAt: NOW,
    };
    works.push(work);
    return work;
  };
  const facsSets: FACSExtensionSet[] = [];
  const differences = new Map<
    string,
    { field: string; changeType: string; sourceValue: unknown; targetValue: unknown }[]
  >();
  const available = new Map<string, string[]>();
  let projectId = 'p-1';

  const refuse = (message: string): never => {
    throw new Error(message);
  };
  const writable = (): void => {
    if (options.readOnly) refuse('当前项目以只读方式打开，不能修改');
  };

  const seedCategory = (
    libraryKey: LibraryKeyDto,
    name: string,
    parentId: string | null = null,
  ): string => {
    const parent = categories.find((item) => item.id === parentId);
    const created = {
      id: next('cat'),
      libraryKey,
      parentId,
      depth: (parent?.depth ?? 0) + 1,
      name,
      origin: 'SYSTEM' as const,
      sortOrder: categories.length,
    };
    categories.push(created);
    return created.id;
  };

  const seedEntry = (
    libraryKey: LibraryKeyDto,
    name: string,
    extra: Partial<Omit<FakeEntry, 'id' | 'libraryKey' | 'name'>> = {},
  ): FakeEntry => {
    const created: FakeEntry = {
      id: next('entry'),
      libraryKey,
      entryType: ENTRY_TYPE[libraryKey],
      categoryId: null,
      name,
      description: null,
      sourceIdentity: 'OFFICIAL',
      fields: {},
      tags: [],
      ...extra,
    };
    entries.push(created);
    return created;
  };

  const summary = (
    entry: FakeEntry,
  ): Omit<
    LibraryEntryDetailDto,
    'categoryPath' | 'fields' | 'tags' | 'expressionRefs' | 'actionRefs'
  > => ({
    id: entry.id,
    libraryKey: entry.libraryKey,
    entryType: entry.entryType,
    categoryId: entry.categoryId,
    name: entry.name,
    description: entry.description,
    sourceIdentity: entry.sourceIdentity,
    createdAt: NOW,
    updatedAt: NOW,
  });

  const pathOf = (categoryId: string | null): string[] => {
    const path: string[] = [];
    let current = categoryId;
    while (current !== null) {
      const node = categories.find((item) => item.id === current);
      if (!node) break;
      path.unshift(node.name);
      current = node.parentId;
    }
    return path;
  };

  const refs = (
    value: unknown,
    libraryKey: LibraryKeyDto,
  ): { id: string; name: string | null; missing: boolean }[] =>
    (Array.isArray(value) ? (value as string[]) : []).map((id) => {
      const found = entries.find((entry) => entry.id === id && entry.libraryKey === libraryKey);
      return { id, name: found?.name ?? null, missing: found === undefined };
    });

  const detail = (entry: FakeEntry): LibraryEntryDetailDto => ({
    ...summary(entry),
    categoryPath: pathOf(entry.categoryId),
    fields: entry.fields,
    tags: entry.tags,
    expressionRefs: refs(entry.fields['expressionRefs'], 'EXPRESSION'),
    actionRefs: refs(entry.fields['actionRefs'], 'ACTION'),
  });

  const tree = (libraryKey: LibraryKeyDto): LibraryCategoryDto[] => {
    const build = (parentId: string | null): LibraryCategoryDto[] =>
      categories
        .filter((item) => item.libraryKey === libraryKey && item.parentId === parentId)
        .map((item) => {
          const children = build(item.id);
          const entryCount = entries.filter((entry) => entry.categoryId === item.id).length;
          return {
            ...item,
            entryCount,
            totalEntryCount:
              entryCount + children.reduce((sum, child) => sum + child.totalEntryCount, 0),
            children,
          };
        });
    return build(null);
  };

  const record = (binding: FakeBinding): unknown => ({
    binding: {
      id: binding.bindingId,
      projectId,
      sourceEntryId: binding.sourceEntryId,
      relationshipType: 'COPY',
    },
    workScope: { scopeType: 'PROJECT', scopeId: projectId },
    status: binding.status,
    snapshot: {
      // The real snapshot serializes the entry as `entryRecord` (and repeats some of it flat).
      snapshotPayload: JSON.stringify({
        snapshotSchemaVersion: 'hairuibo-database-entry-snapshot/2',
        entryRecord: {
          entryType: binding.snapshot.entryType,
          name: binding.snapshot.name,
          description: binding.snapshot.description,
          contentJson: JSON.stringify({ schema: 1, fields: binding.snapshot.fields }),
        },
        name: binding.snapshot.name,
        category: binding.snapshot.entryType,
      }),
    },
  });

  const api = {
    getLibraryOverview: vi.fn(async () => ({
      libraries: LIBRARIES.map((library) => ({
        key: library.key,
        nameZh: library.name,
        kind: library.fields.length > 0 ? 'GENERIC' : 'DEDICATED',
        hasWorkGroups: library.hasWorkGroups,
        categoryCount: categories.filter((item) => item.libraryKey === library.key).length,
        entryCount: entries.filter((entry) => entry.libraryKey === library.key).length,
      })),
    })),
    getLibraryCategoryTree: vi.fn(async (request: { libraryKey: LibraryKeyDto }) => ({
      libraryKey: request.libraryKey,
      categories: tree(request.libraryKey),
    })),
    listLibraryEntries: vi.fn(
      async (request: {
        libraryKey: LibraryKeyDto;
        categoryId?: string;
        includeDescendants?: boolean;
      }) => {
        const found = entries.filter(
          (entry) =>
            entry.libraryKey === request.libraryKey &&
            (request.categoryId === undefined || entry.categoryId === request.categoryId),
        );
        return { entries: found.map(summary), total: found.length };
      },
    ),
    getLibraryEntry: vi.fn(async (request: { entryId: string }) => {
      const found = entries.find((entry) => entry.id === request.entryId);
      if (!found) return refuse('条目不存在');
      return detail(found);
    }),
    createLibraryEntry: vi.fn(
      async (request: {
        libraryKey: LibraryKeyDto;
        categoryId?: string | null;
        name: string;
        description?: string | null;
        fields?: Record<string, unknown>;
        tags?: { namespace?: string; tag: string }[];
      }) => {
        const created = seedEntry(request.libraryKey, request.name, {
          categoryId: request.categoryId ?? null,
          description: request.description ?? null,
          fields: request.fields ?? {},
          tags: (request.tags ?? []).map((t) => ({ namespace: t.namespace ?? '', tag: t.tag })),
          sourceIdentity: 'USER_CREATED',
        });
        return detail(created);
      },
    ),
    updateLibraryEntry: vi.fn(
      async (request: {
        entryId: string;
        categoryId?: string | null;
        name?: string;
        description?: string | null;
        fields?: Record<string, unknown>;
      }) => {
        const found = entries.find((entry) => entry.id === request.entryId);
        if (!found) return refuse('条目不存在');
        if (found.sourceIdentity === 'OFFICIAL') refuse('官方条目不能修改或删除');
        if (request.name !== undefined) found.name = request.name;
        if (request.description !== undefined) found.description = request.description;
        if (request.fields !== undefined) found.fields = request.fields;
        if (request.categoryId !== undefined) found.categoryId = request.categoryId;
        return detail(found);
      },
    ),
    setLibraryEntryCategory: vi.fn(
      async (request: { entryId: string; categoryId: string | null }) => {
        const found = entries.find((entry) => entry.id === request.entryId);
        if (!found) return refuse('条目不存在');
        found.categoryId = request.categoryId;
        return detail(found);
      },
    ),
    createDbEntry: vi.fn(
      async (request: {
        category: string;
        name: string;
        description?: string;
        sourceIdentity?: string;
      }) => {
        const key = (request.category === 'SCENE_TEMPLATE' ? 'SCENE' : request.category) as LibraryKeyDto;
        const created = seedEntry(key, request.name, {
          description: request.description ?? null,
          sourceIdentity: request.sourceIdentity === 'OFFICIAL' ? 'OFFICIAL' : 'USER_CREATED',
        });
        return {
          ...summary(created),
          contentJson: null,
          sourceType: null,
          sourceVersion: null,
          sourceFingerprint: null,
          isBuiltIn: 0,
          sortOrder: 0,
          metadata: null,
        };
      },
    ),
    updateDbEntry: vi.fn(
      async (request: { id: string; name?: string; description?: string | null }) => {
        const found = entries.find((entry) => entry.id === request.id);
        if (!found) return refuse('条目不存在');
        if (request.name !== undefined) found.name = request.name;
        if (request.description !== undefined) found.description = request.description;
        return summary(found);
      },
    ),
    createAction: vi.fn(
      async (request: {
        entryId?: string;
        name: string;
        description?: string;
        category?: string;
        bodyRegion?: string;
        mode?: 'SINGLE' | 'SEQUENCE';
        promptDescription?: string;
        emotionContext?: string;
      }) => {
        const created = {
          id: next('act'),
          entryId: request.entryId ?? null,
          name: request.name,
          description: request.description ?? null,
          category: request.category ?? null,
          bodyRegion: request.bodyRegion ?? null,
          mode: request.mode ?? 'SINGLE',
          bodyParts: [],
          emotionContext: request.emotionContext ?? null,
          promptDescription: request.promptDescription ?? null,
          isBuiltIn: 0,
        } as unknown as Action;
        actions.push(created);
        return created;
      },
    ),
    updateAction: vi.fn(async (request: { id: string; name?: string; promptDescription?: string }) => {
      const found = actions.find((a) => a.id === request.id);
      if (!found) return refuse('动作不存在');
      return Object.assign(found, request);
    }),
    createActionSequence: vi.fn(async (request: { actionId: string; duration?: number }) => ({
      id: next('seq'),
      actionId: request.actionId,
      duration: request.duration ?? 1500,
    })),
    createActionPhase: vi.fn(
      async (request: {
        sequenceId: string;
        name: string;
        orderIndex: number;
        startTime: number;
        endTime: number;
      }) => ({
        id: next('phase'),
        ...request,
      }),
    ),
    createExpression: vi.fn(
      async (request: { entryId?: string; name: string; category?: string; promptDescription?: string }) => {
        const created = {
          id: next('expr'),
          entryId: request.entryId ?? null,
          name: request.name,
          category: request.category ?? null,
          promptDescription: request.promptDescription ?? null,
          isBuiltIn: 0,
        } as unknown as Expression;
        expressions.push(created);
        return created;
      },
    ),
    updateExpression: vi.fn(async (request: { id: string; name?: string }) => {
      const found = expressions.find((e) => e.id === request.id);
      if (!found) return refuse('表情不存在');
      return Object.assign(found, request);
    }),
    createGlobalSceneTemplate: vi.fn(async (request: { name: string; description?: string }) => {
      const dbEntry = seedEntry('SCENE', request.name, {
        description: request.description ?? null,
        sourceIdentity: 'USER_CREATED',
      });
      const template = {
        id: next('tpl'),
        entryId: dbEntry.id,
        name: request.name,
        description: request.description ?? null,
      } as unknown as GlobalSceneTemplate;
      sceneTemplates.push(template);
      return { template };
    }),
    updateGlobalSceneTemplate: vi.fn(async (request: { id: string; name?: string }) => ({
      id: request.id,
      name: request.name ?? '',
    })),
    workScopeListBindings: vi.fn(async () => ({
      records: bindings.map(record),
      total: bindings.length,
    })),
    workScopeCopy: vi.fn(async (request: { sourceEntryId: string; scopeId: string }) => {
      writable();
      if (bindings.some((binding) => binding.sourceEntryId === request.sourceEntryId)) {
        refuse('这个条目已经在项目中');
      }
      const source = entries.find((entry) => entry.id === request.sourceEntryId);
      if (!source) return refuse('条目不存在');
      const created: FakeBinding = {
        bindingId: next('bind'),
        sourceEntryId: source.id,
        status: 'CURRENT',
        snapshot: {
          name: source.name,
          description: source.description,
          entryType: source.entryType,
          fields: { ...source.fields },
        },
      };
      bindings.push(created);
      return record(created);
    }),
    workScopeCompareBinding: vi.fn(async (request: { sourceEntryId: string }) => {
      const found = differences.get(request.sourceEntryId) ?? [];
      return { isIdentical: found.length === 0, differences: found };
    }),
    syncResolveStatus: vi.fn(async (request: { sourceEntryId: string }) => ({
      sourceEntryId: request.sourceEntryId,
      status:
        bindings.find((item) => item.sourceEntryId === request.sourceEntryId)?.status ?? 'CURRENT',
      needsDecision: true,
      availableDecisions: available.get(request.sourceEntryId) ?? ['KEEP_CURRENT', 'DISCONNECT'],
    })),
    syncExecuteDecision: vi.fn(async (request: { sourceEntryId: string; decision: string }) => {
      writable();
      const found = bindings.find((item) => item.sourceEntryId === request.sourceEntryId);
      const source = entries.find((entry) => entry.id === request.sourceEntryId);
      if (!found || !source) return refuse('项目事实不存在');
      if (request.decision === 'UPDATE') {
        found.snapshot = {
          name: source.name,
          description: source.description,
          entryType: source.entryType,
          fields: { ...source.fields },
        };
        found.status = 'CURRENT';
      }
      if (request.decision === 'DISCONNECT') found.status = 'DISCONNECTED';
      return { decision: request.decision, status: found.status };
    }),
    listActions: vi.fn(async () => [...actions]),
    listExpressions: vi.fn(async () => [...expressions]),
    listGlobalSceneTemplates: vi.fn(async () => [...sceneTemplates]),
    getDialogueCaseByEntryId: vi.fn(
      async (request: { entryId: string }) => dialogues.get(request.entryId)?.dialogueCase ?? null,
    ),
    getDialogueTimeline: vi.fn(async (request: { dialogueCaseId: string }) => {
      const found = [...dialogues.values()].find(
        (item) => item.dialogueCase.id === request.dialogueCaseId,
      );
      if (!found) return refuse('对话案例不存在');
      return found;
    }),
    listWorks: vi.fn(async () => ({ records: [...works] })),
    bindWorkFolder: vi.fn(async (request: { title: string; category?: string }) => {
      const wanted = normalizeName(request.title);
      const found = works.find((work) => normalizeName(work.title) === wanted);
      if (found) return { work: found, created: false };
      const work = seedWork(request.title.trim());
      if (request.category !== undefined) {
        work.locked = true;
        work.inPortfolio = true;
      }
      return { work, created: true };
    }),
    countWorkEntries: vi.fn(async (request: { libraryKey: LibraryKeyDto }) => {
      const counts: Record<string, number> = {};
      for (const entry of workEntries)
        if (entry.libraryKey === request.libraryKey)
          counts[entry.workId] = (counts[entry.workId] ?? 0) + 1;
      return { counts };
    }),
    listWorkEntries: vi.fn(
      async (request: {
        workId: string;
        libraryKey: LibraryKeyDto;
        categoryPath?: string[];
        query?: string;
        limit?: number;
        offset?: number;
      }) => {
        const base = workEntries.filter(
          (entry) => entry.workId === request.workId && entry.libraryKey === request.libraryKey,
        );
        const counts = new Map<string, number>();
        let uncategorized = 0;
        for (const entry of base) {
          const first = entry.categoryPath[0];
          if (first === undefined) uncategorized += 1;
          else counts.set(first, (counts.get(first) ?? 0) + 1);
        }
        const path = request.categoryPath ?? [];
        const needle = request.query?.trim().toLowerCase() ?? '';
        const shown = base.filter(
          (entry) =>
            path.every((part, index) => entry.categoryPath[index] === part) &&
            (needle === '' || entry.name.toLowerCase().includes(needle)),
        );
        const offset = request.offset ?? 0;
        return {
          entries: shown.slice(offset, offset + (request.limit ?? 48)),
          total: shown.length,
          categories: [...counts].map(([name, count]) => ({ name, count })),
          uncategorized,
        };
      },
    ),
    createWorkEntry: vi.fn(
      async (request: {
        workId: string;
        libraryKey: LibraryKeyDto;
        entry: {
          name: string;
          categoryPath?: string[];
          description?: string | null;
          fields?: Record<string, string>;
        };
      }) => {
        const entry: FakeWorkEntry = {
          id: next('we'),
          projectId: 'p-1',
          workId: request.workId,
          libraryKey: request.libraryKey,
          categoryPath: request.entry.categoryPath ?? [],
          name: request.entry.name,
          description: request.entry.description ?? null,
          fields: request.entry.fields ?? {},
          tags: [],
          createdAt: NOW,
          updatedAt: NOW,
        };
        workEntries.push(entry);
        return entry;
      },
    ),
    getWorkEntry: vi.fn(async (request: { entryId: string }) => {
      const found = workEntries.find((entry) => entry.id === request.entryId);
      if (!found) return refuse('作品条目不存在');
      return found;
    }),
    updateWorkEntry: vi.fn(
      async (request: {
        entryId: string;
        entry: {
          name: string;
          categoryPath?: string[];
          description?: string | null;
          fields?: Record<string, string>;
        };
      }) => {
        const found = workEntries.find((entry) => entry.id === request.entryId);
        if (!found) return refuse('作品条目不存在');
        found.name = request.entry.name;
        found.categoryPath = request.entry.categoryPath ?? [];
        found.description = request.entry.description ?? null;
        found.fields = request.entry.fields ?? {};
        return found;
      },
    ),
    checkWorkDelete: vi.fn(async (request: { storyId: string }) => {
      const found = works.find((work) => work.storyId === request.storyId);
      if (!found) return refuse('作品不存在');
      return {
        storyId: found.storyId,
        title: found.title,
        inPortfolio: found.inPortfolio,
        collectionId: found.collectionId,
        acts: 0,
        scenes: 0,
        characters: 0,
        libraryEntries: workEntries.filter((entry) => entry.workId === found.storyId).length,
        content: {},
      };
    }),
    deleteWork: vi.fn(async (request: { storyId: string; acknowledgeImpact: boolean }) => {
      const index = works.findIndex((work) => work.storyId === request.storyId);
      if (index < 0) return refuse('作品不存在');
      const [gone] = works.splice(index, 1);
      for (let at = workEntries.length - 1; at >= 0; at -= 1)
        if (workEntries[at]?.workId === request.storyId) workEntries.splice(at, 1);
      return { storyId: gone?.storyId ?? '', title: gone?.title ?? '' };
    }),
    renameWork: vi.fn(async (request: { storyId: string; title: string }) => {
      const found = works.find((work) => work.storyId === request.storyId);
      if (!found) return refuse('作品不存在');
      found.title = request.title;
      return found;
    }),
    deleteWorkEntry: vi.fn(async (request: { entryId: string }) => {
      const index = workEntries.findIndex((entry) => entry.id === request.entryId);
      if (index >= 0) workEntries.splice(index, 1);
      return {};
    }),
    listFacsUnits: vi.fn(async () => [...facsUnits]),
    listFacsExtensionSets: vi.fn(async () => [...facsSets]),
    // 表情库 › 3D 编辑 (the FACS authoring entry): user expressions and the read-only knowledge seeds
    facsKnowledgeListBuiltInExpressions: vi.fn(async () => ({ ok: true, data: [] })),
    getCurrentProjectId: vi.fn(async () => projectId),
    listAssets: vi.fn(async () => ({ assets: [], total: 0 })),
  };

  return {
    api,
    entries,
    bindings,
    categories,
    actions,
    expressions,
    sceneTemplates,
    dialogues,
    facsUnits,
    facsSets,
    works,
    workEntries,
    seedWork,
    seedCategory,
    seedEntry,
    setProject: (id: string) => {
      projectId = id;
    },
    differ: (
      sourceEntryId: string,
      list: { field: string; changeType: string; sourceValue: unknown; targetValue: unknown }[],
    ) => differences.set(sourceEntryId, list),
    decisions: (sourceEntryId: string, list: string[]) => available.set(sourceEntryId, list),
    /** A project fact that already exists (the entry was used earlier). */
    seedFact: (source: FakeEntry, status = 'CURRENT'): FakeBinding => {
      const created: FakeBinding = {
        bindingId: next('bind'),
        sourceEntryId: source.id,
        status,
        snapshot: {
          name: source.name,
          description: source.description,
          entryType: source.entryType,
          fields: { ...source.fields },
        },
      };
      bindings.push(created);
      return created;
    },
  };
}

export type DatabaseFake = ReturnType<typeof createFakeDatabaseApi>;
