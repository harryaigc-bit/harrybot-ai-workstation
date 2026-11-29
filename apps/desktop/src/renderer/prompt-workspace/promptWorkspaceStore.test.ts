import { expect, it, vi } from 'vitest';
import type { PromptWorkspaceApi, PromptWorkspaceView } from '@hairuibo/ipc-contracts';
import { PromptWorkspaceStore } from './promptWorkspaceStore';

const project = {
  projectId: '11111111-1111-4111-8111-111111111111',
  sessionId: 'session-ui-test',
  projectRoot: '/test-only',
  projectDbPath: '/test-only/project.db',
  openedAt: '',
  projectFormatVersion: 1,
  readOnly: false,
};
const empty = (): PromptWorkspaceView => ({
  revision: 0,
  state: {
    schemaVersion: 'hairuibo-prompt-workspace/1',
    projectId: project.projectId,
    configuration: {
      professionalLevel: 'director',
      tokenMode: 'balanced',
      generationMode: 't2v',
      targetModel: 'minimax_h3',
      modelVersion: 'h3',
      outputMode: 'hairuibo_native_h3',
    },
    selection: { characters: [], assets: [] },
    input: { kind: 'NATURAL_LANGUAGE', text: '等待消息' },
    controls: {},
    context: null,
    director: null,
    history: { core: { versions: [], descriptors: [] }, origins: {}, needsRegeneration: false },
    executionPackages: [],
  },
});
function fixture() {
  let saved = empty();
  const core = {
    LOAD: vi.fn(async () => structuredClone(saved)),
    MODEL_OPTIONS: vi.fn(async () => ({
      targets: [],
      planning: [
        { id: 'test-model', providerId: 'test-provider', label: 'test only', available: true },
      ],
    })),
    SOURCE_OPTIONS: vi.fn(
      async (): Promise<Awaited<ReturnType<PromptWorkspaceApi['SOURCE_OPTIONS']>>> => ({
        stories: [],
        scenes: [],
        scripts: [],
        characters: [],
        assets: [],
        locations: [],
        limit: 100,
      }),
    ),
    GENERATE: vi.fn(async () => empty()),
    COMPILE: vi.fn(async () => empty()),
    SAVE: vi.fn(async () => {
      saved = { ...saved, revision: saved.revision + 1 };
      return structuredClone(saved);
    }),
    BUILD_CONTEXT: vi.fn(async () => empty()),
    SET_ACTIVE: vi.fn(async () => empty()),
    EDIT: vi.fn(async () => empty()),
    EVALUATE_STALE: vi.fn(async () => empty()),
    BUILD_EXECUTION: vi.fn(async () => empty()),
    RESOLVE_PROVIDER: vi.fn(async () => ({
      providerId: 'test-provider',
      status: 'compatible',
      reasons: [],
    })),
    CANCEL: vi.fn(async () => ({ cancelled: true })),
  };
  const store = new PromptWorkspaceStore({
    promptWorkspace: core as unknown as PromptWorkspaceApi,
    getCurrentProjectContext: async () => project,
    listRecentProjects: async () => ({ projects: [] }),
    openProject: async () => ({ ...project, name: 'test', type: 'MOVIE' }),
  });
  return { store, core };
}
it('keeps creative profile/depth/token/mode independent and retains legacy omission on load', async () => {
  const { store } = fixture();
  await store.init();
  expect(store.getState().draft?.configuration.creativeProfile).toBeUndefined();
  store.configure({ creativeProfile: 'MOVIE' });
  expect(store.getState().draft?.configuration).toMatchObject({
    creativeProfile: 'MOVIE',
    professionalLevel: 'director',
    tokenMode: 'balanced',
    generationMode: 't2v',
  });
  store.configure({ creativeProfile: 'SHORT_DRAMA' });
  store.configure({ creativeProfile: undefined });
  expect(store.getState().draft?.configuration).not.toHaveProperty('creativeProfile');
});

