import { randomUUID } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import { PromptSessionGuard, type PromptActiveSession } from './prompt-session-guard';

const callOrder: string[] = [];
let customDirectorSegments:
  | {
      id: string;
      durationSeconds: number;
      narrativePurpose: string;
      shots: { id: string; actions: { events: unknown[] } }[];
    }[]
  | null = null;

vi.mock('@hairuibo/prompt-engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@hairuibo/prompt-engine')>();
  return {
    ...actual,
    readPromptFactsSync: vi.fn(() => ({ project: { id: 'p', value: {}, revision: 'rev-1' } })),
    createPromptSourceFingerprint: vi.fn(() => 'fp-sync-test'),
    generateWorkspaceDirector: vi.fn(async (ctx, adapter) => {
      callOrder.push('director');
      await adapter.generate({ purpose: 'director_plan', prompt: 'director' });
      const defaultSegments = [
        {
          id: 'core-seg-1',
          durationSeconds: 8,
          narrativePurpose: '开场建立',
          shots: [{ id: 'shot-1', actions: { events: [] } }],
        },
        {
          id: 'core-seg-2',
          durationSeconds: 12,
          narrativePurpose: '冲突递进',
          shots: [{ id: 'shot-2', actions: { events: [] } }],
        },
        {
          id: 'core-seg-3',
          durationSeconds: 9,
          narrativePurpose: '暗巷转折',
          shots: [{ id: 'shot-3', actions: { events: [] } }],
        },
        {
          id: 'core-seg-4',
          durationSeconds: 11,
          narrativePurpose: '收尾留白',
          shots: [{ id: 'shot-4', actions: { events: [] } }],
        },
      ];
      return {
        resultId: 'res-1',
        sourceFingerprint: 'fp-sync-test',
        context: ctx,
        generationPlanning: [],
        planning: {
          directorIR: {
            legacy: {
              subjects: [],
              segments: customDirectorSegments ?? defaultSegments,
            },
          },
        },
      };
    }),
    mergeBatchedDirectorPlans: vi.fn(async ([first]) => ({
      planning: first,
      generationPlanning: [],
      segmentIdMaps: [
        new Map(
          first.directorIR.legacy.segments.map((segment: { id: string }) => [
            segment.id,
            segment.id,
          ]),
        ),
      ],
    })),
    sanitizeBatchDirectorSubjects: vi.fn(async (planning) => planning),
    compileWorkspaceModel: vi.fn(async ({ director, selection, history }) => {
      const verId = 'pver_compiled_1';
      return {
        version: { id: verId },
        compiledOutput: {},
        history: {
          ...history,
          origins: {
            ...history.origins,
            [verId]: {
              resultId: director.resultId,
              projectId: director.context.coreContext.project?.id ?? 'p-1',
              sourceFingerprint: director.sourceFingerprint,
              configuration: selection,
            },
          },
        },
      };
    }),
  };
});

vi.mock('./prompt-context-builder', () => ({
  initialPromptWorkspace: vi.fn(async (projectId: string): Promise<PromptWorkspaceState> => ({
    schemaVersion: 'hairuibo-prompt-workspace/1',
    projectId,
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    input: { kind: 'NATURAL_LANGUAGE', text: '' },
    controls: {},
    selection: { characters: [], assets: [] },
    context: null,
    director: null,
    history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
    executionPackages: [],
  })),
  buildWorkspaceDraft: vi.fn(
    async (
      previous: PromptWorkspaceState,
      draft: PromptWorkspaceDraft,
    ): Promise<PromptWorkspaceState> => ({
      ...previous,
      ...structuredClone(draft),
      sourceFactsFingerprint: 'fp-sync-test',
      context: {
        schemaVersion: 'hairuibo-prompt-context/1',
        sourceFingerprint: 'fp-sync-test',
        sourceProvenance: [],
        configuration: structuredClone(draft.configuration),
        coreContext: {
          creationText: '{"authoredScript":"第1场 雨夜天井"}',
          chapter: { name: '第1场 雨夜天井' },
          targetDuration: draft.controls.targetDuration ?? 40,
          materials: {},
          characters: [],
        },
        script: {
          parsed: {
            sourceText: '第1场 雨夜天井',
          },
        },
      } as unknown as PromptWorkspaceState['context'],
    }),
  ),
}));

import { PromptWorkspaceService } from './prompt-workspace-service';
import { buildWorkspaceDraft } from './prompt-context-builder';

function makeService(
  syncMock: NonNullable<ConstructorParameters<typeof PromptWorkspaceService>[0]['syncSceneSegments']>,
  productionState: ReturnType<
    NonNullable<ConstructorParameters<typeof PromptWorkspaceService>[0]['production']>
  > = null,
) {
  const projectId = randomUUID();
  const storyId = randomUUID();
  const scene1Id = randomUUID();
  const headingId = randomUUID();
  const active: PromptActiveSession = {
    projectId,
    sessionId: `session-${randomUUID()}`,
    readOnly: false,
  };
  const service = new PromptWorkspaceService({
    repository: {
      load: () => null,
      save: () => {
        throw new Error('not used');
      },
    } as never,
    readers: {
      project: () => ({ id: projectId, deletedAt: null, updatedAt: 'u1' }),
      script: () => ({
        document: { id: 'script-1', projectId, storyId, title: '主剧本' },
        blocks: [{ id: headingId, type: 'SCENE_HEADING', text: '第1场 预计时长：40秒', index: 0 }],
      }),
    } as never,
    guard: new PromptSessionGuard(() => active),
    media: vi.fn() as never,
    planning: vi.fn(async () => ({
      capabilities: { supportsImages: false },
      generate: async (req: { metadata?: Record<string, unknown> }) => {
        if (req.metadata?.['stage'] === 'segmentation') {
          callOrder.push('segmentation');
          return {
            data: {
              totalSeconds: 40,
              requestedByUser: true,
              segments: [
                { seconds: 8, reason: '开场建立' },
                { seconds: 12, reason: '冲突递进' },
                { seconds: 9, reason: '暗巷转折' },
                { seconds: 11, reason: '收尾留白' },
              ],
            },
          };
        }
        return { data: {} };
      },
    })) as never,
    execution: vi.fn() as never,
    modelOptions: vi.fn() as never,
    production: () => productionState,
    syncSceneSegments: syncMock,
  });

  const baseDraft: PromptWorkspaceDraft = {
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    selection: {
      storyId,
      scriptId: 'script-1',
      sceneId: scene1Id,
      characters: [],
      assets: [],
    },
    input: {
      kind: 'SCRIPT',
      sceneHeadingBlockId: headingId,
      portfolioUnit: { id: scene1Id, kind: 'SCENE' },
      direction: '',
    },
    controls: {
      targetDuration: 40,
      maxSegmentSeconds: 15,
    },
    assetSelections: [],
    materialPlacements: [],
  };

  return { service, projectId, storyId, scene1Id, active, baseDraft };
}

beforeEach(() => {
  callOrder.length = 0;
});

