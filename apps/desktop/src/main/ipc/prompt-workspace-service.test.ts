import { expect, it, vi, afterEach } from 'vitest';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { HairuiboError, PROMPT_ERROR_CODES } from '@hairuibo/error-codes';
import { useWorkspaceFixture } from '../../../../../packages/prompt-workspace/src/testing/workspace-fixture';
import {
  DatabaseClient,
  DATABASE_SCOPES,
  MigrationRunner,
  getMigrationsForScope,
} from '@hairuibo/database';
import { ProjectRepository } from '@hairuibo/project-core';
import { StoryService, SceneService } from '@hairuibo/story-engine';
import { ScriptService } from '@hairuibo/screenplay-engine';
import { PromptWorkspaceRepository } from '@hairuibo/prompt-workspace';
import type { PromptModelAdapter } from '@prompt-skills/h3-prompt-director';
import type { PromptWorkspaceDraft } from '@hairuibo/ipc-contracts';
import { readPromptFactsSync, createLegacyPromptSourceFingerprint } from '@hairuibo/prompt-engine';
import { PromptWorkspaceService } from './prompt-workspace-service';
import { readReferencedPromptVersionIds } from './prompt-referenced-versions';
import type { PromptWorkspaceState } from '@hairuibo/prompt-domain';
import { PromptSessionGuard, type PromptActiveSession } from './prompt-session-guard';
import { createPromptFactReaders } from './prompt-fact-readers';

const fixture = useWorkspaceFixture();
const clients: DatabaseClient[] = [];
afterEach(() => {
  for (const client of clients.splice(0)) client.disconnect();
  vi.restoreAllMocks();
});

function serviceFixture(
  planning: (
    id: string,
    signal: AbortSignal,
    onEvent?: (event: { level: 'info' | 'ok' | 'error'; text: string }) => void,
  ) => Promise<PromptModelAdapter> = async () => {
    throw new Error('test transport unavailable');
  },
) {
  const global = new DatabaseClient({
    scope: DATABASE_SCOPES.GLOBAL,
    directoryPath: join(fixture.root, 'global'),
  });
  global.connect();
  clients.push(global);
  expect(
    new MigrationRunner().run(global.getDb(), getMigrationsForScope(DATABASE_SCOPES.GLOBAL)).errors,
  ).toEqual([]);
  let active: PromptActiveSession | null = {
    projectId: fixture.projectId,
    sessionId: `session-${randomUUID()}`,
    readOnly: false,
  };
  const scope = {
    projectId: active.projectId,
    sessionId: active.sessionId,
    requestId: randomUUID(),
    revision: 0,
  };
  const repository = new PromptWorkspaceRepository(fixture.db);
  const guard = new PromptSessionGuard(() => active);
  const service = new PromptWorkspaceService({
    repository,
    guard,
    readers: createPromptFactReaders(fixture.db, global.getDb()),
    planning,
    media: async () => {
      throw new Error('no selected medium');
    },
    execution: async () => {
      throw new Error('no selected execution provider');
    },
    modelOptions: async () => ({ targets: [], planning: [] }),
  });
  const draft: PromptWorkspaceDraft = {
    configuration: fixture.draft().configuration,
    input: fixture.draft().input,
    selection: fixture.draft().selection,
    controls: {},
    assetSelections: [],
    materialPlacements: [],
  };
  return {
    service,
    repository,
    guard,
    readers: createPromptFactReaders(fixture.db, global.getDb()),
    scope,
    draft,
    change(value: PromptActiveSession | null) {
      active = value;
    },
  };
}

it('persists clearing a Script source to an empty text draft without retaining its old context', async () => {
  const f = serviceFixture();
  await f.service.context({ ...f.scope, draft: f.draft });
  const saved = await f.service.save({ ...f.scope, requestId: randomUUID() });
  const empty: PromptWorkspaceDraft = {
    ...f.draft,
    input: { kind: 'NATURAL_LANGUAGE', text: '' },
    selection: { characters: [], assets: [] },
  };
  const cleared = await f.service.context({
    ...f.scope,
    revision: saved.revision,
    requestId: randomUUID(),
    draft: empty,
  });
  expect(cleared.state.context).toBeNull();
  await f.service.save({ ...f.scope, revision: saved.revision, requestId: randomUUID() });
  const reloaded = serviceFixture();
  const restored = await reloaded.service.load(reloaded.scope);
  expect(restored.state.input).toEqual({ kind: 'NATURAL_LANGUAGE', text: '' });
  expect(restored.state.selection.scriptId).toBeUndefined();
  expect(restored.state.context).toBeNull();
});

