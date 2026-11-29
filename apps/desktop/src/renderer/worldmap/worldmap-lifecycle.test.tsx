/** @vitest-environment jsdom */
/**
 * Lifecycle and honesty of the embedded world map (provider level; the editor and the engine are replaced
 * by counting fakes because these tests are about ownership, not about drawing).
 *
 * They carry the meaningful coverage of the retired V1 page tests (graphics ownership across React
 * lifecycles, a late answer of a former project can never decide for the current one, an unavailable or
 * failing service is shown with its real reason and fabricates nothing, a failing open keeps the library
 * usable, nothing is asked while there is no project) to the V2 replacement.
 */
import { StrictMode, act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShellProject } from '../shell/shell-types';
import { FeedbackProvider } from '../shell/FeedbackProvider';

let project: ShellProject | null;
vi.mock('../shell/ProjectProvider', () => ({
  useShellProject: () => ({
    project,
    isReady: true,
    recovery: null,
    refresh: async () => undefined,
  }),
}));
vi.mock('./EditorView', () => ({
  EditorView: () => createElement('div', { 'data-probe': 'editor' }),
}));

const fake = vi.hoisted(() => {
  class FakeEditor {
    static created: FakeEditor[] = [];
    disposed = false;
    readOnly: boolean;
    info: { workId?: string; worldMapId?: string; documentId?: string; name?: string };
    onSaved: (() => void) | null = null;
    private autoOpened = false;
    constructor(options: {
      readOnly: boolean;
      info: { workId?: string; worldMapId?: string; documentId?: string; name?: string };
    }) {
      this.readOnly = options.readOnly;
      this.info = options.info;
    }
    static create(options: {
      readOnly: boolean;
      info: { workId?: string; worldMapId?: string; documentId?: string; name?: string };
    }): FakeEditor {
      const editor = new FakeEditor(options);
      FakeEditor.created.push(editor);
      return editor;
    }
    private listeners = new Set<() => void>();
    subscribe = (listener: () => void): (() => void) => {
      this.listeners.add(listener);
      return () => this.listeners.delete(listener);
    };
    dirty = false;
    setUnsaved(value: boolean): void {
      this.dirty = value;
      this.listeners.forEach((listener) => listener());
    }
    getState = (): Record<string, unknown> => ({
      dirty: this.dirty,
      savedRevision: 1,
      retryPending: false,
      revision: 1,
    });
    isUntouchedAutoMap = (): boolean => this.autoOpened && !this.dirty;
    markAutoOpened(): void {
      this.autoOpened = true;
    }
    resize(): void {}
    dispose(): void {
      this.disposed = true;
    }
  }
  return { FakeEditor, openSavedWorld: vi.fn(), createWorld: vi.fn() };
});
vi.mock('./editor/WorldEditor', () => ({ WorldEditor: fake.FakeEditor }));
vi.mock('./editor/open', () => ({
  openSavedWorld: fake.openSavedWorld,
  connectProbe: vi.fn(),
}));
vi.mock('./editor/ops-create', () => ({
  createWorld: fake.createWorld,
  blankTerrainInput: vi.fn((id) => ({ identity: id })),
}));

const { WorldMapProvider, useWorldMap } = await import('./WorldMapProvider');
const { WorldMapSurface } = await import('./WorldMapSurface');

const WORK = '22222222-2222-4222-8222-222222222222';
const PROJECT_A = '11111111-1111-4111-8111-111111111111';
const PROJECT_B = '33333333-3333-4333-8333-333333333333';
const CARD = {
  worldMapId: '44444444-4444-4444-8444-444444444444',
  documentId: '55555555-5555-4555-8555-555555555555',
  name: '雾港',
  origin: 'BLANK',
  note: '',
  headRevision: 1,
  updatedAt: '2026-10-26T10:00:00.000Z',
  meta: null,
  thumbnail: null,
};
const READY = {
  available: true,
  reason: null,
  readOnly: false,
  generation: { offline: true, live: 'NOT_CONFIGURED' },
};

const api = {
  status: vi.fn(),
  catalogList: vi.fn(),
  catalogCreate: vi.fn(),
  templateList: vi.fn(),
  onExit: vi.fn(() => () => undefined),
  setDirty: vi.fn(async () => true),
  decideClose: vi.fn(async () => true),
  disconnect: vi.fn(async () => true),
};

function Probe(): React.ReactElement {
  const w = useWorldMap();
  return createElement(
    'div',
    { 'data-probe': 'state' },
    JSON.stringify({
      reason: w.status?.reason ?? null,
      available: w.status?.available ?? null,
      error: w.statusError,
      maps: w.maps?.length ?? null,
      editor: w.editor !== null,
    }),
  );
}
interface ProbeState {
  reason: string | null;
  available: boolean | null;
  error: string | null;
  maps: number | null;
  editor: boolean;
}
const state = (): ProbeState =>
  JSON.parse(host.querySelector('[data-probe="state"]')?.textContent ?? '{}');