it('does not auto-compile missing old shots with newly selected output languages', async () => {
  const { store, core } = fixture();
  const view = empty();
  view.state.director = {
    context: { configuration: { ...view.state.configuration } },
    planning: {
      provenance: { contentFingerprint: 'old-plan' },
      directorIR: { legacy: { segments: [{ shots: [{ id: 'old-shot' }] }] } },
    },
  } as NonNullable<typeof view.state.director>;
  core.LOAD.mockResolvedValueOnce(view);
  await store.init();
  expect(store.missingShotIds()).toEqual(['old-shot']);
  store.configure({ outputLanguages: { final: 'en', dimensions: 'zh', emotion: 'zh' } });
  expect(store.missingShotIds()).toEqual([]);
  await store.completeShots();
  expect(core.COMPILE).not.toHaveBeenCalled();
});
it('saves and reloads the authoritative Main revision', async () => {
  const { store, core } = fixture();
  await store.init();
  await store.save();
  expect(core.SAVE).toHaveBeenCalledOnce();
  expect(store.getState().view?.revision).toBe(1);
  await store.init();
  expect(store.getState().view?.revision).toBe(1);
});
it('does not compile or publish a late generation response after cancellation', async () => {
  const { store, core } = fixture();
  await store.init();
  let release!: (view: PromptWorkspaceView) => void;
  core.GENERATE.mockImplementationOnce(
    () =>
      new Promise((done) => {
        release = done;
      }),
  );
  const pending = store.generate();
  await Promise.resolve();
  await store.cancel();
  const late = empty();
  late.state.input = { kind: 'NATURAL_LANGUAGE', text: 'late result must be ignored' };
  release(late);
  await pending;
  expect(core.COMPILE).not.toHaveBeenCalled();
  expect(store.getState().view?.state.input).toEqual(empty().state.input);
  expect(store.getState().notice).toBe('已取消。');
});
it('saves a model-only change by recompiling accepted IR without rebuilding Script facts', async () => {
  const { store, core } = fixture();
  const view = empty();
  view.state.director = {} as NonNullable<typeof view.state.director>; // UI-only transport fixture, not a Core validation fixture.
  core.LOAD.mockResolvedValueOnce(view);
  await store.init();
  store.configure({
    targetModel: 'seedance_2_0',
    modelVersion: '2.0',
    outputMode: 'hairuibo_native',
  });
  await store.save();
  expect(core.COMPILE).toHaveBeenCalledOnce();
  expect(core.BUILD_CONTEXT).not.toHaveBeenCalled();
  expect(core.GENERATE).not.toHaveBeenCalled();
});
it('keeps scene choices from the latest Story when earlier requests finish late', async () => {
  const { store, core } = fixture();
  await store.init();
  let release!: (value: Awaited<ReturnType<PromptWorkspaceApi['SOURCE_OPTIONS']>>) => void;
  core.SOURCE_OPTIONS.mockImplementationOnce(
    () =>
      new Promise((done) => {
        release = done;
      }),
  );
  const earlier = store.chooseStory('story-old');
  await store.chooseStory('story-current');
  const old = {
    stories: [],
    scenes: [{ id: 'old-scene', label: 'old' }],
    scripts: [],
    characters: [],
    assets: [],
    locations: [],
    limit: 100,
  } as Awaited<ReturnType<PromptWorkspaceApi['SOURCE_OPTIONS']>>;
  release(old);
  await earlier;
  expect(store.getState().sources?.scenes).toEqual([]);
  expect(store.getState().draft?.selection.storyId).toBe('story-current');
});
it('publishes a Main-owned manual edit and adoption without generating Director facts', async () => {
  const { store, core } = fixture();
  await store.init();
  store.selectVersion('selected-version');
  const edited = empty();
  edited.revision = 4;
  core.EDIT.mockResolvedValueOnce(edited);
  await store.edit('保留人工修改');
  expect(core.EDIT).toHaveBeenCalledWith(
    expect.objectContaining({ versionId: 'selected-version', text: '保留人工修改' }),
  );
  expect(store.getState().view?.revision).toBe(4);
  await store.adopt();
  expect(core.SET_ACTIVE).toHaveBeenCalledWith(
    expect.objectContaining({ versionId: 'selected-version', revision: 4 }),
  );
  expect(core.GENERATE).not.toHaveBeenCalled();
  expect(core.BUILD_CONTEXT).not.toHaveBeenCalled();
});
it('keeps an adopted older Version selected and selects a newly appended edit', async () => {
  const { store, core } = fixture();
  const view = empty();
  // UI-only archive identity fixtures; Main owns validation and adoption.
  view.state.history.core.versions = [
    { id: 'pver_older' },
    { id: 'pver_latest' },
  ] as typeof view.state.history.core.versions;
  core.LOAD.mockResolvedValueOnce(view);
  core.SET_ACTIVE.mockResolvedValueOnce(view);
  await store.init();
  store.selectVersion('pver_older');
  await store.adopt();
  expect(store.getState().selectedVersionId).toBe('pver_older');
  const appended = structuredClone(view);
  appended.state.history.core.versions.push({
    id: 'pver_edit',
  } as (typeof appended.state.history.core.versions)[number]);
  core.EDIT.mockResolvedValueOnce(appended);
  await store.edit('人工编辑');
  expect(core.EDIT).toHaveBeenCalledWith(expect.objectContaining({ versionId: 'pver_older' }));
  expect(store.getState().selectedVersionId).toBe('pver_edit');
});