it('builds real public context, persists a nullable legacy draft and restores its owned revision', async () => {
  const f = serviceFixture();
  const initial = await f.service.load(f.scope);
  expect(initial.state.configuration.creativeProfile).toBeUndefined();
  expect(await f.repository.load(fixture.projectId)).toBeNull();
  const context = await f.service.context({ ...f.scope, requestId: randomUUID(), draft: f.draft });
  expect(context.state.context?.coreContext.project?.id).toBe(fixture.projectId);
  expect(context.state.sourceFactsFingerprint).toBeTruthy();
  const saved = await f.service.save({ ...f.scope, requestId: randomUUID() });
  expect(saved.revision).toBe(1);
  expect((await f.repository.load(fixture.projectId))?.state).toEqual(saved.state);
  expect(fixture.db.pragma('foreign_key_check')).toEqual([]);
  expect(fixture.db.pragma('integrity_check', { simple: true })).toBe('ok');
  const reopened = serviceFixture();
  expect((await reopened.service.load(reopened.scope)).revision).toBe(1);
});

it('persists independent output languages without translating or generating an existing result', async () => {
  const f = serviceFixture();
  const populatedState = await realCoreState();
  const state = await populatedState(fixture.draft());
  state.executionPackages = [];
  await f.repository.save(fixture.projectId, state, 0);
  const loaded = await f.service.load(f.scope);
  const draft: PromptWorkspaceDraft = {
    configuration: loaded.state.configuration,
    input: loaded.state.input,
    selection: loaded.state.selection,
    controls: loaded.state.controls,
    assetSelections: loaded.state.assetSelections ?? [],
    materialPlacements: loaded.state.materialPlacements ?? [],
  };
  // This shared populated fixture has independent authored facts. Reconcile them before measuring
  // the language-only change, so an unrelated input/fact change is not attributed to the setting.
  const baseline = await f.service.context({ ...f.scope, revision: loaded.revision, draft });
  const history = structuredClone(baseline.state.history);
  const outputLanguages = { final: 'en', dimensions: 'zh', emotion: 'en' } as const;
  await f.service.context({
    ...f.scope,
    revision: loaded.revision,
    requestId: randomUUID(),
    draft: { ...draft, configuration: { ...draft.configuration, outputLanguages } },
  });
  const saved = await f.service.save({
    ...f.scope,
    revision: loaded.revision,
    requestId: randomUUID(),
  });
  expect(saved.state.configuration.outputLanguages).toEqual(outputLanguages);
  expect(saved.state.history).toEqual(history);
  const reopened = serviceFixture();
  const restored = await reopened.service.load(reopened.scope);
  expect(restored.state.configuration.outputLanguages).toEqual(outputLanguages);
  expect(restored.state.history).toEqual(history);
  // a real Director Core plan (about 27 s alone): the suite's 30 s limit is too close under load
}, 60_000);

it('rejects compiling an old plan with a newly selected output language', async () => {
  const f = serviceFixture();
  const populatedState = await realCoreState();
  const state = await populatedState(fixture.draft());
  state.executionPackages = [];
  await f.repository.save(fixture.projectId, state, 0);
  const loaded = await f.service.load(f.scope);
  await expect(
    f.service.compile({
      ...f.scope,
      revision: loaded.revision,
      requestId: randomUUID(),
      configuration: {
        ...loaded.state.configuration,
        outputLanguages: { final: 'en', dimensions: 'zh', emotion: 'zh' },
      },
    }),
  ).rejects.toMatchObject({
    code: PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
    message: expect.stringContaining('输出语言设置仅对下一次生成生效'),
  });
  expect((await f.service.load({ ...f.scope, revision: loaded.revision })).state.history).toEqual(
    loaded.state.history,
  );
});

