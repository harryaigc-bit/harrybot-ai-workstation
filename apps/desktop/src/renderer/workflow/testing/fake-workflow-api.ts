/**
 * Stateful stand-in for the Preload methods the 工作流 page uses (the workflow service and the project
 * context). It keeps the rules the page relies on: a source needs at least one finished segment, a
 * check depends on the chosen templates' audited capability, a cancelled folder choice writes
 * nothing, a read-only project refuses every write. No file is read or written. Test support only.
 */
import { vi } from 'vitest';

export interface FakeSegment {
  readonly id: string;
  readonly order: number;
  readonly durationSeconds: number;
  readonly readiness: 'UNFINISHED' | 'CHECK_REQUIRED';
}

export interface FakeTemplate {
  id: string;
  name: string;
  version: number;
  audited: boolean;
  format: 'COMFYUI_UI' | 'COMFYUI_API';
}

export interface FakeWorkflowOptions {
  readonly readOnly?: boolean;
  readonly models?: readonly string[];
  /** Templates already saved in the project. */
  readonly templates?: readonly FakeTemplate[];
}

export interface FakeAnalysis {
  readonly sourceName: string;
  readonly format?: 'COMFYUI_UI' | 'COMFYUI_API';
  readonly slots: readonly {
    id: string;
    nodeId: string;
    inputName: string;
    valueType: 'STRING' | 'NUMBER' | 'BOOLEAN';
    semantic: string;
    linked?: boolean;
  }[];
  readonly dependencies?: readonly { kind: 'NODE' | 'MODEL'; name: string }[];
}