// What Electron hands the renderer when the main process rejects: the payload embedded in the text.
const electronRejection = (code: string): Error =>
  new Error(
    `Error invoking remote method 'hairuibo:prompt:generate': Error: {"code":"${code}","message":"Prompt Workspace operation could not be completed."}`,
  );
it.each([
  ['HAIRUIBO_PRM_E_0014', 'API Key'],
  ['HAIRUIBO_PRM_E_0015', '不提供所选模型'],
  ['HAIRUIBO_PRM_E_0016', 'API 地址'],
  ['HAIRUIBO_PRM_E_0017', '余额或配额'],
  ['HAIRUIBO_PRM_E_0018', '连不上'],
  ['HAIRUIBO_PRM_E_0019', '无法识别'],
  ['HAIRUIBO_PRM_E_0020', '没有返回结果'],
  ['HAIRUIBO_PRM_E_0021', '导演引擎'],
])('says why the prompt service refused (%s), not one generic line', async (code, expected) => {
  const { store, core } = fixture();
  await store.init();
  core.GENERATE.mockRejectedValueOnce(electronRejection(code));
  await store.generate();
  expect(store.getState().error).toContain(expected);
  expect(store.getState().error).not.toMatch(/请检查项目、来源或模型能力/);
  expect(core.COMPILE).not.toHaveBeenCalled();
  expect(store.getState().busy).toBe(false);
});
it('keeps the generic line for failures that did not come from the prompt service', async () => {
  const { store, core } = fixture();
  await store.init();
  core.GENERATE.mockRejectedValueOnce(electronRejection('HAIRUIBO_PRM_E_0011'));
  await store.generate();
  expect(store.getState().error).toBe('操作未完成，请检查项目、来源或模型能力后重试。');
});

it('shows a specific director validation rule in both the alert and generation log', async () => {
  const { store, core } = fixture();
  await store.init();
  const message = '导演方案校验没有通过：INVALID_EMOTION_STAGE_TIME（emotionArcs.0.1）。';
  core.GENERATE.mockRejectedValueOnce(
    new Error(JSON.stringify({ code: 'HAIRUIBO_PRM_E_0021', message })),
  );
  await store.generate();
  expect(store.getState().error).toBe(message);
  expect(store.getState().callLog.lines.some((line) => line.text.includes(message))).toBe(true);
  expect(core.COMPILE).not.toHaveBeenCalled();
});