it('rechecks authored facts inside the real SQLite save transaction after asynchronous validation', async () => {
  const f = serviceFixture();
  await f.service.context({ ...f.scope, draft: f.draft });
  const original = f.repository.save.bind(f.repository);
  vi.spyOn(f.repository, 'save').mockImplementation((...args) => {
    const pending = original(...args);
    new ProjectRepository(fixture.db).update(fixture.projectId, {
      name: 'changed after save started',
    });
    return pending;
  });
  await expect(f.service.save({ ...f.scope, requestId: randomUUID() })).rejects.toMatchObject({
    code: 'HAIRUIBO_PRM_E_0007',
  });
  expect(await f.repository.load(fixture.projectId)).toBeNull();
});
it('public LOAD retains the same-revision unsaved working draft while checking newer committed publications', async () => {
  const f = serviceFixture();
  await f.service.load(f.scope);
  await f.service.context({ ...f.scope, requestId: randomUUID(), draft: f.draft });
  const saved = await f.service.save({ ...f.scope, requestId: randomUUID() });
  const scope = { ...f.scope, revision: saved.revision, requestId: randomUUID() };
  const working = await f.service.context({
    ...scope,
    draft: { ...f.draft, controls: { targetDuration: 1200 } },
  });
  const restored = await f.service.load({ ...scope, requestId: randomUUID() });
  expect(restored).toEqual(working);
  expect(restored.state.controls.targetDuration).toBe(1200);
  expect((await f.repository.load(fixture.projectId))?.state.controls).toEqual(
    saved.state.controls,
  );
});

it.each(['close', 'switch', 'reopen', 'cancel', 'supersede', 'facts'] as const)(
  'rejects pending generation after %s before entering Core planning or publishing state',
  async (change) => {
    let enter!: () => void, release!: (adapter: PromptModelAdapter) => void;
    const entered = new Promise<void>((done) => {
      enter = done;
    });
    const gate = new Promise<PromptModelAdapter>((done) => {
      release = done;
    });
    const planning = vi.fn(async () => {
      enter();
      return gate;
    });
    const f = serviceFixture(planning);
    await f.service.load(f.scope);
    const pending = f.service.generate({
      ...f.scope,
      draft: f.draft,
      planningModelProfileId: randomUUID(),
    });
    const rejected = expect(pending).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0007' });
    await entered;
    if (change === 'close') f.change(null);
    if (change === 'switch')
      f.change({
        projectId: fixture.otherId,
        sessionId: `session-${randomUUID()}`,
        readOnly: false,
      });
    if (change === 'reopen')
      f.change({ ...f.scope, sessionId: `session-${randomUUID()}`, readOnly: false });
    if (change === 'cancel')
      expect(
        f.service.cancel({
          ...f.scope,
          requestId: randomUUID(),
          cancelledRequestId: f.scope.requestId,
        }).cancelled,
      ).toBe(true);
    if (change === 'supersede')
      await f.service.context({
        ...f.scope,
        requestId: randomUUID(),
        draft: { ...f.draft, input: { kind: 'NATURAL_LANGUAGE', text: 'new user request' } },
      });
    if (change === 'facts')
      new ProjectRepository(fixture.db).update(fixture.projectId, {
        name: 'changed during planning request',
      });
    const generate = vi.fn(async () => {
      throw new Error('unexpected model call');
    });
    release({ generate });
    await rejected;
    expect(generate).not.toHaveBeenCalled();
    expect(await f.repository.load(fixture.projectId)).toBeNull();
    expect(await f.repository.load(fixture.otherId)).toBeNull();
  },
);

it('keeps a call log of the generation: what it did, and that it failed', async () => {
  const f = serviceFixture(async (_id, _signal, onEvent) => {
    onEvent?.({ level: 'info', text: '第 1 次模型调用 · 理解创作需求：已发送' });
    throw new Error('test transport unavailable');
  });
  await f.service.load(f.scope);
  await expect(
    f.service.generate({ ...f.scope, draft: f.draft, planningModelProfileId: randomUUID() }),
  ).rejects.toBeTruthy();
  const view = f.service.callLog({
    ...f.scope,
    requestId: randomUUID(),
    logRequestId: f.scope.requestId,
  });
  expect(view.status).toBe('failed');
  const texts = view.entries.map((entry) => entry.text);
  expect(texts[0]).toContain('开始生成');
  expect(texts).toContain('创作上下文已整理完成');
  expect(texts).toContain('第 1 次模型调用 · 理解创作需求：已发送');
  expect(view.entries.at(-1)).toMatchObject({
    level: 'error',
    text: expect.stringContaining('准备规划模型'),
  });
  expect(
    f.service.callLog({ ...f.scope, requestId: randomUUID(), logRequestId: randomUUID() }).status,
  ).toBe('unknown');
});

