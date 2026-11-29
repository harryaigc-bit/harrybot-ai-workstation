import { expect, it, vi } from 'vitest';
import { STORY_ERROR_CODES } from '@hairuibo/error-codes';
import { PortfolioStore } from './portfolio-store';
import { onStructureChanged } from '../shell/structure-events';
import { createPortfolioWorkspace } from '@hairuibo/portfolio-domain';
import { productionFixture } from '../../../../../packages/portfolio-domain/src/testing/production-fixture';
import type { PortfolioPageApi } from './portfolio-ui-state';
import type {
  PortfolioWorkspaceSaveRequest,
  WorkCreateRequest,
  WorkDto,
} from '@hairuibo/ipc-contracts';
import type { PersistedPortfolioWorkspace } from '@hairuibo/portfolio-production';

function fixture() {
  const production = {
    createdAt: '',
    projectId: '00000001-1000-4000-8000-000000000000',
    revision: 4,
    id: crypto.randomUUID(),
    updatedAt: '',
    state: productionFixture(),
  };
  const project = {
    projectId: production.state.projectId,
    sessionId: 'ui-session',
    readOnly: false,
    projectRoot: '',
    projectDbPath: '',
    openedAt: '',
    projectFormatVersion: 1,
  };
  const workspace = {
    ...createPortfolioWorkspace(
      project.projectId,
      production.state.works[0]!.id,
      production.state.divisions[0]!.id,
    ),
    route: 'PRODUCTION' as const,
    selectedSegmentId: production.state.segments[0]!.id,
    scrollTop: 80,
  };
  const events: string[] = [];
  const portfolio = {
    SOURCE_VERSION: vi.fn(async () => '1:0'),
    PREPARATION: vi.fn(async () => ({ works: [], work: null })),
    LOAD: vi.fn(async () => {
      events.push('business');
      return {
        production,
        sources: { works: [], divisions: [], characters: [], assets: [], promptHistory: null },
      };
    }),
    WORKSPACE_LOAD: vi.fn(async (): Promise<PersistedPortfolioWorkspace | null> => {
      events.push('workspace');
      return {
        id: 'ws',
        projectId: project.projectId,
        revision: 2,
        updatedAt: '',
        state: workspace,
      };
    }),
    WORKSPACE_SAVE: vi.fn(async (request: PortfolioWorkspaceSaveRequest) => ({
      id: 'ws',
      projectId: project.projectId,
      revision: request.revision + 1,
      updatedAt: '',
      state: request.state,
    })),
    SEGMENT_VIEW: vi.fn(async () => ({
      prompt: { segmentId: workspace.selectedSegmentId, bindings: [] },
      characters: [],
      shots: [],
      packages: [],
      results: [],
    })),
    MUTATE: vi.fn(async () => ({ ...production, revision: 5 })),
    DRAFT_LOAD: vi.fn(async () => null),
    DRAFT_SAVE: vi.fn(),
    MEDIA: vi.fn(),
  } satisfies PortfolioPageApi['portfolio'];
  const createWork = vi.fn(async (request: WorkCreateRequest): Promise<WorkDto> => ({
    storyId: 'ffffffff-1000-4000-8000-000000000000',
    projectId: request.projectId,
    title: request.title,
    category: request.category ?? null,
    locked: request.category !== undefined,
    collectionId: null,
    inPortfolio: request.category !== undefined,
    createdAt: '',
    updatedAt: '',
  }));
  const api = {
    portfolio,
    getCurrentProjectContext: vi.fn(async () => project),
    listRecentProjects: vi.fn(async () => ({ projects: [] })),
    openProject: vi.fn(),
    createWork,
    promptWorkspace: {
      MODEL_OPTIONS: vi.fn(async () => ({ targets: [], planning: [], execution: [] })),
    },
  } satisfies PortfolioPageApi;
  return { api, portfolio, project, workspace, production, events };
}
it('restores business before independent Workspace and keeps long duration and canonical references intact', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  expect(f.events.slice(0, 2)).toEqual(['business', 'workspace']);
  expect(store.getState().navigation?.selectedSegmentId).toBe(f.workspace.selectedSegmentId);
  expect(store.getState().production?.state.segments[0]?.durationSeconds).toBe(600);
});
it('keeps failed edits retryable and acknowledges saved only after actual mutation success', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  f.portfolio.MUTATE.mockRejectedValueOnce(new Error('safe test rejection'));
  const command = {
    action: 'create-division' as const,
    workId: f.production.state.works[0]!.id,
    title: '保留输入',
  };
  expect(await store.mutate(command)).toBe(false);
  expect(store.getState().saveStatus).toBe('error');
  expect(store.getState().production?.revision).toBe(4);
  await store.retry();
  expect(f.portfolio.MUTATE).toHaveBeenLastCalledWith(
    expect.objectContaining({ revision: 4, command }),
  );
  expect(store.getState().saveStatus).toBe('saved');
});
it('a mutation that met a newer stored revision reads it again and retries once with it', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  // a unit made in another module was stored meanwhile: the first write is refused as stale
  f.portfolio.MUTATE.mockRejectedValueOnce(new Error('stale revision'));
  f.portfolio.LOAD.mockResolvedValueOnce({
    production: { ...f.production, revision: 6 },
    sources: { works: [], divisions: [], characters: [], assets: [], promptHistory: null },
  });
  const command = {
    action: 'create-division' as const,
    workId: f.production.state.works[0]!.id,
    title: '新幕',
  };
  expect(await store.mutate(command)).toBe(true);
  expect(f.portfolio.MUTATE).toHaveBeenCalledTimes(2);
  expect(f.portfolio.MUTATE).toHaveBeenLastCalledWith(
    expect.objectContaining({ revision: 6, command }),
  );
});
it('creates a work through work:create with its platform, re-reads the production and tells the other modules', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  const heard: unknown[] = [];
  const stop = onStructureChanged((change) => heard.push(change));
  const loadsBefore = f.portfolio.LOAD.mock.calls.length;
  expect(await store.createWork('SHORT_DRAMA', '新短剧')).toBe(true);
  expect(f.api.createWork).toHaveBeenCalledWith({
    projectId: f.project.projectId,
    title: '新短剧',
    category: 'SHORT_DRAMA',
  });
  expect(f.portfolio.MUTATE).not.toHaveBeenCalled();
  expect(f.portfolio.LOAD.mock.calls.length).toBe(loadsBefore + 1);
  expect(heard).toEqual([
    expect.objectContaining({ scope: 'work', source: 'portfolio', projectId: f.project.projectId }),
  ]);
  stop();
});
it('says why a work cannot be created when the collection name is taken', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  f.api.createWork.mockRejectedValueOnce(
    new Error(
      JSON.stringify({ code: STORY_ERROR_CODES.WORK_COLLECTION_NAME_TAKEN, message: 'name taken' }),
    ),
  );

  expect(await store.createWork('MOVIE', '重名')).toBe(false);
  expect(store.getState().error).toContain('同名合集');
});
it('uses Workspace revision for selection and never sends Prompt facts as navigation', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  await store.selectSegment(f.workspace.selectedSegmentId, true);
  expect(f.portfolio.WORKSPACE_SAVE).toHaveBeenCalledWith(
    expect.objectContaining({
      revision: 2,
      state: expect.objectContaining({ managementOpen: true }),
    }),
  );
  const sent = f.portfolio.WORKSPACE_SAVE.mock.calls[0]?.[0].state;
  expect(sent).not.toHaveProperty('prompt');
  expect(f.portfolio.MUTATE).not.toHaveBeenCalled();
});
it('retry after an acknowledged mutation only refreshes views, never repeats the write', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  f.portfolio.LOAD.mockRejectedValueOnce(new Error('read failed after acknowledgement'));
  await store.mutate({
    action: 'create-division',
    workId: f.production.state.works[0]!.id,
    title: '仅创建一次',
  });
  expect(store.getState().production?.revision).toBe(5);
  expect(store.getState().saveStatus).toBe('error');
  await store.retry();
  expect(f.portfolio.MUTATE).toHaveBeenCalledTimes(1);
  expect(store.getState().saveStatus).toBe('saved');
});
it('serializes a pending viewport save before changing segment selection', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  let release = (): void => {};
  f.portfolio.WORKSPACE_SAVE.mockImplementationOnce(async (request) => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return {
      id: 'ws',
      projectId: f.project.projectId,
      revision: request.revision + 1,
      updatedAt: '',
      state: request.state,
    };
  });
  const scrolling = store.flushNavigation();
  await Promise.resolve();
  const selecting = store.selectSegment(f.workspace.selectedSegmentId, true);
  await Promise.resolve();
  await Promise.resolve();
  expect(f.portfolio.WORKSPACE_SAVE).toHaveBeenCalledTimes(1);
  release();
  await scrolling;
  await selecting;
  expect(f.portfolio.WORKSPACE_SAVE.mock.calls[1]?.[0].revision).toBe(3);
});
it('a new Short Drama division inherits the real work kind instead of the default Movie platform', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  f.production.state.works[0]!.kind = 'SHORT_DRAMA';
  f.workspace.platform = 'SHORT_DRAMA';
  await store.init();
  f.portfolio.WORKSPACE_LOAD.mockResolvedValueOnce(null);
  await store.navigate({
    actOrEpisodeId: crypto.randomUUID(),
    selectedSegmentId: null,
    route: 'PRODUCTION',
  });
  expect(store.getState().navigation?.platform).toBe('SHORT_DRAMA');
  expect(f.portfolio.WORKSPACE_SAVE).toHaveBeenLastCalledWith(
    expect.objectContaining({ state: expect.objectContaining({ platform: 'SHORT_DRAMA' }) }),
  );
});
it('background node draft persistence does not disable the save click triggered by input blur', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  const segment = f.production.state.segments[0]!;
  const draft = {
    schemaVersion: 'hairuibo-portfolio-draft/1' as const,
    projectId: f.project.projectId,
    workId: segment.workId,
    actOrEpisodeId: segment.actOrEpisodeId,
    segmentId: segment.id,
    nodeId: segment.startNodeId,
    label: '未丢失的修改',
  };
  let release = (): void => {};
  f.portfolio.DRAFT_SAVE.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => {
      release = resolve;
    });
    return {
      id: 'draft-test',
      projectId: f.project.projectId,
      revision: 1,
      updatedAt: '',
      state: draft,
    };
  });
  const pending = store.saveDraft(draft);
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  expect(store.getState().busy).toBe(false);
  release();
  expect(await pending).toBe(true);
});
it('serializes context transitions so an older division response cannot overwrite the last selection or its revision', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  const a = crypto.randomUUID(),
    b = crypto.randomUUID();
  let release = (): void => {};
  const calls: string[] = [];
  f.portfolio.WORKSPACE_LOAD.mockImplementation(async (...args: unknown[]) => {
    const request = args[0] as { actOrEpisodeId: string };
    calls.push(request.actOrEpisodeId);
    if (request.actOrEpisodeId === a)
      await new Promise<void>((resolve) => {
        release = resolve;
      });
    return {
      id: 'ws',
      projectId: f.project.projectId,
      revision: request.actOrEpisodeId === a ? 10 : 20,
      updatedAt: '',
      state: { ...f.workspace, actOrEpisodeId: request.actOrEpisodeId, selectedSegmentId: null },
    };
  });
  const first = store.navigate({ actOrEpisodeId: a, selectedSegmentId: null });
  for (let n = 0; n < 10; n++) await Promise.resolve();
  const second = store.navigate({ actOrEpisodeId: b, selectedSegmentId: null });
  for (let n = 0; n < 10; n++) await Promise.resolve();
  expect(calls).toEqual([a]);
  release();
  await Promise.all([first, second]);
  expect(store.getState().navigation?.actOrEpisodeId).toBe(b);
  expect(store.workspaceRevision).toBe(21);
});
it('refreshes active segment selection and segmentView when the built-in assistant mutates portfolio', async () => {
  const f = fixture(),
    store = new PortfolioStore(f.api);
  await store.init();
  const originalSegment = f.production.state.segments[0]!;
  const replacementSegment = {
    ...originalSegment,
    id: '00000099-1000-4000-8000-000000000000',
    previousSegmentIds: [originalSegment.id],
  };
  originalSegment.state = 'ARCHIVED';
  f.production.state.segments.push(replacementSegment);
  f.production.revision = 9;
  const viewsBefore = f.portfolio.SEGMENT_VIEW.mock.calls.length;
  await store.refreshStructure();
  expect(store.getState().production?.revision).toBe(9);
  expect(store.getState().navigation?.selectedSegmentId).toBe(replacementSegment.id);
  expect(f.portfolio.SEGMENT_VIEW.mock.calls.length).toBeGreaterThan(viewsBefore);
  expect(f.portfolio.SEGMENT_VIEW).toHaveBeenLastCalledWith(
    expect.objectContaining({ segmentId: replacementSegment.id }),
  );
});
