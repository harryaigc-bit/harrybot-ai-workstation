// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import type { PromptWorkspaceView } from '@hairuibo/ipc-contracts';
import { PromptWorkspaceStore, type PromptPageApi } from './promptWorkspaceStore';
import { createFakePromptApi } from './testing/fake-prompt-api';

async function setup() {
  const fake = createFakePromptApi({ planning: true });
  const store = new PromptWorkspaceStore(fake.api as unknown as PromptPageApi);
  await store.init();
  expect(store.getState().error).toBeNull();
  return { store, api: fake.promptWorkspace, host: fake.api };
}

it('ignores a late material refresh from another story', async () => {
  const { store, api } = await setup();
  await store.chooseStory('first');
  const sources = await api.SOURCE_OPTIONS();
  let finish!: () => void;
  api.SOURCE_OPTIONS.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve({ ...sources, scenes: [{ id: 'old', label: '旧场次' }] });
      }),
  );
  const old = store.refreshSources();
  await store.chooseStory('next');
  finish();
  await old;
  expect(store.getState().sources?.scenes).toEqual([]);
});

it('does not roll back a saved draft when an external refresh finishes late', async () => {
  const { store, api } = await setup();
  const stale = await api.LOAD();
  let finish!: () => void;
  api.LOAD.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(stale);
      }),
  );
  const old = store.refreshExternal();
  store.setDraft({
    ...store.getState().draft!,
    input: { kind: 'NATURAL_LANGUAGE', text: '新内容' },
  });
  expect(await store.autosave()).toBe(true);
  finish();
  await old;
  expect(store.getState().draft?.input).toMatchObject({ text: '新内容' });
});

it('serializes autosaves and saves edits made during the previous write', async () => {
  const { store, api } = await setup();
  const write = api.SAVE.getMockImplementation()!;
  let finish!: () => void;
  api.SAVE.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () => resolve(write());
      }),
  );
  const edit = (text: string): void =>
    store.setDraft({
      ...store.getState().draft!,
      input: { kind: 'NATURAL_LANGUAGE', text },
    });
  edit('一');
  const first = store.autosave();
  await vi.waitFor(() => expect(api.SAVE).toHaveBeenCalledTimes(1));
  edit('二');
  const second = store.autosave();
  expect(api.BUILD_CONTEXT).toHaveBeenCalledTimes(1);
  finish();
  await Promise.all([first, second]);
  expect(api.SAVE).toHaveBeenCalledTimes(2);
  expect(store.getState().view?.state.input).toMatchObject({ text: '二' });
  expect(store.getState().dirty).toBe(false);
});

it('waits for the saved revision before generating', async () => {
  const { store, api } = await setup();
  store.setDraft({ ...store.getState().draft!, input: { kind: 'NATURAL_LANGUAGE', text: '雨' } });
  const saving = store.autosave();
  const generating = store.generate(false);
  expect(api.GENERATE).not.toHaveBeenCalled();
  expect(await saving).toBe(true);
  await generating;
  const saved = await api.SAVE.mock.results[0]?.value;
  expect(api.GENERATE.mock.calls[0]?.[0]).toMatchObject({
    revision: (saved as PromptWorkspaceView).revision,
  });
});

it('reports whether generation actually imported the prompts', async () => {
  const { store, api } = await setup();
  const result = await store.generate(false);
  expect(store.getState().callLog.status).toBe('done');
  expect(result).toEqual({ importedToPortfolio: false });
  const view = (await api.LOAD()) as PromptWorkspaceView;
  api.GENERATE.mockResolvedValueOnce({ ...view, portfolioStreamed: true });
  expect(await store.generate(false)).toEqual({ importedToPortfolio: true });
});

it.each([true, false])('uses the actual portfolio write result (success = %s)', async (success) => {
  const { store, api, host } = await setup();
  const mutate = vi.fn(async () => {
    if (!success) throw new Error('write failed');
  });
  Object.assign(host, {
    portfolio: {
      LOAD: async () => ({ production: { revision: 3 } }),
      MUTATE: mutate,
    },
  });
  const compile = api.COMPILE.getMockImplementation()!;
  api.COMPILE.mockImplementation(async (request) => {
    const view = (await compile(request)) as PromptWorkspaceView;
    Object.assign(view.state.director!, {
      resultId: 'run',
      portfolioFill: { workId: 'work', actOrEpisodeId: 'scene', targets: [{ segmentId: 'seg' }] },
    });
    for (const origin of Object.values(view.state.history.origins)) {
      Object.assign(origin, { resultId: 'run' });
    }
    return view;
  });
  store.setDraft({
    ...store.getState().draft!,
    input: { kind: 'SCRIPT', sceneHeadingBlockId: 'heading' },
    selection: { characters: [], assets: [], storyId: 'work', scriptId: 'script' },
  });
  const result = await store.generate(false);
  expect(mutate).toHaveBeenCalledOnce();
  expect(store.getState().callLog.status).toBe('done');
  expect(result.importedToPortfolio).toBe(success);
});