it('logs the exact safe director validation rule with the failing step', async () => {
  const detail = '导演方案校验没有通过：INVALID_EMOTION_STAGE_TIME（emotionArcs.0.1）。';
  const f = serviceFixture(async () => {
    throw new HairuiboError(PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED, detail);
  });
  await f.service.load(f.scope);
  await expect(
    f.service.generate({ ...f.scope, draft: f.draft, planningModelProfileId: randomUUID() }),
  ).rejects.toMatchObject({ message: detail });
  const log = f.service.callLog({
    ...f.scope,
    requestId: randomUUID(),
    logRequestId: f.scope.requestId,
  });
  expect(log.status).toBe('failed');
  expect(log.entries.at(-1)?.text).toContain(detail);
});

it('智能分段: the API model is asked for the total and the segments first, and its plan is logged as it is', async () => {
  const asked: string[] = [];
  const plan = {
    totalSeconds: 60,
    requestedByUser: true,
    segments: [8, 10, 8, 10, 8, 8, 8].map((seconds) => ({ seconds, reason: '剧情节拍结束' })),
  };
  const f = serviceFixture(async (_id, _signal, onEvent) => {
    onEvent?.({ level: 'info', text: 'adapter ready' });
    return {
      capabilities: {},
      generate: async (request: { prompt: string; metadata?: Record<string, unknown> }) => {
        asked.push(String(request.metadata?.['stage']));
        if (request.metadata?.['stage'] === 'segmentation') return { data: plan };
        throw new Error('the Director step is not part of this test');
      },
    };
  });
  await f.service.load(f.scope);
  await expect(
    f.service.generate({
      ...f.scope,
      draft: { ...f.draft, controls: { smartSegmentation: true } },
      planningModelProfileId: randomUUID(),
    }),
  ).rejects.toBeTruthy();
  // the segmentation call came first, before the Director's own calls
  expect(asked[0]).toBe('segmentation');
  const texts = f.service
    .callLog({ ...f.scope, requestId: randomUUID(), logRequestId: f.scope.requestId })
    .entries.map((entry) => entry.text);
  expect(texts).toContain(
    '智能分段已开启：请 API 模型按内容决定总时长和分段（简介里写明的时长会被采用）',
  );
  expect(texts).toContain(
    'API 规划完成：总时长 60 秒，共 7 段（8 / 10 / 8 / 10 / 8 / 8 / 8 秒），采用了简介里写明的时长',
  );
}, 120_000);

it('智能分段 OFF: no segmentation call is made at all', async () => {
  const asked: string[] = [];
  const f = serviceFixture(async () => ({
    capabilities: {},
    generate: async (request: { metadata?: Record<string, unknown> }) => {
      asked.push(String(request.metadata?.['stage']));
      throw new Error('stop');
    },
  }));
  await f.service.load(f.scope);
  await expect(
    f.service.generate({ ...f.scope, draft: f.draft, planningModelProfileId: randomUUID() }),
  ).rejects.toBeTruthy();
  expect(asked).not.toContain('segmentation');
});

/** Rewrite the saved workspace as a build that still counted the project's lastOpenedAt in the fingerprint saved it. */
async function saveAsLegacyBuild(f: ReturnType<typeof serviceFixture>) {
  new ProjectRepository(fixture.db).updateLastOpenedAt(fixture.projectId);
  await f.service.context({ ...f.scope, requestId: randomUUID(), draft: f.draft });
  const saved = await f.service.save({ ...f.scope, requestId: randomUUID() });
  const facts = readPromptFactsSync(fixture.projectId, saved.state.selection, f.readers);
  const legacy = createLegacyPromptSourceFingerprint(
    facts,
    saved.state.input,
    saved.state.controls,
  );
  expect(legacy).not.toBe(saved.state.sourceFactsFingerprint);
  const row = fixture.db
    .prepare('SELECT workspace_json FROM t_prompt_workspace WHERE project_id=?')
    .get(fixture.projectId) as { workspace_json: string };
  fixture.db
    .prepare('UPDATE t_prompt_workspace SET workspace_json=? WHERE project_id=?')
    .run(
      JSON.stringify({ ...JSON.parse(row.workspace_json), sourceFactsFingerprint: legacy }),
      fixture.projectId,
    );
  return { saved, legacy };
}

it('opening the project again does not make its saved workspace out of date (lastOpenedAt is not an authored fact)', async () => {
  const f = serviceFixture();
  await f.service.context({ ...f.scope, requestId: randomUUID(), draft: f.draft });
  const saved = await f.service.save({ ...f.scope, requestId: randomUUID() });
  new ProjectRepository(fixture.db).updateLastOpenedAt(fixture.projectId);
  const reopened = serviceFixture();
  const loaded = await reopened.service.load(reopened.scope);
  expect(loaded.state.sourceFactsFingerprint).toBe(saved.state.sourceFactsFingerprint);
  await expect(
    reopened.service.save({
      ...reopened.scope,
      revision: loaded.revision,
      requestId: randomUUID(),
    }),
  ).resolves.toBeDefined();
});