const DEFAULT_SEGMENTS: readonly FakeSegment[] = [
  { id: 'seg-1', order: 0, durationSeconds: 12, readiness: 'CHECK_REQUIRED' },
  { id: 'seg-2', order: 1, durationSeconds: 9, readiness: 'CHECK_REQUIRED' },
  { id: 'seg-3', order: 2, durationSeconds: 8, readiness: 'UNFINISHED' },
];

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- test helper; the mock shape is the inferred type
export function createFakeWorkflowApi(options: FakeWorkflowOptions = {}) {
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
  const templates: FakeTemplate[] = (options.templates ?? []).map((item) => ({ ...item }));
  const records: Record<string, unknown>[] = [];
  const catalog = {
    revision: 1,
    works: [
      {
        id: 'work-film',
        kind: 'MOVIE',
        title: '潮汐之下',
        divisions: [
          { id: 'act-1', kind: 'ACT', title: '第一幕 · 退潮', segments: [...DEFAULT_SEGMENTS] },
        ],
      },
      {
        id: 'work-drama',
        kind: 'SHORT_DRAMA',
        title: '雾港纪事',
        divisions: [
          { id: 'ep-1', kind: 'EPISODE', title: null, segments: [] },
          {
            id: 'ep-2',
            kind: 'EPISODE',
            title: '第2集',
            segments: [{ id: 'seg-9', order: 0, durationSeconds: 7, readiness: 'UNFINISHED' }],
          },
        ],
      },
    ],
  };
  const analyses: FakeAnalysis[] = [];
  const calls = {
    saved: [] as { name: string; choices: unknown[] }[],
    opened: [] as { recordId: string; action: string }[],
    exports: 0,
    checks: [] as { templateIds: string[]; strategy: unknown }[],
  };
  const control = { cancelExport: false, failSource: null as string | null };
  let sourceSelection: Record<string, unknown> | null = null;

  const writable = (): void => {
    if (readOnly) throw new Error('当前项目以只读方式打开，不能修改');
  };
  const templateById = (id: string): FakeTemplate => {
    const found = templates.find((item) => item.id === id);
    if (!found) throw new Error('模板不存在或已被删除。');
    return found;
  };

  const workflow = {
    CONTEXT: vi.fn(async () => ({
      catalog,
      templates: templates.map(({ id, name, version }) => ({ id, name, version })),
      readOnly,
      models: (options.models ?? ['minimax_h3', 'seedance_2_5', 'kling_3_0']).map((id) => ({
        id,
        name: id,
      })),
    })),
    SOURCE: vi.fn(async (request: { selection: Record<string, unknown> }) => {
      if (control.failSource !== null) throw new Error(control.failSource);
      const selection = request.selection;
      const work = catalog.works.find((item) => item.id === selection['workId']);
      const division = work?.divisions.find((item) => item.id === selection['actOrEpisodeId']);
      if (!work || !division) throw new Error('所选内容已不存在，请重新选择。');
      const wanted =
        selection['mode'] === 'SEGMENT'
          ? division.segments.filter((item) => item.id === selection['segmentId'])
          : division.segments;
      const finished = wanted.filter((item) => item.readiness === 'CHECK_REQUIRED');
      if (finished.length === 0) throw new Error('所选范围内没有已采纳的完整段。');
      sourceSelection = selection;
      return {
        sourceToken: next('src'),
        selection,
        workKind: work.kind,
        segments: finished.map((item) => ({
          id: item.id,
          durationSeconds: item.durationSeconds,
          generationCount: 1,
          models: [{ id: 'minimax_h3', mode: 't2v', version: 'h3' }],
          units: [
            {
              generationSegmentId: `gen-${item.id}`,
              shotId: `shot-${item.id}`,
              promptVersionId: `pv-${item.id}`,
              executionPackageId: `ep-${item.id}`,
              durationSeconds: item.durationSeconds,
              shotOrder: 0,
              generationOrder: 0,
              capabilityVersion: 'cap-1',
              capabilitySource: 'DECLARED',
              assets: [
                {
                  assetId: 'asset-1',
                  assetVersionId: 'av-1',
                  role: 'input_image',
                  order: 0,
                  hashSha256: 'ab',
                },
              ],
            },
          ],
        })),
        skipped: wanted
          .filter((item) => item.readiness === 'UNFINISHED')
          .map((item) => ({ segmentId: item.id, reason: '生成规划中还没有采纳的生成结果' })),
      };
    }),
    IMPORT: vi.fn(async () => {
      writable();
      const analysis = analyses.shift();
      if (!analysis) return { cancelled: true };
      return {
        cancelled: false,
        importToken: next('imp'),
        sourceName: analysis.sourceName,
        hashSha256: 'f'.repeat(64),
        format: analysis.format ?? 'COMFYUI_UI',
        slots: analysis.slots.map((slot) => ({
          path: [],
          required: false,
          linked: false,
          evidence: `${slot.inputName} 输入`,
          ...slot,
        })),
        dependencies: (analysis.dependencies ?? []).map((item) => ({
          ...item,
          version: null,
          sourceUrl: null,
          installed: 'UNKNOWN',
        })),
        unresolvedSlotIds: analysis.slots
          .filter((slot) => slot.semantic === 'UNKNOWN')
          .map((slot) => slot.id),
      };
    }),
    SAVE_TEMPLATE: vi.fn(
      async (request: { importToken: string; choices: unknown[]; name?: string }) => {
        writable();
        calls.saved.push({ name: request.name ?? '', choices: request.choices });
        const saved: FakeTemplate = {
          id: next('tpl'),
          name: request.name ?? '未命名',
          version: 1,
          audited: false,
          format: 'COMFYUI_UI',
        };
        templates.push(saved);
        return { id: saved.id, name: saved.name, version: saved.version };
      },
    ),
    INSPECT_TEMPLATE: vi.fn(async (request: { templateId: string }) => {
      const found = templateById(request.templateId);
      return {
        template: { id: found.id, name: found.name, version: found.version },
        format: found.format,
        hashSha256: 'c'.repeat(64),
        slots: [],
        mappings: [
          { slotId: 'n1.text', role: 'positive_prompt', approvedBy: 'USER', evidence: '' },
        ],
        dependencies: [
          {
            kind: 'NODE',
            name: 'MiniMaxH3ImageToVideo',
            version: null,
            sourceUrl: null,
            installed: 'UNKNOWN',
          },
        ],
        capabilityVerified: found.audited,
        targetLoadVerified: false,
      };
    }),
    CHECK: vi.fn(
      async (request: { templateIds: string[]; strategy: { kind: string; modelId?: string } }) => {
        calls.checks.push({ templateIds: request.templateIds, strategy: request.strategy });
        const usable = request.templateIds.every((id) => templateById(id).audited);
        const foreign =
          request.strategy.kind === 'UNIFORM' && request.strategy.modelId !== 'minimax_h3';
        const issues = [
          ...(usable
            ? []
            : [
                {
                  severity: 'BLOCKING',
                  code: 'TEMPLATE_UNSUPPORTED',
                  message: '缺少已验证的模型、模式和目标模板。',
                },
              ]),
          ...(foreign
            ? [
                {
                  severity: 'BLOCKING',
                  code: 'ADAPTATION_REQUIRED',
                  message: '所选模型需要重新适配后才能导出。',
                },
              ]
            : []),
          ...(usable && !foreign
            ? [{ severity: 'WARNING', code: 'DEPENDENCY_UNKNOWN', message: '依赖的安装情况未知。' }]
            : []),
        ];
        const canExport = usable && !foreign;
        return {
          planToken: next('plan'),
          generationCount: 2,
          readiness: {
            canExport,
            includedSegmentIds: canExport ? ['seg-1', 'seg-2'] : [],
            skipped: [{ segmentId: 'seg-3', reason: '生成规划中还没有采纳的生成结果' }],
            issues,
          },
        };
      },
    ),
    EXPORT: vi.fn(async () => {
      writable();
      if (control.cancelExport) return { cancelled: true };
      calls.exports += 1;
      const record = {
        id: next('rec'),
        createdAt: '2026-10-19T09:30:00.000Z',
        status: 'COMPLETED',
        workKind: 'MOVIE',
        selection: sourceSelection ?? {},
        generationCount: 2,
        includedSegmentCount: 2,
        skippedCount: 1,
        failureReason: null,
        issues: [],
        locationState: 'AVAILABLE',
        manifestHashSha256: 'd'.repeat(64),
      };
      records.unshift(record);
      return { cancelled: false, record };
    }),
    RECORDS: vi.fn(async () => ({ records: [...records], hasMore: false })),
    OPEN_RECORD: vi.fn(async (request: { recordId: string; action: string }) => {
      calls.opened.push({ recordId: request.recordId, action: request.action });
      return { opened: true };
    }),
    CANCEL: vi.fn(async () => ({ cancelled: true })),
  };

  return {
    workflow,
    project,
    templates,
    records,
    calls,
    control,
    queueAnalysis: (analysis: FakeAnalysis) => {
      analyses.push(analysis);
    },
    seedRecord: (record: Record<string, unknown>) => {
      records.push({
        id: next('rec'),
        createdAt: '2026-10-18T20:00:00.000Z',
        status: 'COMPLETED',
        workKind: 'SHORT_DRAMA',
        selection: {
          projectId: 'p-1',
          workId: 'work-drama',
          actOrEpisodeId: 'ep-2',
          mode: 'DIVISION',
        },
        generationCount: 3,
        includedSegmentCount: 3,
        skippedCount: 0,
        failureReason: null,
        issues: [],
        locationState: 'AVAILABLE',
        manifestHashSha256: 'e'.repeat(64),
        ...record,
      });
    },
    api: {
      workflow,
      getCurrentProjectContext: vi.fn(async () => project),
      listRecentProjects: vi.fn(async () => ({ projects: [] })),
      openProject: vi.fn(),
    },
  };
}

export type WorkflowFake = ReturnType<typeof createFakeWorkflowApi>;