it('follows the main process call log while generating and ends with the result of the whole task', async () => {
  vi.useFakeTimers();
  try {
    const { store, core } = fixture();
    await store.init();
    expect(store.getState().callLog).toEqual({ status: 'idle', lines: [] });
    const reads: string[] = [];
    let release!: (view: PromptWorkspaceView) => void;
    core.GENERATE.mockImplementationOnce(
      () =>
        new Promise((done) => {
          release = done;
        }),
    );
    (core as Record<string, unknown>)['CALL_LOG'] = vi.fn(
      async (request: { logRequestId: string }) => {
        reads.push(request.logRequestId);
        return {
          requestId: request.logRequestId,
          status: 'running',
          entries: [
            {
              at: new Date().toISOString(),
              level: 'info',
              text: '第 1 次模型调用 · 理解创作需求：已发送',
            },
          ],
        };
      },
    );
    const pending = store.generate();
    await vi.advanceTimersByTimeAsync(2500);
    // updates while the generation is still running
    expect(store.getState().callLog.status).toBe('running');
    expect(store.getState().callLog.lines.map((line) => line.text)).toEqual(
      expect.arrayContaining(['已提交：生成提示词', '第 1 次模型调用 · 理解创作需求：已发送']),
    );
    expect(reads.length).toBeGreaterThanOrEqual(2);
    expect(new Set(reads).size).toBe(1);
    expect(store.getState().busy).toBe(true);
    release(empty());
    await vi.advanceTimersByTimeAsync(10);
    await pending;
    const log = store.getState().callLog;
    expect(log.status).toBe('done');
    expect(log.lines.at(-1)).toMatchObject({ level: 'ok', text: '全部完成：提示词已生成' });
    expect(log.lines.some((line) => line.text.startsWith('开始编译提示词'))).toBe(true);
    const calls = (core as unknown as { CALL_LOG: { mock: { calls: unknown[] } } }).CALL_LOG.mock
      .calls.length;
    await vi.advanceTimersByTimeAsync(5000);
    expect(
      (core as unknown as { CALL_LOG: { mock: { calls: unknown[] } } }).CALL_LOG.mock.calls.length,
    ).toBe(calls);
  } finally {
    vi.useRealTimers();
  }
});

it('shows a failed generation as failed, with the reason, and survives a missing or failing log reader', async () => {
  const { store, core } = fixture();
  await store.init();
  core.GENERATE.mockRejectedValueOnce(
    new Error(
      'Error invoking remote method \'hairuibo:prompt:generate\': Error: {"code":"HAIRUIBO_PRM_E_0020","message":"提示词服务（x）在 120 秒内没有返回结果"}',
    ),
  );
  await store.generate();
  const log = store.getState().callLog;
  expect(log.status).toBe('failed');
  expect(log.lines.at(-1)).toMatchObject({ level: 'error' });
  expect(log.lines.at(-1)?.text).toContain('失败：');
  expect(store.getState().error).toContain('没有返回结果');
});

it('marks a cancelled generation as cancelled in the log', async () => {
  const { store, core } = fixture();
  await store.init();
  core.GENERATE.mockImplementationOnce(() => new Promise(() => undefined));
  void store.generate();
  await Promise.resolve();
  await Promise.resolve();
  await store.cancel();
  expect(store.getState().callLog.status).toBe('cancelled');
  expect(store.getState().callLog.lines.at(-1)?.text).toBe('已取消');
});

it('compiles every shot of a new result even when its plan fingerprint matches the previous generation', async () => {
  const { store, core } = fixture();
  const view = empty();
  view.state.director = {
    resultId: 'new-result',
    planning: {
      provenance: { contentFingerprint: 'same-plan' },
      directorIR: { legacy: { segments: [{ shots: [{ id: 'shot-1' }, { id: 'shot-2' }] }] } },
    },
  } as NonNullable<typeof view.state.director>;
  view.state.history.core.versions = [
    {
      id: 'old-shot',
      shotId: 'shot-1',
      sourceDirectorIR: { legacy: { metadata: { contentFingerprint: 'same-plan' } } },
    },
  ] as typeof view.state.history.core.versions;
  view.state.history.origins = {
    'old-shot': {
      resultId: 'old-result',
      projectId: view.state.projectId,
      sourceFingerprint: 'same-source',
      configuration: view.state.configuration,
    },
  };
  core.LOAD.mockResolvedValueOnce(view);
  await store.init();
  expect(store.missingShotIds()).toEqual(['shot-1', 'shot-2']);
});