it('a workspace saved by a build that counted lastOpenedAt is re-stated in the current form when only the open time changed', async () => {
  const f = serviceFixture();
  const { saved, legacy } = await saveAsLegacyBuild(f);
  // the app was closed and opened again: the open time moved on
  new ProjectRepository(fixture.db).update(fixture.projectId, {
    lastOpenedAt: '2031-01-01T00:00:00.000Z',
  });
  const reopened = serviceFixture();
  const loaded = await reopened.service.load(reopened.scope);
  expect(loaded.state.sourceFactsFingerprint).not.toBe(legacy);
  expect(loaded.state.sourceFactsFingerprint).toBe(saved.state.sourceFactsFingerprint);
  await expect(
    reopened.service.save({
      ...reopened.scope,
      revision: loaded.revision,
      requestId: randomUUID(),
    }),
  ).resolves.toBeDefined();
});

it('a legacy fingerprint is NOT re-stated when an authored fact changed too: the workspace stays out of date', async () => {
  const f = serviceFixture();
  const { legacy } = await saveAsLegacyBuild(f);
  new ProjectRepository(fixture.db).update(fixture.projectId, {
    name: 'renamed after the plan was made',
    lastOpenedAt: '2031-01-01T00:00:00.000Z',
  });
  const reopened = serviceFixture();
  const loaded = await reopened.service.load(reopened.scope);
  expect(loaded.state.sourceFactsFingerprint).toBe(legacy);
  await expect(
    reopened.service.save({
      ...reopened.scope,
      revision: loaded.revision,
      requestId: randomUUID(),
    }),
  ).rejects.toMatchObject({ code: 'HAIRUIBO_PRM_E_0007' });
});

/** The prompt workspace package's real-Core test state (a generation and an adopted edit of it). */
async function realCoreState(): Promise<
  (draft: PromptWorkspaceState) => Promise<PromptWorkspaceState>
> {
  const path = '../../../../../packages/prompt-workspace/tests/populated-state.mjs';
  const module = (await import(/* @vite-ignore */ path)) as {
    populatedState: (draft: PromptWorkspaceState) => Promise<PromptWorkspaceState>;
  };
  return module.populatedState;
}

it('清除: keeps only the given version, persists the compaction and reports it', async () => {
  const populatedState = await realCoreState();
  const f = serviceFixture();
  const state = await populatedState(fixture.draft());
  state.executionPackages = [];
  await f.repository.save(fixture.projectId, state, 0);
  const loaded = await f.service.load(f.scope);
  const [first, edit] = loaded.state.history.core.versions;
  expect(loaded.state.history.core.versions.map((item) => item.version)).toEqual([1, 2]);
  const cleared = await f.service.clearVersions({
    ...f.scope,
    revision: loaded.revision,
    requestId: randomUUID(),
    keepVersionIds: [(edit as { id: string }).id],
  });
  // the view: one version, number 1
  expect(cleared.state.history.core.versions.map((item) => [item.id, item.version])).toEqual([
    [(edit as { id: string }).id, 1],
  ]);
  expect(cleared.revision).toBe(loaded.revision + 1);
  // and it is what is stored: a new session reads the same
  const stored = await f.repository.load(fixture.projectId);
  expect(stored?.state.history.core.versions.map((item) => item.version)).toEqual([1]);
  expect(
    stored?.state.history.core.versions.some((item) => item.id === (first as { id: string }).id),
  ).toBe(false);
  const reopened = serviceFixture();
  expect((await reopened.service.load(reopened.scope)).state.history.core.versions).toHaveLength(1);
});

