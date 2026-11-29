import { it, expect, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import * as module from './workflow-store';
import type {
  WorkflowApi,
  WorkflowContextView,
  WorkflowSourceView,
  ProjectContextResponse,
} from '@hairuibo/ipc-contracts';
const project = {
  projectId: randomUUID(),
  sessionId: 'session-contract',
  projectRoot: 'test-only',
  projectDbPath: 'test-only',
  openedAt: 'test-only',
  projectFormatVersion: 1,
  readOnly: false,
};
// Explicit transport fixtures for UI state behavior; never production data or runtime evidence.
function fixture() {
  const context: WorkflowContextView = {
    catalog: { revision: 0, works: [] },
    templates: [],
    readOnly: false,
    models: [],
  };
  const workflow = Object.fromEntries(
    [
      'CONTEXT',
      'SOURCE',
      'IMPORT',
      'SAVE_TEMPLATE',
      'INSPECT_TEMPLATE',
      'CHECK',
      'EXPORT',
      'RECORDS',
      'OPEN_RECORD',
      'CANCEL',
    ].map((key) => [key, vi.fn()]),
  ) as unknown as WorkflowApi;
  vi.mocked(workflow.CONTEXT).mockResolvedValue(context);
  vi.mocked(workflow.RECORDS).mockResolvedValue({ records: [], hasMore: false });
  vi.mocked(workflow.CANCEL).mockResolvedValue({ cancelled: true });
  return {
    api: {
      workflow,
      getCurrentProjectContext: vi.fn<() => Promise<ProjectContextResponse | null>>(
        async () => project,
      ),
    },
    context,
    workflow,
  };
}
it('opens with an empty real-source state and does not auto-create a project or source', async () => {
  expect(module.WorkflowStore).toBeTypeOf('function');
  const f = fixture(),
    store = new module.WorkflowStore(f.api);
  await store.init();
  expect(store.getState().source).toBeNull();
  expect(store.getState().context?.catalog.works).toEqual([]);
  expect(f.workflow.SOURCE).not.toHaveBeenCalled();
  expect(JSON.stringify(store.getState())).not.toMatch(/雾港纪事|v12/u);
});
it('export-session strategy invalidates checks without mutating the source or calling upstream adoption', async () => {
  const f = fixture(),
    store = new module.WorkflowStore(f.api);
  await store.init();
  const selection = {
    projectId: project.projectId,
    workId: randomUUID(),
    actOrEpisodeId: randomUUID(),
    mode: 'DIVISION' as const,
  };
  const source: WorkflowSourceView = {
    sourceToken: randomUUID(),
    selection,
    workKind: 'MOVIE',
    segments: [],
    skipped: [],
  };
  vi.mocked(f.workflow.SOURCE).mockResolvedValue(source);
  await store.selectSource(selection);
  store.setTemplates([randomUUID()]);
  vi.mocked(f.workflow.CHECK).mockResolvedValue({
    planToken: randomUUID(),
    generationCount: 0,
    readiness: { canExport: true, includedSegmentIds: [], skipped: [], issues: [] },
  });
  await store.check();
  expect(store.getState().check).not.toBeNull();
  const before = JSON.stringify(store.getState().source);
  store.setStrategy({ kind: 'UNIFORM', modelId: 'veo' });
  expect(store.getState().check).toBeNull();
  expect(store.getState().status).toBe('STALE');
  expect(JSON.stringify(store.getState().source)).toBe(before);
});
it('cannot export without a checked source', async () => {
  const f = fixture(),
    store = new module.WorkflowStore(f.api);
  await store.init();
  vi.mocked(f.workflow.EXPORT).mockResolvedValue({ cancelled: true });
  await store.export();
  expect(store.getState().status).not.toBe('SUCCESS');
  expect(f.workflow.EXPORT).not.toHaveBeenCalled();
});
async function ready() {
  const f = fixture(),
    store = new module.WorkflowStore(f.api);
  await store.init();
  const selection = {
    projectId: project.projectId,
    workId: randomUUID(),
    actOrEpisodeId: randomUUID(),
    mode: 'DIVISION' as const,
  };
  vi.mocked(f.workflow.SOURCE).mockResolvedValue({
    sourceToken: randomUUID(),
    selection,
    workKind: 'MOVIE',
    segments: [],
    skipped: [],
  });
  await store.selectSource(selection);
  store.setTemplates([randomUUID()]);
  vi.mocked(f.workflow.CHECK).mockResolvedValue({
    planToken: randomUUID(),
    generationCount: 1,
    readiness: { canExport: true, includedSegmentIds: [], skipped: [], issues: [] },
  });
  await store.check();
  return { ...f, store, selection };
}
it('checked export cancellation creates no success or record and permits safe retry', async () => {
  const f = await ready();
  vi.mocked(f.workflow.EXPORT).mockResolvedValue({ cancelled: true });
  await f.store.export();
  expect(f.workflow.EXPORT).toHaveBeenCalledOnce();
  expect(f.store.getState().status).toBe('IDLE');
  expect(f.store.getState().completed).toBeNull();
  expect(f.store.getState().records).toEqual([]);
  expect(f.store.getState().check).not.toBeNull();
});
it('a late check cannot overwrite a changed export strategy', async () => {
  const f = await ready();
  let resolve: ((value: Awaited<ReturnType<WorkflowApi['CHECK']>>) => void) | undefined;
  vi.mocked(f.workflow.CHECK).mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = f.store.check();
  f.store.setStrategy({ kind: 'UNIFORM', modelId: 'veo' });
  if (!resolve) throw new Error('Missing pending test response');
  resolve({
    planToken: randomUUID(),
    generationCount: 1,
    readiness: { canExport: true, includedSegmentIds: [], skipped: [], issues: [] },
  });
  await pending;
  expect(f.store.getState().check).toBeNull();
  expect(f.store.getState().strategy).toEqual({ kind: 'UNIFORM', modelId: 'veo' });
  expect(f.workflow.CANCEL).toHaveBeenCalled();
});
it('late source results after project close cannot repopulate stale context', async () => {
  const f = await ready();
  let resolve: ((value: WorkflowSourceView) => void) | undefined;
  vi.mocked(f.workflow.SOURCE).mockImplementation(
    () =>
      new Promise((done) => {
        resolve = done;
      }),
  );
  const pending = f.store.selectSource(f.selection);
  f.api.getCurrentProjectContext.mockResolvedValue(null);
  await f.store.refreshSession();
  if (!resolve) throw new Error('Missing pending test response');
  resolve({
    sourceToken: randomUUID(),
    selection: f.selection,
    workKind: 'MOVIE',
    segments: [],
    skipped: [],
  });
  await pending;
  expect(f.store.getState().project).toBeNull();
  expect(f.store.getState().source).toBeNull();
  expect(f.store.getState().check).toBeNull();
});
it('actual file selection precedes analysis/save and saved mapping can be selected for reuse', async () => {
  const f = fixture(),
    store = new module.WorkflowStore(f.api);
  await store.init();
  vi.mocked(f.workflow.IMPORT).mockResolvedValue({ cancelled: true });
  await store.importFile();
  expect(store.getState().imported).toBeNull();
  expect(f.workflow.SAVE_TEMPLATE).not.toHaveBeenCalled();
  vi.mocked(f.workflow.IMPORT).mockResolvedValue({
    cancelled: false,
    importToken: randomUUID(),
    sourceName: 'contract-test.json',
    format: 'COMFYUI_UI',
    slots: [],
    dependencies: [],
    unresolvedSlotIds: [],
  });
  await store.importFile();
  expect(store.getState().imported?.sourceName).toBe('contract-test.json');
  const saved = { id: randomUUID(), name: '契约模板', version: 2 };
  vi.mocked(f.workflow.SAVE_TEMPLATE).mockResolvedValue(saved);
  await store.saveImport([], '契约模板');
  store.setTemplates([saved.id]);
  expect(store.getState().templateIds).toEqual([saved.id]);
  expect(store.getState().context?.templates).toEqual([saved]);
  expect(f.workflow.IMPORT).toHaveBeenCalledTimes(2);
});