it('persists generated prompts via SAVE before auto-filling Portfolio in SCRIPT mode', async () => {
  const { core } = fixture();
  const callSeq: string[] = [];
  const generated = empty();
  generated.state.input = {
    kind: 'SCRIPT',
    sceneHeadingBlockId: 'heading-1',
    portfolioUnit: { id: 'scene-1', kind: 'SCENE' },
  };
  generated.state.director = {
    resultId: 'res-auto-1',
    planning: {
      provenance: { contentFingerprint: 'fp-auto' },
      directorIR: { legacy: { segments: [{ shots: [{ id: 'shot-1' }] }] } },
    },
    portfolioFill: {
      workId: 'work-1',
      actOrEpisodeId: 'scene-1',
      targets: [
        {
          segmentId: 'seg-1',
          sourceRevision: 1,
          durationSeconds: 8,
          coreSegmentIds: ['cseg-1'],
        },
      ],
    },
  } as NonNullable<typeof generated.state.director>;
  generated.state.history.core.versions = [
    { id: 'ver-1', shotId: 'shot-1', version: 1, prompt: 'prompt text' },
  ] as typeof generated.state.history.core.versions;
  generated.state.history.origins = {
    'ver-1': {
      resultId: 'res-auto-1',
      projectId: project.projectId,
      sourceFingerprint: 'fp-1',
      configuration: generated.state.configuration,
    },
  };

  core.GENERATE.mockImplementationOnce(async () => {
    callSeq.push('GENERATE');
    return structuredClone(generated);
  });
  core.COMPILE.mockImplementationOnce(async () => {
    callSeq.push('COMPILE');
    return structuredClone(generated);
  });
  core.SAVE.mockImplementationOnce(async () => {
    callSeq.push('SAVE');
    return { ...structuredClone(generated), revision: 2 };
  });

  const portfolioApi = {
    LOAD: vi.fn(async () => {
      callSeq.push('PORTFOLIO_LOAD');
      return {
        project,
        production: { revision: 10, state: { segments: [] } },
      };
    }),
    MUTATE: vi.fn(async () => {
      callSeq.push('PORTFOLIO_MUTATE');
      return {
        project,
        production: { revision: 11, state: { segments: [] } },
      };
    }),
  };

  const scriptStore = new PromptWorkspaceStore({
    promptWorkspace: core as unknown as PromptWorkspaceApi,
    portfolio: portfolioApi as never,
    getCurrentProjectContext: async () => project,
    listRecentProjects: async () => ({ projects: [] }),
    openProject: async () => ({ ...project, name: 'test', type: 'MOVIE' }),
  } as never);

  await scriptStore.init();
  scriptStore.setDraft({
    configuration: generated.state.configuration,
    selection: { characters: [], assets: [], storyId: 'work-1', scriptId: 'script-1' },
    input: generated.state.input,
    controls: {},
    assetSelections: [],
    materialPlacements: [],
  });
  await scriptStore.generate();

  expect(callSeq).toEqual(['GENERATE', 'COMPILE', 'SAVE', 'PORTFOLIO_LOAD', 'PORTFOLIO_MUTATE']);
  expect(portfolioApi.MUTATE).toHaveBeenCalledWith(
    expect.objectContaining({
      command: expect.objectContaining({
        action: 'fill-prompts',
        resultId: 'res-auto-1',
        versionIds: ['ver-1'],
        mode: 'update-existing',
      }),
    }),
  );
  expect(scriptStore.getState().dirty).toBe(false);
});