it('清除: a version the Portfolio refers to is not deleted', async () => {
  const populatedState = await realCoreState();
  const f = serviceFixture();
  const state = await populatedState(fixture.draft());
  state.executionPackages = [];
  await f.repository.save(fixture.projectId, state, 0);
  const loaded = await f.service.load(f.scope);
  const [first, edit] = loaded.state.history.core.versions as { id: string }[];
  // the production data of the project binds a segment to the first version
  fixture.db
    .prepare(
      "INSERT INTO t_portfolio_production (id, project_id, revision, production_schema, production_json, created_at, updated_at) VALUES ('prod-1', ?, 1, 'test', ?, '2026-10-09T00:00:00.000Z', '2026-10-09T00:00:00.000Z')",
    )
    .run(fixture.projectId, JSON.stringify({ promptBindings: [{ promptVersionId: first?.id }] }));
  const withBinding = new PromptWorkspaceService({
    repository: f.repository,
    guard: f.guard,
    readers: f.readers,
    planning: async () => {
      throw new Error('unused');
    },
    media: async () => {
      throw new Error('unused');
    },
    execution: async () => {
      throw new Error('unused');
    },
    modelOptions: async () => ({ targets: [], planning: [] }),
    referencedVersionIds: (projectId) => readReferencedPromptVersionIds(fixture.db, projectId),
  });
  await withBinding.load(f.scope);
  const cleared = await withBinding.clearVersions({
    ...f.scope,
    revision: loaded.revision,
    requestId: randomUUID(),
    keepVersionIds: [edit?.id as string],
  });
  // nothing was deleted; the kept version is 1 and the referenced one follows
  expect(cleared.state.history.core.versions.map((item) => [item.id, item.version])).toEqual([
    [first?.id, 2],
    [edit?.id, 1],
  ]);
});

it('a portfolio publication witness rechecks authored prompt source facts at commit time', async () => {
  const f = serviceFixture();
  await f.service.context({ ...f.scope, draft: f.draft });
  const check = await f.service.sourceGuard(f.scope);
  expect(check).not.toThrow();
  new ProjectRepository(fixture.db).update(fixture.projectId, { name: '已修改的创作来源' });
  expect(check).toThrow();
});

it('rejects script scene generation without Portfolio segments when smartSegmentation is off, and proceeds into planning when smartSegmentation is on', async () => {
  const stories = new StoryService(fixture.db);
  const scenes = new SceneService(fixture.db);
  const scripts = new ScriptService(fixture.db);
  const story = stories.createStory({ projectId: fixture.projectId, title: '长街灯火' });
  const act = stories.createAct({ projectId: fixture.projectId, storyId: story.id, title: '第一幕' });
  const seq = stories.createSequence({ projectId: fixture.projectId, actId: act.id, title: '序列一' });
  const scene = scenes.createScene({
    projectId: fixture.projectId,
    sequenceId: seq.id,
    title: '第2场 渡轮站',
    summary: '主角在雨夜码头等候。',
  });
  const doc = scripts.createDocument({
    projectId: fixture.projectId,
    storyId: story.id,
    title: '第一稿',
  });
  const heading = scripts.addBlock(fixture.projectId, {
    documentId: doc.id,
    sceneId: scene.id,
    index: 0,
    type: 'SCENE_HEADING',
    text: '第2场 渡轮站',
  });
  scripts.addBlock(fixture.projectId, {
    documentId: doc.id,
    sceneId: scene.id,
    index: 1,
    type: 'ACTION',
    text: '主角撑伞走近码头。',
  });

  const generate = vi.fn(async () => {
    throw new Error('reached-model-planning');
  });
  const f = serviceFixture(async () => ({ generate }));
  await f.service.load(f.scope);

  const scriptDraftBase: PromptWorkspaceDraft = {
    ...f.draft,
    input: {
      kind: 'SCRIPT',
      sceneHeadingBlockId: heading.id,
      portfolioUnit: { id: scene.id, kind: 'SCENE' },
      direction: '',
    },
    selection: {
      storyId: story.id,
      scriptId: doc.id,
      sceneId: scene.id,
      characters: [],
      assets: [],
    },
  };

  // smartSegmentation OFF + 0 Portfolio segments -> rejected before calling model
  await expect(
    f.service.generate({
      ...f.scope,
      requestId: randomUUID(),
      draft: { ...scriptDraftBase, controls: { smartSegmentation: false } },
      planningModelProfileId: randomUUID(),
    }),
  ).rejects.toMatchObject({
    code: PROMPT_ERROR_CODES.PROMPT_DIRECTOR_REJECTED,
    message: expect.stringContaining('未在作品集创建分段'),
  });
  expect(generate).not.toHaveBeenCalled();

  // smartSegmentation ON + 0 Portfolio segments -> passes timeline guard and enters AI planning
  await expect(
    f.service.generate({
      ...f.scope,
      requestId: randomUUID(),
      draft: { ...scriptDraftBase, controls: { smartSegmentation: true } },
      planningModelProfileId: randomUUID(),
    }),
  ).rejects.toThrow();
  expect(generate).toHaveBeenCalled();
});