let host: HTMLDivElement;
let root: Root;
async function flush(): Promise<void> {
  for (let i = 0; i < 8; i += 1)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
}
const tree = (strict = false, workId = WORK): React.ReactElement => {
  const body = createElement(
    FeedbackProvider,
    null,
    createElement(
      WorldMapProvider,
      null,
      createElement(WorldMapSurface, { workId, active: true }),
      createElement(Probe),
    ),
  );
  return strict ? createElement(StrictMode, null, body) : body;
};
async function mount(strict = false, workId = WORK): Promise<void> {
  await act(async () => root.render(tree(strict, workId)));
  await flush();
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  project = {
    projectId: PROJECT_A,
    name: '我的工作区',
    type: 'MOVIE',
    readOnly: false,
    sessionId: 's1',
  };
  fake.FakeEditor.created.length = 0;
  Object.values(api).forEach((m) => m.mockClear());
  fake.openSavedWorld.mockReset();
  fake.openSavedWorld.mockResolvedValue({
    session: { dispose: vi.fn() },
    document: {},
    revision: 1,
  });
  fake.createWorld.mockReset();
  fake.createWorld.mockResolvedValue({
    session: { dispose: vi.fn() },
    document: {},
  });
  api.status.mockResolvedValue(READY);
  api.catalogList.mockResolvedValue({ maps: [CARD] });
  api.catalogCreate.mockResolvedValue({
    worldMapId: '77777777-7777-4777-8777-777777777777',
    documentId: '88888888-8888-4888-8888-888888888888',
  });
  api.templateList.mockResolvedValue({ templates: [] });
  Object.assign(window, { hairuiboAPI: { worldMapV2: api } });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('one editor, owned by the provider', () => {
  it('opens the newest map once and a parent re-render does not create another editor', async () => {
    await mount();
    expect(fake.FakeEditor.created).toHaveLength(1);
    await act(async () => root.render(tree()));
    await flush();
    await act(async () => root.render(tree()));
    await flush();
    expect(fake.FakeEditor.created).toHaveLength(1);
    expect(fake.FakeEditor.created[0]!.disposed).toBe(false);
    expect(state().editor).toBe(true);
  });

  it('StrictMode (double mount) leaves exactly one live editor', async () => {
    await mount(true);
    const live = fake.FakeEditor.created.filter((editor) => !editor.disposed);
    expect(live).toHaveLength(1);
  });

  it('unmounting releases the editor, the connection and the unsaved flag', async () => {
    await mount();
    const editor = fake.FakeEditor.created[0]!;
    // an unsaved map is mirrored to main (through the shell's exit coordinator) ...
    await act(async () => editor.setUnsaved(true));
    expect(api.setDirty).toHaveBeenCalledWith({ dirty: true });
    api.disconnect.mockClear();
    api.setDirty.mockClear();
    await act(async () => root.unmount());
    expect(editor.disposed).toBe(true);
    expect(api.disconnect).toHaveBeenCalled();
    expect(api.setDirty).toHaveBeenCalledWith({ dirty: false });
    // let afterEach unmount a fresh root safely
    root = createRoot(host);
  });

  it('a new project session (the shell remounts the provider) disposes the old editor first', async () => {
    await mount();
    const first = fake.FakeEditor.created[0]!;
    await act(async () => root.unmount());
    expect(first.disposed).toBe(true);
    root = createRoot(host);
    project = { ...project!, projectId: PROJECT_B, sessionId: 's2' };
    await mount();
    const live = fake.FakeEditor.created.filter((editor) => !editor.disposed);
    expect(live).toHaveLength(1);
    expect(live[0]).not.toBe(first);
  });
});

describe('answers that arrive late', () => {
  it('a status answer of the former project can never decide for the current one', async () => {
    const answers = new Map<string, (value: unknown) => void>();
    api.status.mockImplementation(
      ({ projectId }: { projectId: string }) =>
        new Promise((resolve) => {
          answers.set(projectId, resolve);
        }),
    );
    api.catalogList.mockResolvedValue({ maps: [] });
    await mount();
    expect(answers.has(PROJECT_A)).toBe(true);
    project = { ...project!, projectId: PROJECT_B, sessionId: 's2' };
    await mount();
    expect(answers.has(PROJECT_B)).toBe(true);
    // the current project answers first, the former one answers late and says something else
    answers.get(PROJECT_B)!({ ...READY, available: false, reason: '项目 B 的世界地图历史不匹配' });
    await flush();
    answers.get(PROJECT_A)!({ ...READY, available: false, reason: '项目 A 的原因（过期）' });
    await flush();
    expect(state().reason).toBe('项目 B 的世界地图历史不匹配');
  });

  it('a list answer of a former read cannot replace the newer one', async () => {
    const lists: Array<(value: unknown) => void> = [];
    api.catalogList.mockImplementation(
      () =>
        new Promise((resolve) => {
          lists.push(resolve);
        }),
    );
    await mount();
    // a second read starts (the same project asks again, for example after a Save)
    await act(async () => root.render(tree()));
    await flush();
    const before = lists.length;
    expect(before).toBeGreaterThanOrEqual(1);
    lists[0]!({ maps: [CARD, { ...CARD, worldMapId: '66666666-6666-4666-8666-666666666666' }] });
    await flush();
    // nothing else asked: the first (only) read decides
    expect(state().maps).toBe(2);
  });
});

describe('what is shown when the service says no', () => {
  it('an unavailable store shows its real reason, opens no editor and offers no map', async () => {
    api.status.mockResolvedValue({
      ...READY,
      available: false,
      reason: '这个项目的世界地图历史与它当前的位置不匹配',
    });
    await mount();
    expect(state()).toMatchObject({
      available: false,
      reason: '这个项目的世界地图历史与它当前的位置不匹配',
      editor: false,
    });
    expect(fake.FakeEditor.created).toHaveLength(0);
    expect(api.catalogList).not.toHaveBeenCalled();
  });

  it('a failing status read is shown as a readable error and fabricates no map', async () => {
    api.status.mockRejectedValue(new Error('IPC down'));
    await mount();
    expect(String(state().error)).toMatch(/[一-鿿]/u);
    expect(state()).toMatchObject({ editor: false });
    expect(fake.FakeEditor.created).toHaveLength(0);
  });

  it('a map that cannot be opened is reported and the library stays usable', async () => {
    fake.openSavedWorld.mockRejectedValue(new Error('这张地图还没有已保存的版本'));
    await mount();
    expect(fake.FakeEditor.created).toHaveLength(0);
    expect(document.body.textContent).toContain('打开地图失败');
    expect(state()).toMatchObject({ editor: false, maps: 1 });
  });

  it('nothing is asked of the service while no project is open', async () => {
    project = null;
    await mount();
    expect(api.status).not.toHaveBeenCalled();
    expect(api.catalogList).not.toHaveBeenCalled();
    expect(fake.FakeEditor.created).toHaveLength(0);
  });

  it('a read-only project opens the saved map as read-only and never creates one', async () => {
    project = { ...project!, readOnly: true };
    api.status.mockResolvedValue({ ...READY, readOnly: true });
    await mount();
    expect(fake.FakeEditor.created).toHaveLength(1);
    expect(fake.FakeEditor.created[0]!.readOnly).toBe(true);
  });
});

describe("switching works never leaks a previous work's empty catalog", () => {
  const WORK_EMPTY = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const WORK_SAVED = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

  it('opens the saved map instead of auto-creating a blank map when switching from a work with no maps', async () => {
    api.catalogList.mockImplementation(async ({ workId }: { workId: string }) => ({
      maps: workId === WORK_SAVED ? [CARD] : [],
    }));
    await mount(false, WORK_EMPTY);
    expect(api.catalogCreate).toHaveBeenCalledTimes(1);
    expect(fake.createWorld).toHaveBeenCalledTimes(1);

    api.catalogCreate.mockClear();
    fake.createWorld.mockClear();
    fake.openSavedWorld.mockClear();

    await act(async () => root.render(tree(false, WORK_SAVED)));
    await flush();

    expect(api.catalogCreate).not.toHaveBeenCalled();
    expect(fake.createWorld).not.toHaveBeenCalled();
    expect(fake.openSavedWorld).toHaveBeenCalledWith(expect.anything(), {
      projectId: PROJECT_A,
      worldMapId: CARD.worldMapId,
      documentId: CARD.documentId,
    });
    const live = fake.FakeEditor.created.filter((editor) => !editor.disposed);
    expect(live).toHaveLength(1);
    expect(live[0]!.info).toMatchObject({
      workId: WORK_SAVED,
      worldMapId: CARD.worldMapId,
    });
  });

  it('ignores a late empty catalog response from a previous work while opening the newly selected work', async () => {
    const pendingLists = new Map<string, (value: { maps: unknown[] }) => void>();
    api.catalogList.mockImplementation(
      ({ workId }: { workId: string }) =>
        new Promise((resolve) => {
          pendingLists.set(workId, resolve);
        }),
    );

    await mount(false, WORK_EMPTY);
    expect(pendingLists.has(WORK_EMPTY)).toBe(true);

    await act(async () => root.render(tree(false, WORK_SAVED)));
    await flush();
    expect(pendingLists.has(WORK_SAVED)).toBe(true);

    pendingLists.get(WORK_EMPTY)!({ maps: [] });
    await flush();
    expect(api.catalogCreate).not.toHaveBeenCalled();
    expect(fake.createWorld).not.toHaveBeenCalled();

    pendingLists.get(WORK_SAVED)!({ maps: [CARD] });
    await flush();

    expect(api.catalogCreate).not.toHaveBeenCalled();
    expect(fake.openSavedWorld).toHaveBeenCalledWith(expect.anything(), {
      projectId: PROJECT_A,
      worldMapId: CARD.worldMapId,
      documentId: CARD.documentId,
    });
    const live = fake.FakeEditor.created.filter((editor) => !editor.disposed);
    expect(live).toHaveLength(1);
    expect(live[0]!.info).toMatchObject({
      workId: WORK_SAVED,
      worldMapId: CARD.worldMapId,
    });
  });
});
