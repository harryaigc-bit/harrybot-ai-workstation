/**
 * Stateful stand-in for the Preload methods the 提示词 page uses: the prompt workspace (load, build
 * context, generate, compile, save, adopt, edit), model and source options, the project context and
 * the file import. It keeps the rules the page relies on: versions belong to the configuration that
 * made them, an edit creates a new protected version, a read-only project refuses writes, a generation
 * needs a planning model. No model is called. Test support only.
 */
import { vi } from 'vitest';

export interface FakeVersion {
  configuration?: Record<string, unknown>;
  id: string;
  version: number;
  prompt: string;
  stale: boolean;
  userEdited: boolean;
  profile: 'MOVIE' | 'SHORT_DRAMA' | undefined;
  /** The variant (segment) the version belongs to; one shared key when omitted. */
  variantKey?: string;
  /** The Core Shot this version was compiled from. */
  shotId?: string;
  /** The plan it was compiled from (the Director IR it carries, as the real one does). */
  sourceDirectorIR?: {
    legacy: { metadata: { contentFingerprint: string }; [key: string]: unknown };
  };
}

export interface FakePromptOptions {
  readonly readOnly?: boolean;
  /** No planning model configured (the default of a fresh install). */
  readonly planning?: boolean;
  readonly unavailableModels?: Readonly<Record<string, string>>;
  readonly registered?: readonly string[];
}