it('skips redundant COMPILE and portfolio MUTATE when main already streamed batches, and respects autoImportPortfolio: false', async () => {
  const { store, core } = fixture();
  const streamed = empty();
  streamed.revision = 8;
  streamed.portfolioStreamed = true;
  streamed.state.input = {
    kind: 'SCRIPT',
    sceneHeadingBlockId: 'heading-1',
    portfolioUnit: { id: 'scene-1', kind: 'SCENE' },
  };
  streamed.state.selection = { characters: [], assets: [], storyId: 'work-1', scriptId: 'script-1' };
  streamed.state.director = {
    resultId: 'res-stream-1',
    planning: {
      provenance: { contentFingerprint: 'fp-final' },
      directorIR: {
        legacy: {
          segments: [
            { shots: [{ id: 'segment-1-shot-1' }] },
            { shots: [{ id: 'segment-2-shot-1' }] },
          ],
        },
      },
    },
  } as NonNullable<typeof streamed.state.director>;
  streamed.state.history.core.versions = [
    {
      id: 'v-b1',
      shotId: 'segment-1-shot-1',
      version: 1,
      prompt: 'p1',
      sourceDirectorIR: { legacy: { metadata: { contentFingerprint: 'fp-batch-1-partial' } } },
    },
    {
      id: 'v-b2',
      shotId: 'segment-2-shot-1',
      version: 2,
      prompt: 'p2',
      sourceDirectorIR: { legacy: { metadata: { contentFingerprint: 'fp-final' } } },
    },
  ] as typeof streamed.state.history.core.versions;
  streamed.state.history.origins = {
    'v-b1': {
      resultId: 'res-stream-1',
      projectId: project.projectId,
      sourceFingerprint: 'fp-1',
      configuration: streamed.state.configuration,
    },
    'v-b2': {
      resultId: 'res-stream-1',
      projectId: project.projectId,
      sourceFingerprint: 'fp-1',
      configuration: streamed.state.configuration,
    },
  };

  core.GENERATE.mockResolvedValueOnce(structuredClone(streamed));
  const portfolioApi = {
    LOAD: vi.fn(async () => ({ project, production: { revision: 1, state: { segments: [] } } })),
    MUTATE: vi.fn(async () => ({ project, production: { revision: 2, state: { segments: [] } } })),
  };
  const s = new PromptWorkspaceStore({
    promptWorkspace: core as unknown as PromptWorkspaceApi,
    portfolio: portfolioApi as never,
    getCurrentProjectContext: async () => project,
    listRecentProjects: async () => ({ projects: [] }),
    openProject: async () => ({ ...project, name: 'test', type: 'MOVIE' }),
  } as never);

  await s.init();
  s.setDraft({
    configuration: streamed.state.configuration,
    selection: streamed.state.selection,
    input: streamed.state.input,
    controls: {},
    assetSelections: [],
    materialPlacements: [],
  });
  await s.generate();
  expect(core.COMPILE).not.toHaveBeenCalled();
  expect(portfolioApi.MUTATE).not.toHaveBeenCalled();
  expect(s.getState().dirty).toBe(false);
  expect(s.getState().view?.revision).toBe(8);
  expect(s.missingShotIds()).toEqual([]);

  // Turning off autoImportPortfolio skips renderer-side portfolio MUTATE even when not pre-streamed.
  const nonStreamed = structuredClone(streamed);
  delete nonStreamed.portfolioStreamed;
  core.GENERATE.mockResolvedValueOnce(nonStreamed);
  s.setControls({ autoImportPortfolio: false });
  expect(s.getState().draft?.controls.autoImportPortfolio).toBe(false);
  await s.generate();
  expect(core.COMPILE).toHaveBeenCalledOnce();
  expect(portfolioApi.MUTATE).not.toHaveBeenCalled();
  void store;
});

it('rebuilds context on generationMode change instead of calling COMPILE, and clears stale autosave errors', async () => {
  const { store, core } = fixture();
  const view = empty();
  view.state.director = {} as NonNullable<typeof view.state.director>;
  core.LOAD.mockResolvedValueOnce(view);
  await store.init();

  store.configure({ generationMode: 'fl2v' });
  await store.save();
  expect(core.COMPILE).not.toHaveBeenCalled();
  expect(core.BUILD_CONTEXT).toHaveBeenCalledOnce();
  expect(core.SAVE).toHaveBeenCalledOnce();

  store.configure({ generationMode: 'r2v' });
  core.BUILD_CONTEXT.mockRejectedValueOnce(new Error('network blip'));
  expect(await store.autosave()).toBe(false);
  expect(store.getState().error).toBe('自动保存没有成功，请稍后重试。');

  // Retrying a successful autosave clears the transient autosave error automatically.
  core.BUILD_CONTEXT.mockResolvedValueOnce(structuredClone(view));
  core.SAVE.mockResolvedValueOnce({ ...structuredClone(view), revision: 2 });
  expect(await store.autosave()).toBe(true);
  expect(store.getState().error).toBeNull();

  // Manual dismiss also clears error.
  store.configure({ generationMode: 'i2v' });
  core.SAVE.mockRejectedValueOnce(new Error('disk busy'));
  expect(await store.autosave()).toBe(false);
  expect(store.getState().error).toBe('自动保存没有成功，请稍后重试。');
  store.dismissError();
  expect(store.getState().error).toBeNull();
});