describe('PromptWorkspaceService immediate Portfolio segment sync', () => {
  it('syncs uneven segments directly into Portfolio immediately after segmentation and BEFORE Director batch planning', async () => {
    const syncMock = vi.fn((input) => {
      callOrder.push('syncSceneSegments');
      return {
        changed: true,
        count: input.segmentDurations.length,
        totalSeconds: 40,
      };
    });
    const { service, projectId, storyId, scene1Id, active, baseDraft } = makeService(syncMock);

    const requestId = randomUUID();
    await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId,
      draft: { ...baseDraft, controls: { ...baseDraft.controls, smartSegmentation: true } },
      planningModelProfileId: randomUUID(),
    });

    expect(callOrder).toEqual(['segmentation', 'syncSceneSegments', 'director']);
    expect(syncMock).toHaveBeenCalledTimes(1);
    expect(syncMock).toHaveBeenCalledWith({
      projectId,
      workId: storyId,
      actOrEpisodeId: scene1Id,
      segmentDurations: [8, 12, 9, 11],
      maxSegmentSeconds: 15,
    });
    const logs = service.callLog({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      logRequestId: requestId,
    });
    expect(
      logs.entries.some((entry) => entry.text.includes('已按分段结果直接创建作品集时间线：共 4 段')),
    ).toBe(true);
  });

  it('syncs confirmed controls.segmentPlan before Director runs and keeps generation alive if Portfolio has occupied segments', async () => {
    const syncMock = vi.fn((input) => {
      callOrder.push('syncSceneSegments');
      return {
        changed: false,
        count: input.segmentDurations.length,
        totalSeconds: 40,
        skippedReason: '已有制作内容占至 45 秒',
      };
    });
    const { service, projectId, active, baseDraft } = makeService(syncMock);

    const requestId = randomUUID();
    await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId,
      draft: {
        ...baseDraft,
        controls: {
          ...baseDraft.controls,
          segmentPlan: [
            { seconds: 8, reason: 'A' },
            { seconds: 12, reason: 'B' },
            { seconds: 9, reason: 'C' },
            { seconds: 11, reason: 'D' },
          ],
        },
      },
      planningModelProfileId: randomUUID(),
    });

    expect(callOrder).toEqual(['syncSceneSegments', 'director']);
    const logs = service.callLog({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      logRequestId: requestId,
    });
    expect(
      logs.entries.some((entry) =>
        entry.text.includes('作品集保留现有已制作段未覆盖：已有制作内容占至 45 秒'),
      ),
    ).toBe(true);
  });

  it('syncs segments on planSegments when syncToPortfolio is true/omitted and skips sync when false', async () => {
    const syncMock = vi.fn((input) => ({
      changed: true,
      count: input.segmentDurations.length,
      totalSeconds: 40,
    }));
    const { service, projectId, active, baseDraft } = makeService(syncMock);

    const syncedRes = await service.planSegments({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      draft: baseDraft,
      planningModelProfileId: randomUUID(),
      maxSegmentSeconds: 15,
    });
    expect(syncMock).toHaveBeenCalledTimes(1);
    expect(syncedRes.syncedPortfolio).toEqual({ changed: true, count: 4, totalSeconds: 40 });

    const skippedRes = await service.planSegments({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      draft: baseDraft,
      planningModelProfileId: randomUUID(),
      maxSegmentSeconds: 15,
      syncToPortfolio: false,
    });
    expect(syncMock).toHaveBeenCalledTimes(1);
    expect(skippedRes.syncedPortfolio).toBeUndefined();
  });

  it('locks onto existing occupied Portfolio segments, attaches real segmentIds to portfolioFill, and stamps them into compiled origins', async () => {
    const syncMock = vi.fn(() => {
      callOrder.push('syncSceneSegments');
      return { changed: false, count: 4, totalSeconds: 40 };
    });
    const projectId = randomUUID();
    const storyId = randomUUID();
    const scene1Id = randomUUID();
    const headingId = randomUUID();
    const segIds = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
    const nodeIds = Array.from({ length: 5 }, () => randomUUID());
    const durs = [8, 12, 9, 11];
    const prodState = {
      projectId,
      works: [{ id: storyId, kind: 'MOVIE' }],
      divisions: [{ id: scene1Id, projectId, workId: storyId, kind: 'SCENE' }],
      timelines: [{ id: 'tl-1', projectId, workId: storyId, actOrEpisodeId: scene1Id, totalDurationSeconds: 40, displayScale: 1 }],
      nodes: [0, 8, 20, 29, 40].map((t, idx) => ({
        id: nodeIds[idx]!,
        projectId,
        workId: storyId,
        actOrEpisodeId: scene1Id,
        timelineId: 'tl-1',
        order: idx,
        timeSeconds: t,
        label: `N${idx}`,
        state: 'ACTIVE',
      })),
      segments: durs.map((d, idx) => ({
        id: segIds[idx]!,
        projectId,
        workId: storyId,
        actOrEpisodeId: scene1Id,
        timelineId: 'tl-1',
        startNodeId: nodeIds[idx]!,
        endNodeId: nodeIds[idx + 1]!,
        order: idx,
        durationSeconds: d,
        sourceRevision: 1,
        state: 'ACTIVE',
        ...(idx === 0 ? { adoptedPromptBindingId: 'pb-v1' } : {}),
      })),
      promptBindings: idxBinding(projectId, storyId, scene1Id, segIds[0]!),
      characterBindings: [],
      shots: [],
      shotPromptBindings: [],
      generationSegments: [],
      packageBindings: [],
      results: [],
    };
    const active: PromptActiveSession = {
      projectId,
      sessionId: `session-${randomUUID()}`,
      readOnly: false,
    };
    const service = new PromptWorkspaceService({
      repository: { load: () => null, save: () => { throw new Error('unused'); } } as never,
      readers: {
        project: () => ({ id: projectId, deletedAt: null, updatedAt: 'u1' }),
        script: () => ({
          document: { id: 'script-1', projectId, storyId, title: '主剧本' },
          blocks: [{ id: headingId, type: 'SCENE_HEADING', text: '第1场 预计时长：40秒', index: 0 }],
        }),
      } as never,
      guard: new PromptSessionGuard(() => active),
      media: vi.fn() as never,
      planning: vi.fn(async () => ({
        capabilities: { supportsImages: false },
        generate: async () => ({ data: {} }),
      })) as never,
      execution: vi.fn() as never,
      modelOptions: vi.fn() as never,
      production: () => prodState as never,
      syncSceneSegments: syncMock,
    });

    const draft: PromptWorkspaceDraft = {
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      selection: { storyId, scriptId: 'script-1', sceneId: scene1Id, characters: [], assets: [] },
      input: {
        kind: 'SCRIPT',
        sceneHeadingBlockId: headingId,
        portfolioUnit: { id: scene1Id, kind: 'SCENE' },
        direction: '',
      },
      controls: { targetDuration: 40, maxSegmentSeconds: 15 },
      assetSelections: [],
      materialPlacements: [],
    };

    // Conflicting segmentPlan against occupied Portfolio segments is rejected upfront.
    await expect(
      service.generate({
        projectId,
        sessionId: active.sessionId,
        revision: 0,
        requestId: randomUUID(),
        draft: { ...draft, controls: { segmentPlan: [{ seconds: 20 }, { seconds: 20 }] } },
        planningModelProfileId: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0021' });

    // Omitting segmentPlan locks onto existing occupied [8, 12, 9, 11] without calling planSegmentation or syncSceneSegments.
    const genView = await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      draft,
      planningModelProfileId: randomUUID(),
    });
    expect(callOrder).toEqual(['director']);
    expect(syncMock).not.toHaveBeenCalled();
    expect(genView.state.director?.portfolioFill?.targets.map((t) => t.segmentId)).toEqual(segIds);

    const compiled = await service.compile({
      projectId,
      sessionId: active.sessionId,
      revision: genView.revision,
      requestId: randomUUID(),
      configuration: draft.configuration,
    });
    expect(
      compiled.state.history.origins['pver_compiled_1']?.portfolioFill?.targets.map((t) => t.segmentId),
    ).toEqual(segIds);
  });

  it('supports fixed_duration mode without segmentation LLM call, overwriteExistingSegments, and single-segment regeneration via portfolioSegmentId', async () => {
    const syncMock = vi.fn(({ segmentDurations }: { segmentDurations: readonly number[] }) => {
      callOrder.push('syncSceneSegments');
      return {
        changed: true,
        count: segmentDurations.length,
        totalSeconds: segmentDurations.reduce((a, b) => a + b, 0),
        segmentIds: segmentDurations.map((_, i) => `10000000-0000-4000-8000-00000000000${i + 1}`),
      };
    });
    const projectId = randomUUID();
    const storyId = randomUUID();
    const scene1Id = randomUUID();
    const headingId = randomUUID();
    const existingSegId1 = randomUUID();
    const existingSegId2 = randomUUID();
    const nodeIds = [randomUUID(), randomUUID(), randomUUID()];
    const prodState = {
      projectId,
      works: [{ id: storyId, kind: 'MOVIE' }],
      divisions: [{ id: scene1Id, projectId, workId: storyId, kind: 'SCENE' }],
      timelines: [
        { id: 'tl-1', projectId, workId: storyId, actOrEpisodeId: scene1Id, totalDurationSeconds: 25, displayScale: 1 },
      ],
      nodes: [
        { id: nodeIds[0]!, projectId, workId: storyId, actOrEpisodeId: scene1Id, timelineId: 'tl-1', order: 0, timeSeconds: 0, label: '开始', state: 'ACTIVE' },
        { id: nodeIds[1]!, projectId, workId: storyId, actOrEpisodeId: scene1Id, timelineId: 'tl-1', order: 1, timeSeconds: 10, label: '节点2', state: 'ACTIVE' },
        { id: nodeIds[2]!, projectId, workId: storyId, actOrEpisodeId: scene1Id, timelineId: 'tl-1', order: 2, timeSeconds: 25, label: '节点3', state: 'ACTIVE' },
      ],
      segments: [
        { id: existingSegId1, projectId, workId: storyId, actOrEpisodeId: scene1Id, timelineId: 'tl-1', startNodeId: nodeIds[0]!, endNodeId: nodeIds[1]!, order: 0, durationSeconds: 10, sourceRevision: 1, state: 'ACTIVE', adoptedPromptBindingId: 'pb-v1' },
        { id: existingSegId2, projectId, workId: storyId, actOrEpisodeId: scene1Id, timelineId: 'tl-1', startNodeId: nodeIds[1]!, endNodeId: nodeIds[2]!, order: 1, durationSeconds: 15, sourceRevision: 1, state: 'ACTIVE' },
      ],
      promptBindings: idxBinding(projectId, storyId, scene1Id, existingSegId1),
      characterBindings: [],
      shots: [],
      shotPromptBindings: [],
      generationSegments: [],
      packageBindings: [],
      results: [],
    };
    const active: PromptActiveSession = {
      projectId,
      sessionId: `session-${randomUUID()}`,
      readOnly: false,
    };
    const service = new PromptWorkspaceService({
      repository: { load: () => null, save: () => { throw new Error('unused'); } } as never,
      readers: {
        project: () => ({ id: projectId, deletedAt: null, updatedAt: 'u1' }),
        script: () => ({
          document: { id: 'script-1', projectId, storyId, title: '主剧本' },
          blocks: [{ id: headingId, type: 'SCENE_HEADING', text: '第1场 预计时长：40秒', index: 0 }],
        }),
      } as never,
      guard: new PromptSessionGuard(() => active),
      media: vi.fn() as never,
      planning: vi.fn(async () => ({
        capabilities: { supportsImages: false },
        generate: async () => ({ data: {} }),
      })) as never,
      execution: vi.fn() as never,
      modelOptions: vi.fn() as never,
      production: () => prodState as never,
      syncSceneSegments: syncMock,
    });

    const baseDraft: PromptWorkspaceDraft = {
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      selection: { storyId, scriptId: 'script-1', sceneId: scene1Id, characters: [], assets: [] },
      input: {
        kind: 'SCRIPT',
        sceneHeadingBlockId: headingId,
        portfolioUnit: { id: scene1Id, kind: 'SCENE' },
        direction: '',
      },
      controls: {
        targetDuration: 40,
        maxSegmentSeconds: 15,
        segmentationMode: 'fixed_duration',
        overwriteExistingSegments: true,
      },
      assetSelections: [],
      materialPlacements: [],
    };

    // Fixed duration + overwrite bypasses LLM segmentation and calls syncSceneSegments({ overwriteExisting: true }).
    customDirectorSegments = [15, 15, 10].map((durationSeconds, i) => ({
      id: `core-seg-${i + 1}`,
      durationSeconds,
      narrativePurpose: `段${i + 1}`,
      shots: [{ id: `shot-${i + 1}`, actions: { events: [] } }],
    }));
    await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      draft: baseDraft,
      planningModelProfileId: randomUUID(),
    });
    expect(callOrder).toEqual(['syncSceneSegments', 'director']);
    expect(syncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        overwriteExisting: true,
        maxSegmentSeconds: 15,
        segmentDurations: [15, 15, 10],
      }),
    );

    // Single-segment regeneration via portfolioSegmentId runs only director without segmentation or sync.
    callOrder.length = 0;
    syncMock.mockClear();
    customDirectorSegments = [
      {
        id: 'core-seg-1',
        durationSeconds: 15,
        narrativePurpose: '重生成单段',
        shots: [{ id: 'shot-1', actions: { events: [] } }],
      },
    ];
    try {
      const singleView = await service.generate({
        projectId,
        sessionId: active.sessionId,
        revision: 0,
        requestId: randomUUID(),
        draft: {
          ...baseDraft,
          controls: { maxSegmentSeconds: 15 },
          input: {
            ...baseDraft.input,
            kind: 'SCRIPT',
            sceneHeadingBlockId: headingId,
            portfolioUnit: { id: scene1Id, kind: 'SCENE' },
            portfolioSegmentId: existingSegId2,
            direction: '',
          },
        },
        planningModelProfileId: randomUUID(),
      });
      expect(callOrder).toEqual(['director']);
      expect(syncMock).not.toHaveBeenCalled();
      expect(singleView.state.director?.portfolioFill?.targets.map((t) => t.segmentId)).toEqual([
        existingSegId2,
      ]);
    } finally {
      customDirectorSegments = null;
    }
  });

  it('forwards segmentEntities from confirmed controls.segmentPlan to syncSceneSegments and plannedSegments/portfolioFill', async () => {
    const syncMock = vi.fn((input) => {
      callOrder.push('syncSceneSegments');
      return {
        changed: true,
        count: input.segmentDurations.length,
        totalSeconds: 40,
        segmentIds: ['seg-a', 'seg-b', 'seg-c', 'seg-d'],
      };
    });
    const { service, projectId, active, baseDraft } = makeService(syncMock);

    const view = await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      draft: {
        ...baseDraft,
        controls: {
          ...baseDraft.controls,
          segmentPlan: [
            { seconds: 8, reason: '开场', characters: ['林之夏'], scenes: ['古城长街'], props: ['炎龙剑'] },
            { seconds: 12, reason: '交锋', characters: ['林之夏', '陈默'], scenes: ['古城长街'], props: [] },
            { seconds: 9, reason: '追逐', characters: ['陈默'], scenes: ['雨夜长巷'], props: ['油纸伞'] },
            { seconds: 11, reason: '尾声', characters: ['林之夏'], scenes: ['雨夜长巷'], props: [] },
          ],
        },
      },
      planningModelProfileId: randomUUID(),
    });

    expect(syncMock).toHaveBeenCalledWith(
      expect.objectContaining({
        segmentEntities: [
          { characters: ['林之夏'], scenes: ['古城长街'], props: ['炎龙剑'] },
          { characters: ['林之夏', '陈默'], scenes: ['古城长街'], props: [] },
          { characters: ['陈默'], scenes: ['雨夜长巷'], props: ['油纸伞'] },
          { characters: ['林之夏'], scenes: ['雨夜长巷'], props: [] },
        ],
      }),
    );
    expect(view.state.director?.plannedSegments?.[0]).toMatchObject({
      characters: ['林之夏'],
      scenes: ['古城长街'],
      props: ['炎龙剑'],
    });
    expect(view.state.director?.portfolioFill?.targets[2]).toMatchObject({
      segmentId: 'seg-c',
      characters: ['陈默'],
      scenes: ['雨夜长巷'],
      props: ['油纸伞'],
    });
  });

  it('falls back gracefully to text character appearance specs when planning model does not support images', async () => {
    const charId = randomUUID();
    vi.mocked(buildWorkspaceDraft).mockImplementationOnce(async (previous, draft) => ({
      ...previous,
      ...structuredClone(draft),
      sourceFactsFingerprint: 'fp-sync-test',
      context: {
        schemaVersion: 'hairuibo-prompt-context/1',
        sourceFingerprint: 'fp-sync-test',
        sourceProvenance: [],
        configuration: structuredClone(draft.configuration),
        coreContext: {
          creationText: '{"authoredScript":"第1场"}',
          chapter: { name: '第1场' },
          targetDuration: 40,
          materials: {
            referenceImages: [
              {
                materialId: randomUUID(),
                kind: 'image',
                subjectBindings: [charId],
                referencePurpose: 'appearance',
                modelInput: { kind: 'image', mimeType: 'image/png', data: 'ZmFrZQ==' },
              },
            ],
          },
          characters: [
            {
              characterId: charId,
              displayName: '林知夏',
              currentState: '常服状态',
              clothing: '宽松旧摇滚T恤',
            },
          ],
        },
        script: { parsed: { sourceText: '第1场 林知夏出场' } },
      } as unknown as PromptWorkspaceState['context'],
    }));

    const syncMock = vi.fn((input) => ({
      changed: true,
      count: input.segmentDurations.length,
      totalSeconds: 40,
      segmentIds: ['seg-a', 'seg-b', 'seg-c', 'seg-d'],
    }));
    const { service, projectId, active, baseDraft } = makeService(syncMock);

    const view = await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      draft: { ...baseDraft, controls: { ...baseDraft.controls, smartSegmentation: true } },
      planningModelProfileId: randomUUID(),
    });
    expect(view.state.director).not.toBeNull();
    expect(view.state.director?.portfolioFill?.targets).toHaveLength(4);
  });

  it('acquires wake lock and automatically reconnects & retries a failed batch while preserving prior batches', async () => {
    const projectId = randomUUID();
    const storyId = randomUUID();
    const scene1Id = randomUUID();
    const headingId = randomUUID();
    const active: PromptActiveSession = {
      projectId,
      sessionId: `session-${randomUUID()}`,
      readOnly: false,
    };
    const prodState = {
      projectId,
      divisions: [{ id: scene1Id, workId: storyId, kind: 'SCENE' }],
      segments: [],
      nodes: [],
      promptBindings: [],
      characterBindings: [],
      shots: [],
      generationSegments: [],
      packageBindings: [],
      results: [],
    };
    const releaseWakeLock = vi.fn();
    const acquireWakeLock = vi.fn(() => releaseWakeLock);
    const firstDispose = vi.fn();
    const secondDispose = vi.fn();
    let firstAdapterCalls = 0;
    let secondAdapterCalls = 0;

    const planningSpy = vi
      .fn()
      .mockImplementationOnce(async () => ({
        capabilities: { supportsImages: false },
        dispose: firstDispose,
        generate: async () => {
          firstAdapterCalls += 1;
          if (firstAdapterCalls === 2) {
            throw new Error('temporary disconnect on batch 2');
          }
          return { data: {} };
        },
      }))
      .mockImplementationOnce(async () => ({
        capabilities: { supportsImages: false },
        dispose: secondDispose,
        generate: async () => {
          secondAdapterCalls += 1;
          return { data: {} };
        },
      }));

    const { PromptWorkspaceService } = await import('./prompt-workspace-service');
    const service = new PromptWorkspaceService({
      repository: { load: () => null, save: () => { throw new Error('unused'); } } as never,
      readers: {
        project: () => ({ id: projectId, deletedAt: null, updatedAt: 'u1' }),
        script: () => ({
          document: { id: 'script-1', projectId, storyId, title: '主剧本' },
          blocks: [{ id: headingId, type: 'SCENE_HEADING', text: '第1场 预计时长：90秒', index: 0 }],
        }),
      } as never,
      guard: new PromptSessionGuard(() => active),
      media: vi.fn() as never,
      planning: planningSpy as never,
      execution: vi.fn() as never,
      modelOptions: vi.fn() as never,
      production: () => prodState as never,
      syncSceneSegments: vi.fn((input) => ({
        changed: true,
        count: input.segmentDurations.length,
        totalSeconds: 90,
        segmentIds: ['seg-1', 'seg-2', 'seg-3'],
      })),
      acquireWakeLock,
      batchRetryDelayMs: 0,
    });

    customDirectorSegments = [
      { id: 'core-seg-1', durationSeconds: 30, narrativePurpose: '一', shots: [{ id: 's-1', actions: { events: [] } }] },
      { id: 'core-seg-2', durationSeconds: 30, narrativePurpose: '二', shots: [{ id: 's-2', actions: { events: [] } }] },
    ];
    const engine = await import('@hairuibo/prompt-engine');
    let batch2Segment = false;
    vi.mocked(engine.generateWorkspaceDirector).mockImplementation(
      async (ctx, adapter) => {
        await adapter.generate({
          purpose: 'director_plan',
          systemPrompt: 'sys',
          prompt: 'director',
          responseFormat: 'json',
        });
        if (!batch2Segment) {
          batch2Segment = true;
          return {
            resultId: 'res-b1',
            sourceFingerprint: 'fp-sync-test',
            context: ctx,
            generationPlanning: [],
            planning: {
              directorIR: {
                legacy: {
                  subjects: [],
                  segments: [
                    { id: 'core-seg-1', durationSeconds: 30, narrativePurpose: '一', shots: [{ id: 's-1', actions: { events: [] } }] },
                    { id: 'core-seg-2', durationSeconds: 30, narrativePurpose: '二', shots: [{ id: 's-2', actions: { events: [] } }] },
                  ],
                },
              },
            },
          } as never;
        }
        return {
          resultId: 'res-b2',
          sourceFingerprint: 'fp-sync-test',
          context: ctx,
          generationPlanning: [],
          planning: {
            directorIR: {
              legacy: {
                subjects: [],
                segments: [
                  { id: 'core-seg-3', durationSeconds: 30, narrativePurpose: '三', shots: [{ id: 's-3', actions: { events: [] } }] },
                ],
              },
            },
          },
        } as never;
      },
    );
    vi.mocked(engine.mergeBatchedDirectorPlans).mockImplementationOnce(async (plans) => ({
      planning: plans[0]!,
      generationPlanning: [],
      segmentIdMaps: plans.map(
        (plan) =>
          new Map(
            plan.directorIR.legacy.segments.map((segment: { id: string }) => [
              segment.id,
              segment.id,
            ]),
          ),
      ),
    }));

    try {
      const view = await service.generate({
        projectId,
        sessionId: active.sessionId,
        revision: 0,
        requestId: randomUUID(),
        draft: {
          configuration: {
            professionalLevel: 'director',
            tokenMode: 'balanced',
            generationMode: 't2v',
            targetModel: 'minimax_h3',
            modelVersion: 'h3',
            outputMode: 'hairuibo_native_h3',
          },
          selection: { storyId, scriptId: 'script-1', sceneId: scene1Id, characters: [], assets: [] },
          input: {
            kind: 'SCRIPT',
            sceneHeadingBlockId: headingId,
            portfolioUnit: { id: scene1Id, kind: 'SCENE' },
            direction: '',
          },
          controls: {
            targetDuration: 90,
            maxSegmentSeconds: 30,
            segmentPlan: [
              { seconds: 30, reason: '一' },
              { seconds: 30, reason: '二' },
              { seconds: 30, reason: '三' },
            ],
          },
          assetSelections: [],
          materialPlacements: [],
        },
        planningModelProfileId: randomUUID(),
      });

      expect(acquireWakeLock).toHaveBeenCalledTimes(1);
      expect(releaseWakeLock).toHaveBeenCalledTimes(1);
      expect(planningSpy).toHaveBeenCalledTimes(2);
      expect(firstDispose).toHaveBeenCalledTimes(1);
      expect(secondDispose).toHaveBeenCalledTimes(1);
      expect(firstAdapterCalls).toBe(2);
      expect(secondAdapterCalls).toBe(1);
      expect(view.state.director?.plannedSegments).toHaveLength(3);
    } finally {
      customDirectorSegments = null;
    }
  });

  it('streams each returned batch immediately to compile, save workspace and import into Portfolio', async () => {
    const projectId = randomUUID();
    const storyId = randomUUID();
    const scene1Id = randomUUID();
    const headingId = randomUUID();
    const active: PromptActiveSession = {
      projectId,
      sessionId: `session-${randomUUID()}`,
      readOnly: false,
    };
    const prodState = {
      projectId,
      divisions: [{ id: scene1Id, workId: storyId, kind: 'SCENE' }],
      segments: [
        { id: 'seg-1', workId: storyId, actOrEpisodeId: scene1Id, order: 0, sourceRevision: 1, durationSeconds: 60, state: 'ACTIVE' },
        { id: 'seg-2', workId: storyId, actOrEpisodeId: scene1Id, order: 1, sourceRevision: 1, durationSeconds: 30, state: 'ACTIVE' },
      ],
      nodes: [
        { id: 'n-0', timeSeconds: 0 },
        { id: 'n-1', timeSeconds: 60 },
        { id: 'n-2', timeSeconds: 90 },
      ],
      promptBindings: [],
      characterBindings: [],
      shots: [],
      generationSegments: [],
      packageBindings: [],
      results: [],
    };
    const saveCalls: { rev: number; versionIds: string[]; originKeys: string[] }[] = [];
    let currentDbRevision = 0;
    const savedOriginSnapshots = new Map<string, string>();
    const repositorySave = vi.fn(async (_pid: string, st: PromptWorkspaceState, expectedRev: number) => {
      expect(expectedRev).toBe(currentDbRevision);
      // Verify previously persisted origins were never mutated across incremental saves.
      for (const [verId, prevJson] of savedOriginSnapshots.entries()) {
        expect(JSON.stringify(st.history.origins[verId])).toBe(prevJson);
      }
      for (const ver of st.history.core.versions) {
        if (!savedOriginSnapshots.has(ver.id)) {
          savedOriginSnapshots.set(ver.id, JSON.stringify(st.history.origins[ver.id]));
        }
      }
      currentDbRevision += 1;
      saveCalls.push({
        rev: currentDbRevision,
        versionIds: st.history.core.versions.map((v) => v.id),
        originKeys: Object.keys(st.history.origins),
      });
      return { revision: currentDbRevision, state: structuredClone(st) };
    });
    const fillPortfolioBatch = vi.fn(async () => undefined);

    const engine = await import('@hairuibo/prompt-engine');
    let compileSeq = 0;
    vi.mocked(engine.compileWorkspaceModel).mockImplementation(async ({ director, selection, history, shotId }) => {
      compileSeq += 1;
      const verId = `pver_stream_${compileSeq}`;
      const shot = director.planning.directorIR.legacy.segments
        .flatMap((seg) => seg.shots)
        .find((s) => s.id === (shotId ?? 's-1'))!;
      const baseHistory = history ?? {
        core: { versions: [], descriptors: [] },
        origins: {},
        needsRegeneration: false,
      };
      const nextHistory = {
        ...baseHistory,
        core: {
          ...baseHistory.core,
          versions: [
            ...baseHistory.core.versions,
            { id: verId, shotId: shot.id, version: compileSeq, prompt: `prompt-${shot.id}`, stale: false },
          ],
        },
        origins: {
          ...baseHistory.origins,
          [verId]: {
            resultId: director.resultId,
            projectId: director.context.coreContext.project?.id ?? projectId,
            sourceFingerprint: director.sourceFingerprint,
            configuration: selection,
          },
        },
      };
      return {
        version: { id: verId },
        compiledOutput: {},
        history: nextHistory,
      } as never;
    });
    let batchCall = 0;
    vi.mocked(engine.generateWorkspaceDirector).mockImplementation(async (ctx, adapter) => {
      batchCall += 1;
      await adapter.generate({
        purpose: 'director_plan',
        systemPrompt: 'sys',
        prompt: `batch-${batchCall}`,
        responseFormat: 'json',
      });
      const seg =
        batchCall === 1
          ? { id: 'core-seg-1', durationSeconds: 60, narrativePurpose: '第一批', shots: [{ id: 's-1', actions: { events: [] } }] }
          : { id: 'core-seg-2', durationSeconds: 30, narrativePurpose: '第二批', shots: [{ id: 's-2', actions: { events: [] } }] };
      return {
        resultId: `res-raw-${batchCall}`,
        sourceFingerprint: 'fp-sync-test',
        context: ctx,
        generationPlanning: [],
        planning: { directorIR: { legacy: { subjects: [], segments: [seg] } } },
      } as never;
    });
    vi.mocked(engine.mergeBatchedDirectorPlans).mockImplementation(async (plans) => {
      const allSegs = plans.flatMap((p) => p.directorIR.legacy.segments);
      return {
        planning: {
          ...plans[0]!,
          directorIR: { legacy: { subjects: [], segments: allSegs } },
        },
        generationPlanning: [],
        segmentIdMaps: plans.map(
          (plan) =>
            new Map(
              plan.directorIR.legacy.segments.map((segment: { id: string }) => [
                segment.id,
                segment.id,
              ]),
            ),
        ),
      } as never;
    });

    const { PromptWorkspaceService } = await import('./prompt-workspace-service');
    const service = new PromptWorkspaceService({
      repository: {
        load: () => null,
        readRevision: () => currentDbRevision,
        save: repositorySave,
      } as never,
      readers: {
        project: () => ({ id: projectId, deletedAt: null, updatedAt: 'u1' }),
        script: () => ({
          document: { id: 'script-1', projectId, storyId, title: '主剧本' },
          blocks: [{ id: headingId, type: 'SCENE_HEADING', text: '第1场 预计时长：90秒', index: 0 }],
        }),
      } as never,
      guard: new PromptSessionGuard(() => active),
      media: vi.fn() as never,
      planning: vi.fn(async () => ({
        capabilities: { supportsImages: false },
        generate: async () => ({ data: {} }),
      })) as never,
      execution: vi.fn() as never,
      modelOptions: vi.fn() as never,
      production: () => prodState as never,
      syncSceneSegments: vi.fn((input) => ({
        changed: false,
        count: input.segmentDurations.length,
        totalSeconds: 80,
        segmentIds: ['seg-1', 'seg-2'],
      })),
      fillPortfolioBatch,
    });

    const streamDraft: PromptWorkspaceDraft = {
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      selection: { storyId, scriptId: 'script-1', sceneId: scene1Id, characters: [], assets: [] },
      input: {
        kind: 'SCRIPT',
        sceneHeadingBlockId: headingId,
        portfolioUnit: { id: scene1Id, kind: 'SCENE' },
        direction: '',
      },
      controls: {
        targetDuration: 90,
        maxSegmentSeconds: 30,
        segmentPlan: [
          { seconds: 30, reason: '一' },
          { seconds: 30, reason: '二' },
        ],
      },
      assetSelections: [],
      materialPlacements: [],
    };
    const twoSegProd = {
      ...prodState,
      segments: [
        { id: 'seg-1', workId: storyId, actOrEpisodeId: scene1Id, order: 0, sourceRevision: 1, durationSeconds: 30, state: 'ACTIVE' },
        { id: 'seg-2', workId: storyId, actOrEpisodeId: scene1Id, order: 1, sourceRevision: 1, durationSeconds: 30, state: 'ACTIVE' },
      ],
    };
    // Make two 40s segments so they split across 2 batches of [40s] + [40s] under 60s window.
    streamDraft.controls.targetDuration = 80;
    streamDraft.controls.segmentPlan = [
      { seconds: 40, reason: '一' },
      { seconds: 40, reason: '二' },
    ];
    twoSegProd.segments = [
      { id: 'seg-1', workId: storyId, actOrEpisodeId: scene1Id, order: 0, sourceRevision: 1, durationSeconds: 40, state: 'ACTIVE' },
      { id: 'seg-2', workId: storyId, actOrEpisodeId: scene1Id, order: 1, sourceRevision: 1, durationSeconds: 40, state: 'ACTIVE' },
    ];
    prodState.segments = twoSegProd.segments;

    const result = await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 0,
      requestId: randomUUID(),
      draft: streamDraft,
      planningModelProfileId: randomUUID(),
    });

    expect(saveCalls).toHaveLength(2);
    expect(saveCalls[0]!.versionIds).toEqual(['pver_stream_1']);
    expect(saveCalls[1]!.versionIds).toEqual(['pver_stream_1', 'pver_stream_2']);
    expect(fillPortfolioBatch).toHaveBeenCalledTimes(2);
    expect(fillPortfolioBatch).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        projectId,
        workId: storyId,
        actOrEpisodeId: scene1Id,
        versionIds: ['pver_stream_1'],
      }),
    );
    expect(fillPortfolioBatch).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        projectId,
        workId: storyId,
        actOrEpisodeId: scene1Id,
        versionIds: ['pver_stream_1', 'pver_stream_2'],
      }),
    );
    expect(result.portfolioStreamed).toBe(true);
    expect(result.revision).toBe(2);

    // When autoImportPortfolio is explicitly false, streaming import is skipped.
    fillPortfolioBatch.mockClear();
    repositorySave.mockClear();
    batchCall = 0;
    const disabledResult = await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 2,
      requestId: randomUUID(),
      draft: {
        ...streamDraft,
        controls: { ...streamDraft.controls, autoImportPortfolio: false },
      },
      planningModelProfileId: randomUUID(),
    });
    expect(fillPortfolioBatch).not.toHaveBeenCalled();
    expect(repositorySave).not.toHaveBeenCalled();
    expect(disabledResult.portfolioStreamed).toBeUndefined();
  });

  it('resumes from breakpoint by skipping prompted segments, carrying previous ending and rejecting when all segments have prompts', async () => {
    const projectId = randomUUID();
    const storyId = randomUUID();
    const scene1Id = randomUUID();
    const headingId = randomUUID();
    const active: PromptActiveSession = {
      projectId,
      sessionId: `session-${randomUUID()}`,
      readOnly: false,
    };
    const prodState = {
      projectId,
      divisions: [{ id: scene1Id, workId: storyId, kind: 'SCENE' }],
      segments: [
        { id: 'seg-1', workId: storyId, actOrEpisodeId: scene1Id, order: 0, sourceRevision: 1, durationSeconds: 10, state: 'ACTIVE', adoptedPromptBindingId: 'pb-1' },
        { id: 'seg-2', workId: storyId, actOrEpisodeId: scene1Id, order: 1, sourceRevision: 1, durationSeconds: 10, state: 'ACTIVE' },
        { id: 'seg-3', workId: storyId, actOrEpisodeId: scene1Id, order: 2, sourceRevision: 1, durationSeconds: 10, state: 'ACTIVE' },
      ],
      nodes: [
        { id: 'n-0', timeSeconds: 0, label: '起' },
        { id: 'n-1', timeSeconds: 10, label: '一止' },
        { id: 'n-2', timeSeconds: 20, label: '二止' },
        { id: 'n-3', timeSeconds: 30, label: '三止' },
      ],
      promptBindings: [
        { id: 'pb-1', projectId, workId: storyId, actOrEpisodeId: scene1Id, segmentId: 'seg-1', promptVariantId: 'var-1', promptVersionId: 'pver_done_1', stale: false, needsRegeneration: false, provenance: { sourceId: 'pver_done_1', sourceRevision: '1', createdAt: 't', confirmed: true } },
      ],
      characterBindings: [],
      shots: [],
      generationSegments: [],
      packageBindings: [],
      results: [],
    };
    let currentDbRevision = 1;
    const savedInitialState: PromptWorkspaceState = {
      schemaVersion: 'hairuibo-prompt-workspace/1',
      projectId,
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      selection: { storyId, scriptId: 'script-1', sceneId: scene1Id, characters: [], assets: [] },
      input: {
        kind: 'SCRIPT',
        sceneHeadingBlockId: headingId,
        portfolioUnit: { id: scene1Id, kind: 'SCENE' },
        direction: '',
      },
      controls: { targetDuration: 30, maxSegmentSeconds: 15, resumeFromBreakpoint: true },
      context: null,
      director: null,
      history: {
        core: {
          versions: [
            { id: 'pver_done_1', shotId: 's-done', version: 1, prompt: '前段结尾画面：周建国把通知书拍回铁门。', stale: false } as never,
          ],
          descriptors: [],
        },
        origins: {
          pver_done_1: {
            resultId: 'res-prev',
            projectId,
            sourceFingerprint: 'fp-prev',
            configuration: {
              professionalLevel: 'director',
              tokenMode: 'balanced',
              generationMode: 't2v',
              targetModel: 'minimax_h3',
              modelVersion: 'h3',
              outputMode: 'hairuibo_native_h3',
            },
          },
        },
        needsRegeneration: false,
      },
      executionPackages: [],
    };

    const adapterPrompts: string[] = [];
    const fillPortfolioBatch = vi.fn(async () => undefined);
    const engine = await import('@hairuibo/prompt-engine');
    let compileSeq = 0;
    vi.mocked(engine.compileWorkspaceModel).mockImplementation(async ({ director, selection, history, shotId }) => {
      compileSeq += 1;
      const verId = `pver_resume_${compileSeq}`;
      const shot = director.planning.directorIR.legacy.segments
        .flatMap((seg) => seg.shots)
        .find((s) => s.id === (shotId ?? 's-2'))!;
      return {
        version: { id: verId },
        compiledOutput: {},
        history: {
          ...history!,
          core: {
            ...history!.core,
            versions: [
              ...history!.core.versions,
              { id: verId, shotId: shot.id, version: compileSeq + 1, prompt: `resume-${shot.id}`, stale: false },
            ],
          },
          origins: {
            ...history!.origins,
            [verId]: {
              resultId: director.resultId,
              projectId,
              sourceFingerprint: director.sourceFingerprint,
              configuration: selection,
            },
          },
        },
      } as never;
    });
    vi.mocked(engine.generateWorkspaceDirector).mockImplementation(async (ctx, adapter) => {
      await adapter.generate({
        purpose: 'director_plan',
        systemPrompt: 'sys',
        prompt: 'director',
        responseFormat: 'json',
      });
      return {
        resultId: 'res-resume-batch',
        sourceFingerprint: 'fp-sync-test',
        context: ctx,
        generationPlanning: [],
        planning: {
          directorIR: {
            legacy: {
              subjects: [],
              segments: [
                { id: 'cseg-2', durationSeconds: 10, narrativePurpose: '二止', shots: [{ id: 's-2', actions: { events: [] } }] },
                { id: 'cseg-3', durationSeconds: 10, narrativePurpose: '三止', shots: [{ id: 's-3', actions: { events: [] } }] },
              ],
            },
          },
        },
      } as never;
    });

    const { PromptWorkspaceService } = await import('./prompt-workspace-service');
    const service = new PromptWorkspaceService({
      repository: {
        load: () => ({ revision: currentDbRevision, state: structuredClone(savedInitialState) }),
        readRevision: () => currentDbRevision,
        save: async (_pid: string, st: PromptWorkspaceState) => {
          currentDbRevision += 1;
          return { revision: currentDbRevision, state: structuredClone(st) };
        },
      } as never,
      readers: {
        project: () => ({ id: projectId, deletedAt: null, updatedAt: 'u1' }),
        script: () => ({
          document: { id: 'script-1', projectId, storyId, title: '主剧本' },
          blocks: [{ id: headingId, type: 'SCENE_HEADING', text: '第1场 预计时长：30秒', index: 0 }],
        }),
      } as never,
      guard: new PromptSessionGuard(() => active),
      media: vi.fn() as never,
      planning: vi.fn(async () => ({
        capabilities: { supportsImages: false },
        generate: async (req: { prompt: string }) => {
          adapterPrompts.push(req.prompt);
          return { data: {} };
        },
      })) as never,
      execution: vi.fn() as never,
      modelOptions: vi.fn() as never,
      production: () => prodState as never,
      fillPortfolioBatch,
    });

    const result = await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 1,
      requestId: randomUUID(),
      draft: {
        configuration: savedInitialState.configuration,
        selection: savedInitialState.selection,
        input: savedInitialState.input,
        controls: savedInitialState.controls,
        assetSelections: [],
        materialPlacements: [],
      },
      planningModelProfileId: randomUUID(),
    });

    expect(adapterPrompts).toHaveLength(1);
    expect(adapterPrompts[0]).toContain('"fullSceneDurationSeconds":30');
    expect(adapterPrompts[0]).toContain('前段结尾画面：周建国把通知书拍回铁门。');
    expect(result.state.director?.portfolioFill?.targets.map((t) => t.segmentId)).toEqual(['seg-2', 'seg-3']);
    expect(fillPortfolioBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        versionIds: ['pver_resume_1', 'pver_resume_2'],
      }),
    );

    // Reject cleanly if all segments already have prompts.
    for (const seg of prodState.segments) seg.adoptedPromptBindingId = 'pb-1';
    await expect(
      service.generate({
        projectId,
        sessionId: active.sessionId,
        revision: result.revision,
        requestId: randomUUID(),
        draft: {
          configuration: savedInitialState.configuration,
          selection: savedInitialState.selection,
          input: savedInitialState.input,
          controls: savedInitialState.controls,
          assetSelections: [],
          materialPlacements: [],
        },
        planningModelProfileId: randomUUID(),
      }),
    ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0021' });
  });

  it('regenerates a contiguous range (portfolioSegmentIds: [seg-2, seg-3]) in timeline order with preceding segment continuity', async () => {
    const projectId = randomUUID();
    const storyId = randomUUID();
    const scene1Id = randomUUID();
    const headingId = randomUUID();
    const active: PromptActiveSession = {
      projectId,
      sessionId: `session-${randomUUID()}`,
      readOnly: false,
    };
    const prodState = {
      projectId,
      divisions: [{ id: scene1Id, workId: storyId, kind: 'SCENE' }],
      segments: [
        { id: 'seg-1', workId: storyId, actOrEpisodeId: scene1Id, order: 0, sourceRevision: 1, durationSeconds: 8, state: 'ACTIVE', adoptedPromptBindingId: 'pb-1' },
        { id: 'seg-2', workId: storyId, actOrEpisodeId: scene1Id, order: 1, sourceRevision: 1, durationSeconds: 12, state: 'ACTIVE' },
        { id: 'seg-3', workId: storyId, actOrEpisodeId: scene1Id, order: 2, sourceRevision: 1, durationSeconds: 9, state: 'ACTIVE' },
        { id: 'seg-4', workId: storyId, actOrEpisodeId: scene1Id, order: 3, sourceRevision: 1, durationSeconds: 11, state: 'ACTIVE' },
      ],
      nodes: [
        { id: 'n-0', timeSeconds: 0, label: '起' },
        { id: 'n-1', timeSeconds: 8, label: '一止' },
        { id: 'n-2', timeSeconds: 20, label: '二止' },
        { id: 'n-3', timeSeconds: 29, label: '三止' },
        { id: 'n-4', timeSeconds: 40, label: '四止' },
      ],
      promptBindings: [
        { id: 'pb-1', projectId, workId: storyId, actOrEpisodeId: scene1Id, segmentId: 'seg-1', promptVariantId: 'var-1', promptVersionId: 'pver_done_1', stale: false, needsRegeneration: false, provenance: { sourceId: 'pver_done_1', sourceRevision: '1', createdAt: 't', confirmed: true } },
      ],
      characterBindings: [],
      shots: [],
      generationSegments: [],
      packageBindings: [],
      results: [],
    };
    let currentDbRevision = 1;
    const savedInitialState: PromptWorkspaceState = {
      schemaVersion: 'hairuibo-prompt-workspace/1',
      projectId,
      configuration: {
        professionalLevel: 'director',
        tokenMode: 'balanced',
        generationMode: 't2v',
        targetModel: 'minimax_h3',
        modelVersion: 'h3',
        outputMode: 'hairuibo_native_h3',
      },
      selection: { storyId, scriptId: 'script-1', sceneId: scene1Id, characters: [], assets: [] },
      input: {
        kind: 'SCRIPT',
        sceneHeadingBlockId: headingId,
        portfolioUnit: { id: scene1Id, kind: 'SCENE' },
        portfolioSegmentIds: ['seg-2', 'seg-3'],
        direction: '',
      },
      controls: { targetDuration: 21, maxSegmentSeconds: 15 },
      context: null,
      director: null,
      history: {
        core: {
          versions: [
            { id: 'pver_done_1', shotId: 's-done', version: 1, prompt: '前段结尾画面：周建国把通知书拍回铁门。', stale: false } as never,
          ],
          descriptors: [],
        },
        origins: {
          pver_done_1: {
            resultId: 'res-prev',
            projectId,
            sourceFingerprint: 'fp-prev',
            configuration: {
              professionalLevel: 'director',
              tokenMode: 'balanced',
              generationMode: 't2v',
              targetModel: 'minimax_h3',
              modelVersion: 'h3',
              outputMode: 'hairuibo_native_h3',
            },
          },
        },
        needsRegeneration: false,
      },
      executionPackages: [],
    };

    const adapterPrompts: string[] = [];
    const fillPortfolioBatch = vi.fn(async () => undefined);
    const engine = await import('@hairuibo/prompt-engine');
    let compileSeq = 0;
    vi.mocked(engine.compileWorkspaceModel).mockImplementation(async ({ director, selection, history, shotId }) => {
      compileSeq += 1;
      const verId = `pver_range_${compileSeq}`;
      const shot = director.planning.directorIR.legacy.segments
        .flatMap((seg) => seg.shots)
        .find((s) => s.id === (shotId ?? 's-2'))!;
      return {
        version: { id: verId },
        compiledOutput: {},
        history: {
          ...history!,
          core: {
            ...history!.core,
            versions: [
              ...history!.core.versions,
              { id: verId, shotId: shot.id, version: compileSeq + 1, prompt: `range-${shot.id}`, stale: false },
            ],
          },
          origins: {
            ...history!.origins,
            [verId]: {
              resultId: director.resultId,
              projectId,
              sourceFingerprint: director.sourceFingerprint,
              configuration: selection,
            },
          },
        },
      } as never;
    });
    vi.mocked(engine.generateWorkspaceDirector).mockImplementation(async (ctx, adapter) => {
      await adapter.generate({
        purpose: 'director_plan',
        systemPrompt: 'sys',
        prompt: 'director',
        responseFormat: 'json',
      });
      return {
        resultId: 'res-range-batch',
        sourceFingerprint: 'fp-sync-test',
        context: ctx,
        generationPlanning: [],
        planning: {
          directorIR: {
            legacy: {
              subjects: [],
              segments: [
                { id: 'cseg-2', durationSeconds: 12, narrativePurpose: '二止', shots: [{ id: 's-2', actions: { events: [] } }] },
                { id: 'cseg-3', durationSeconds: 9, narrativePurpose: '三止', shots: [{ id: 's-3', actions: { events: [] } }] },
              ],
            },
          },
        },
      } as never;
    });

    const { PromptWorkspaceService } = await import('./prompt-workspace-service');
    const service = new PromptWorkspaceService({
      repository: {
        load: () => ({ revision: currentDbRevision, state: structuredClone(savedInitialState) }),
        readRevision: () => currentDbRevision,
        save: async (_pid: string, st: PromptWorkspaceState) => {
          currentDbRevision += 1;
          return { revision: currentDbRevision, state: structuredClone(st) };
        },
      } as never,
      readers: {
        project: () => ({ id: projectId, deletedAt: null, updatedAt: 'u1' }),
        script: () => ({
          document: { id: 'script-1', projectId, storyId, title: '主剧本' },
          blocks: [{ id: headingId, type: 'SCENE_HEADING', text: '第1场 预计时长：40秒', index: 0 }],
        }),
      } as never,
      guard: new PromptSessionGuard(() => active),
      media: vi.fn() as never,
      planning: vi.fn(async () => ({
        capabilities: { supportsImages: false },
        generate: async (req: { prompt: string }) => {
          adapterPrompts.push(req.prompt);
          return { data: {} };
        },
      })) as never,
      execution: vi.fn() as never,
      modelOptions: vi.fn() as never,
      production: () => prodState as never,
      fillPortfolioBatch,
    });

    const result = await service.generate({
      projectId,
      sessionId: active.sessionId,
      revision: 1,
      requestId: randomUUID(),
      draft: {
        configuration: savedInitialState.configuration,
        selection: savedInitialState.selection,
        input: savedInitialState.input,
        controls: savedInitialState.controls,
        assetSelections: [],
        materialPlacements: [],
      },
      planningModelProfileId: randomUUID(),
    });

    expect(adapterPrompts).toHaveLength(1);
    const metaMatch = /HOST PRODUCTION LAYOUT \(author-owned, mandatory\):\n([^\n]+)/.exec(adapterPrompts[0]!);
    expect(metaMatch).not.toBeNull();
    const layoutMeta = JSON.parse(metaMatch![1]!) as {
      fullSceneDurationSeconds: number;
      previousBatchEnding?: string;
      targets: { sourceSceneStartSeconds: number; durationSeconds: number }[];
    };
    expect(layoutMeta.fullSceneDurationSeconds).toBe(40);
    expect(layoutMeta.previousBatchEnding).toBe('前段结尾画面：周建国把通知书拍回铁门。');
    expect(layoutMeta.targets.map((t) => [t.sourceSceneStartSeconds, t.durationSeconds])).toEqual([
      [8, 12],
      [20, 9],
    ]);

    expect(result.state.director?.portfolioFill?.targets.map((t) => t.segmentId)).toEqual([
      'seg-2',
      'seg-3',
    ]);
    expect(fillPortfolioBatch).toHaveBeenCalledWith(
      expect.objectContaining({
        versionIds: ['pver_range_1', 'pver_range_2'],
      }),
    );
  });
});

function idxBinding(projectId: string, workId: string, actOrEpisodeId: string, segmentId: string) {
  return [{ id: 'pb-v1', projectId, workId, actOrEpisodeId, segmentId, promptVariantId: 'v', promptVersionId: 'pver_v1', stale: false, needsRegeneration: false, provenance: { sourceId: 's', sourceRevision: '1', createdAt: 't', confirmed: true } }];
}