const REGISTERED = [
  'minimax_h3',
  'seedance_2_0',
  'seedance_2_5',
  'kling_3_0',
  'veo_3_1',
  'google_omni_flash_1_2',
  'runway_gen_4_5',
];

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createFakePromptApi(options: FakePromptOptions = {}) {
  let counter = 0;
  const next = (prefix: string): string => `${prefix}-${(counter += 1)}`;
  const readOnly = options.readOnly === true;
  const project = {
    projectId: 'p-1',
    sessionId: 's-1',
    readOnly,
    projectRoot: '',
    projectDbPath: '',
    openedAt: '',
    projectFormatVersion: 1,
  };

  const state = {
    schemaVersion: 'hairuibo-prompt-workspace/1',
    projectId: 'p-1',
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    } as Record<string, unknown>,
    input: { kind: 'NATURAL_LANGUAGE', text: '' } as Record<string, unknown>,
    controls: {} as Record<string, unknown>,
    selection: { characters: [], assets: [] } as Record<string, unknown>,
    assetSelections: [] as unknown[],
    materialPlacements: [] as unknown[],
    context: null as unknown,
    director: null as unknown,
    executionPackages: [] as unknown[],
  };
  const versions: FakeVersion[] = [];
  const active = new Set<string>();
  let needsRegeneration = false;
  let revision = 0;
  let planning = options.planning === true;
  /** The saved Prompt API as the settings channel reports it (null = not configured). */
  let promptApi: unknown = null;
  /** Reference library entries: hit when the brief contains `matched`, or when referenced with @. */
  const library: {
    table: string;
    id: number;
    library: string;
    title: string;
    matched: string;
  }[] = [];
  /** The user's own library items offered after @ (app database). */
  const own = {
    expressions: [] as { id: string; label: string }[],
    actionSequences: [] as { id: string; label: string }[],
    dialogueCases: [] as { id: string; label: string }[],
    idioms: [] as { id: string; label: string }[],
  };
  // each generation makes a new plan; shot ids are positional, so a new plan reuses them
  let planNumber = 0;
  const planIR = (): NonNullable<FakeVersion['sourceDirectorIR']> => ({
    legacy: {
      ...((
        state.director as {
          planning?: { directorIR?: { legacy?: Record<string, unknown> } };
        } | null
      )?.planning?.directorIR?.legacy ?? {}),
      metadata: { contentFingerprint: `plan-${planNumber}` },
    },
  });
  const assets: { id: string; label: string; mimeType: string; type: string }[] = [];
  const stories: { id: string; label: string; category?: 'MOVIE' | 'SHORT_DRAMA' | null }[] = [];
  const characters: { id: string; label: string; states: never[] }[] = [];
  const scenes: { id: string; label: string }[] = [];
  const importQueue: { id: string; name: string; mimeType: string }[] = [];
  let duplicate = false;

  const view = (): unknown => ({
    revision,
    state: {
      ...state,
      history: {
        needsRegeneration,
        origins: Object.fromEntries(
          versions.map((item) => [
            item.id,
            {
              configuration: {
                ...(item.configuration ?? state.configuration),
                creativeProfile: item.profile,
              },
            },
          ]),
        ),
        core: {
          descriptors: [
            {
              variantKey: 'v-key',
              identity: {
                targetModelId: 'minimax_h3',
                modelVersion: 'h3',
                outputMode: 'x',
                generationMode: 't2v',
              },
              activeVersionId: [...active].at(-1) ?? null,
            },
          ],
          versions: versions.map((item) => ({
            id: item.id,
            shotId: item.shotId ?? null,
            version: item.version,
            prompt: item.prompt,
            stale: item.stale,
            sourceDirectorIR: item.sourceDirectorIR ?? null,
            legacyVersion: {
              variantKey: item.variantKey ?? 'v-key',
              creation: { userEdited: item.userEdited },
            },
          })),
        },
      },
    },
  });

  const writable = (): void => {
    if (readOnly) throw new Error('当前项目以只读方式打开，不能修改');
  };
  const apply = (draft: Record<string, unknown>): void => {
    for (const key of [
      'configuration',
      'input',
      'controls',
      'selection',
      'assetSelections',
      'materialPlacements',
    ]) {
      if (draft[key] !== undefined)
        (state as Record<string, unknown>)[key] = structuredClone(draft[key]);
    }
  };

  const targets = (options.registered ?? REGISTERED).map((id) => ({
    definition: {
      id,
      displayName: id,
      version: id === 'minimax_h3' ? 'h3' : '1',
      defaultOutputMode: 'hairuibo_native_h3',
      supportedOutputModes: [{ id: 'hairuibo_native_h3', displayName: '原生' }],
      supportedGenerationModes: ['t2v', 'i2v', 'fl2v', 'r2v', 'v2v', 'rv2v'],
    },
    compileAvailable: options.unavailableModels?.[id] === undefined && id !== 'runway_gen_4_5',
    unavailableReason: options.unavailableModels?.[id],
    capabilityWarnings: [],
    capability: null,
  }));

  const promptWorkspace = {
    LOAD: vi.fn(async () => view()),
    BUILD_CONTEXT: vi.fn(async (request: { draft: Record<string, unknown> }) => {
      writable();
      apply(request.draft);
      revision += 1;
      return view();
    }),
    PLAN_SEGMENTS: vi.fn(
      async (request: {
        draft: Record<string, unknown>;
        planningModelProfileId: string;
        maxSegmentSeconds?: number;
        syncToPortfolio?: boolean;
      }) => {
        if (!request.planningModelProfileId) throw new Error('请选择可用规划模型。');
        const controls = (request.draft['controls'] as Record<string, unknown> | undefined) ?? {};
        const cap = Math.min(
          30,
          Math.max(
            5,
            Math.round(
              typeof request.maxSegmentSeconds === 'number'
                ? request.maxSegmentSeconds
                : typeof controls['maxSegmentSeconds'] === 'number'
                  ? controls['maxSegmentSeconds']
                  : 15,
            ),
          ),
        );
        const total =
          typeof controls['targetDuration'] === 'number' && controls['targetDuration'] >= 5
            ? Math.round(controls['targetDuration'])
            : Math.min(30, Math.max(12, cap * 2 - 4));
        const segments: { seconds: number; reason: string }[] = [];
        let remaining = total;
        let idx = 1;
        while (remaining > 0) {
          if (remaining <= cap) {
            segments.push({ seconds: remaining, reason: `第${idx}节收束与转场` });
            remaining = 0;
          } else {
            const preferred = Math.max(5, Math.min(cap - (idx % 2 === 1 ? 3 : 1), remaining - 5));
            segments.push({ seconds: preferred, reason: `第${idx}节剧情节点推进` });
            remaining -= preferred;
            idx += 1;
          }
        }
        return {
          totalSeconds: total,
          maxSegmentSeconds: cap,
          requestedByUser: typeof controls['targetDuration'] === 'number',
          segments,
          ...(request.syncToPortfolio !== false
            ? { syncedPortfolio: { changed: true, count: segments.length, totalSeconds: total } }
            : {}),
        };
      },
    ),
    GENERATE: vi.fn(
      async (request: { draft: Record<string, unknown>; planningModelProfileId: string }) => {
        writable();
        if (!request.planningModelProfileId) throw new Error('请选择可用规划模型。');
        apply(request.draft);
        planNumber += 1;
        const config = state.configuration;
        const text = String((state.input as { text?: string }).text ?? '');
        versions.push({
          id: next('ver'),
          version: versions.length + 1,
          prompt: `生成的提示词：${text}`,
          shotId: 'shot-1',
          sourceDirectorIR: planIR(),
          stale: false,
          userEdited: false,
          profile: config['creativeProfile'] as FakeVersion['profile'],
          configuration: structuredClone(config),
        });
        const smart =
          (state.controls as { smartSegmentation?: boolean }).smartSegmentation === true;
        state.director = {
          planning: {
            provenance: { contentFingerprint: `plan-${planNumber}` },
            directorIR: {
              legacy: {
                segments: smart
                  ? [1, 2, 3].map((index) => ({
                      id: `seg-${index}`,
                      order: index,
                      startSeconds: [0, 11, 23][index - 1],
                      durationSeconds: 10 + index,
                      narrativePurpose: `叙事单元 ${index}`,
                      boundaryReason: `第 ${index} 个剧情节拍结束`,
                      shots: [{ id: `shot-${index}` }],
                    }))
                  : [
                      {
                        id: 'seg-1',
                        order: 1,
                        startSeconds: 0,
                        durationSeconds: 10,
                        narrativePurpose: '单段',
                        shots: [{ id: 'shot-1' }],
                      },
                    ],
                subjects: [{ id: 's1', identity: { name: '林见月' } }],
                scene: { environment: '清晨的渡轮站' },
                globalDirection: {
                  narrativePriority: {
                    objective: `叙事目标（计划 ${planNumber}）`,
                    beats: ['等待消息'],
                  },
                  subjectFocus: { characters: ['s1'] },
                  pacing: '先慢后快',
                  cinematographyIntent: { cameraMovements: ['缓慢推进'] },
                  visualStyle: { lighting: ['晨光'] },
                  performanceStyle: { actions: ['收起手机'] },
                  soundStyle: { ambience: ['海浪声'] },
                },
                emotionArcs: [
                  {
                    subjectId: 's1',
                    stages: [
                      { timeStart: 0, timeEnd: 3, emotion: '警觉', intensity: 4 },
                      { timeStart: 3, timeEnd: 6, emotion: '愤怒', intensity: 8 },
                    ],
                  },
                ],
              },
            },
          },
        };
        versions.at(-1)!.sourceDirectorIR = planIR();
        revision += 1;
        return view();
      },
    ),
    COMPILE: vi.fn(async (request: { shotId?: string }) => {
      writable();
      if (request.shotId !== undefined) {
        // a segment of a smart-segmented plan: its own variant, its own version
        const key = `v-${request.shotId}`;
        versions.push({
          id: next('ver'),
          version: versions.filter((item) => item.variantKey === key).length + 1,
          prompt: `片段提示词：${request.shotId}（计划 ${planNumber}）`,
          sourceDirectorIR: planIR(),
          stale: false,
          userEdited: false,
          profile: state.configuration['creativeProfile'] as FakeVersion['profile'],
          configuration: structuredClone(state.configuration),
          variantKey: key,
          shotId: request.shotId,
        });
      }
      revision += 1;
      return view();
    }),
    SAVE: vi.fn(async () => {
      writable();
      revision += 1;
      return view();
    }),
    SET_ACTIVE: vi.fn(async (request: { versionId: string }) => {
      writable();
      active.add(request.versionId);
      return view();
    }),
    EDIT: vi.fn(async (request: { versionId: string; text: string }) => {
      writable();
      const base = versions.find((item) => item.id === request.versionId);
      versions.push({
        id: next('ver'),
        version: versions.length + 1,
        prompt: request.text,
        stale: false,
        userEdited: true,
        profile: base?.profile,
        ...(base?.configuration ? { configuration: base.configuration } : {}),
        ...(base?.shotId !== undefined ? { shotId: base.shotId } : {}),
        ...(base?.sourceDirectorIR !== undefined
          ? { sourceDirectorIR: base.sourceDirectorIR }
          : {}),
        ...(base?.variantKey !== undefined ? { variantKey: base.variantKey } : {}),
      });
      return view();
    }),
    CLEAR_VERSIONS: vi.fn(async (request: { keepVersionIds: string[] }) => {
      writable();
      const keep = new Set(request.keepVersionIds);
      const platformOf = (item: FakeVersion): string => item.profile ?? 'MOVIE';
      const platforms = new Set(versions.filter((item) => keep.has(item.id)).map(platformOf));
      // this platform's other versions go, the other platform's stay; per variant the kept ones come first, from 1
      const survivors = versions.filter(
        (item) => keep.has(item.id) || !platforms.has(platformOf(item)),
      );
      for (const item of [...versions])
        if (!survivors.includes(item)) versions.splice(versions.indexOf(item), 1);
      const keys = new Set(versions.map((item) => item.variantKey ?? 'v-key'));
      for (const key of keys) {
        const members = versions.filter((item) => (item.variantKey ?? 'v-key') === key);
        const ordered = [
          ...members.filter((item) => keep.has(item.id)),
          ...members.filter((item) => !keep.has(item.id)),
        ];
        ordered.forEach((item, index) => {
          item.version = index + 1;
        });
      }
      revision += 1;
      return view();
    }),
    EVALUATE_STALE: vi.fn(async () => view()),
    BUILD_EXECUTION: vi.fn(async () => view()),
    RESOLVE_PROVIDER: vi.fn(async () => ({ status: 'compatible' })),
    MODEL_OPTIONS: vi.fn(async () => ({
      targets,
      planning: planning
        ? [{ id: 'plan-1', providerId: 'prov', label: '我的提示词 API', available: true }]
        : [],
      execution: [],
    })),
    SOURCE_OPTIONS: vi.fn(async () => ({
      stories,
      scenes,
      scripts: [],
      locations: [],
      characters,
      assets,
      ...own,
      limit: 100,
    })),
    CANCEL: vi.fn(async () => undefined),
    CALL_LOG: vi.fn(async (request: { logRequestId: string }) => ({
      requestId: request.logRequestId,
      status: 'unknown' as const,
      entries: [],
    })),
  };

  return {
    promptWorkspace,
    project,
    state,
    versions,
    assets,
    stories,
    characters,
    scenes,
    importQueue,
    own,
    /** A reference library entry: found by BRIEF_HITS when the brief contains `matched`, and by SEARCH. */
    seedLibrary: (entry: (typeof library)[number]) => {
      library.push(entry);
    },
    setPlanning: (value: boolean) => {
      planning = value;
    },
    /** Stores a Prompt API configuration, as a save in 总设置 does (pair with setPlanning). */
    setPromptApi: (baseUrl: string, modelId: string) => {
      promptApi = {
        providerId: 'prov',
        purpose: 'PROMPT',
        providerType: 'OPENAI_COMPATIBLE',
        displayName: '我的提示词 API',
        baseUrl,
        providerMode: 'CUSTOM',
        enabled: true,
        isDefault: true,
        defaultModelId: 'plan-1',
        models: [
          {
            modelProfileId: 'plan-1',
            modelId,
            displayName: modelId,
            capabilities: [],
            enabled: true,
          },
        ],
        credential: { configured: false, status: null, updatedAt: null },
        credentialRequired: false,
        connection: { status: 'UNTESTED', label: '未测试', testedAt: null },
        updatedAt: new Date().toISOString(),
      };
    },
    setNeedsRegeneration: (value: boolean) => {
      needsRegeneration = value;
    },
    queueImport: (file: { id: string; name: string; mimeType: string }, isDuplicate = false) => {
      importQueue.push(file);
      duplicate = isDuplicate;
    },
    seedAsset: (id: string, label: string, mimeType: string) => {
      assets.push({ id, label, mimeType, type: mimeType.startsWith('image/') ? 'IMAGE' : 'VIDEO' });
    },
    seedVersion: (version: Partial<FakeVersion> & { prompt: string }) => {
      versions.push({
        id: next('ver'),
        version: versions.length + 1,
        stale: false,
        userEdited: false,
        profile: undefined,
        configuration: structuredClone(state.configuration),
        ...version,
      });
    },
    api: {
      promptWorkspace,
      getCurrentProjectContext: vi.fn(async () => project),
      listRecentProjects: vi.fn(async () => ({ projects: [] })),
      openProject: vi.fn(),
      importAsset: vi.fn(async (request: { stagingId?: string }) => {
        const queued = importQueue[0];
        if (!queued) return { status: 'CANCELLED' };
        if (duplicate && request.stagingId === undefined) {
          return {
            status: 'DUPLICATE_DECISION_REQUIRED',
            stagingId: 'st-1',
            originalName: queued.name,
            duplicateInfo: { existingAssetName: '已有.png' },
            sizeBytes: 1,
          };
        }
        importQueue.shift();
        assets.push({
          id: queued.id,
          label: queued.name,
          mimeType: queued.mimeType,
          type: 'IMAGE',
        });
        return {
          status: 'IMPORTED',
          assetId: queued.id,
          name: queued.name,
          storedFile: { mimeType: queued.mimeType },
        };
      }),
      referenceLibrary: {
        BRIEF_HITS: vi.fn(
          async (request: { brief: string; refs?: { table: string; id: number }[] }) => ({
            available: true,
            packageVersion: '1.9.2',
            hits: library
              .filter(
                (entry) =>
                  request.brief.includes(entry.matched) ||
                  (request.refs ?? []).some(
                    (ref) => ref.table === entry.table && ref.id === entry.id,
                  ),
              )
              .map((entry) => ({
                table: entry.table,
                id: entry.id,
                library: entry.library,
                title: entry.title,
                via: request.brief.includes(entry.matched) ? 'name' : 'reference',
                matched: entry.matched,
              })),
          }),
        ),
        SEARCH: vi.fn(async (request: { query: string }) => {
          const hits = library
            .filter((entry) => entry.title.includes(request.query))
            .map((entry) => ({
              table: entry.table,
              id: entry.id,
              library: entry.library,
              title: entry.title,
              subtitle: null,
              image: null,
            }));
          return {
            query: request.query,
            mode: 'full-text',
            total: hits.length,
            page: 0,
            pageSize: 20,
            hits,
            perTable: [],
          };
        }),
      },
      getPromptApiConfig: vi.fn(async () => ({ config: promptApi, secureStorageAvailable: true })),
      listAiProviders: vi.fn(async () => ({ records: [] })),
      getWritingWorkspaceState: vi.fn(async () => ({ state: {} })),
    },
  };
}

export type PromptFake = ReturnType<typeof createFakePromptApi>;
