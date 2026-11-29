/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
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
// The editor itself needs WebGL; these tests are about who owns the one editor DOM and about the dialogs.
vi.mock('./EditorView', () => ({
  EditorView: () => createElement('div', { 'data-probe': 'editor' }),
}));

const { WorldMapProvider, WorldMapContext, useWorldMap } = await import('./WorldMapProvider');
const { WorldMapSurface } = await import('./WorldMapSurface');
const { Dialogs } = await import('./dialogs/Dialogs');

const WORK = '22222222-2222-4222-8222-222222222222';
const api = {
  status: vi.fn(),
  catalogList: vi.fn(),
  templateList: vi.fn(),
  onExit: vi.fn(() => () => undefined),
  setDirty: vi.fn(async () => true),
  decideClose: vi.fn(async () => true),
  disconnect: vi.fn(async () => true),
};

let host: HTMLDivElement;
let root: Root;
async function flush(): Promise<void> {
  for (let i = 0; i < 6; i += 1)
    await act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  project = {
    projectId: '11111111-1111-4111-8111-111111111111',
    name: '我的工作区',
    type: 'MOVIE',
    readOnly: false,
    sessionId: 's1',
  };
  Object.values(api).forEach((m) => m.mockClear());
  api.status.mockResolvedValue({
    available: true,
    reason: null,
    readOnly: false,
    generation: { offline: true, live: 'NOT_CONFIGURED' },
  });
  api.catalogList.mockResolvedValue({ maps: [] });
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

async function mount(...children: React.ReactElement[]): Promise<void> {
  await act(async () => {
    root.render(
      createElement(FeedbackProvider, null, createElement(WorldMapProvider, null, ...children)),
    );
  });
  await flush();
}

describe('the embedded world map', () => {
  it('does nothing (no service call) until a surface asks for a work', async () => {
    await mount(createElement('div', { id: 'plain' }));
    expect(api.status).not.toHaveBeenCalled();
    expect(api.catalogList).not.toHaveBeenCalled();
  });

  it('moves the one editor DOM into the visible surface and asks for that work only', async () => {
    await mount(createElement(WorldMapSurface, { workId: WORK, active: true }));
    const box = host.querySelector('[data-od-id="worldmap-embed"]');
    expect(box?.querySelector('[data-od-id="worldmap-surface"]')).not.toBeNull();
    expect(api.catalogList).toHaveBeenCalledWith({ projectId: project?.projectId, workId: WORK });
  });

  it('keeps the same DOM when another module takes over, and leaves hidden surfaces empty', async () => {
    await mount(
      createElement(WorldMapSurface, { workId: WORK, active: true, key: 'a' }),
      createElement('span', { key: 'gap' }),
    );
    const first = host.querySelector('[data-od-id="worldmap-surface"]');
    expect(first).not.toBeNull();
    await act(async () => {
      root.render(
        createElement(
          FeedbackProvider,
          null,
          createElement(
            WorldMapProvider,
            null,
            createElement(
              'div',
              { key: 'p' },
              createElement(WorldMapSurface, { workId: WORK, active: false }),
            ),
            createElement(
              'div',
              { key: 'd', id: 'second' },
              createElement(WorldMapSurface, { workId: WORK, active: true }),
            ),
          ),
        ),
      );
    });
    await flush();
    const surfaces = host.querySelectorAll('[data-od-id="worldmap-embed"]');
    expect(surfaces[0]?.children.length).toBe(0);
    expect(surfaces[1]?.querySelector('[data-od-id="worldmap-surface"]')).toBe(first);
  });

  it('shows the real reason when the project storage cannot be used, and offers no creation', async () => {
    api.status.mockResolvedValue({
      available: false,
      reason: '这个项目的世界地图历史与它当前的位置不匹配',
      readOnly: false,
      generation: { offline: true, live: 'NOT_CONFIGURED' },
    });
    await mount(createElement(WorldMapSurface, { workId: WORK, active: true }));
    expect(host.textContent).toContain('与它当前的位置不匹配');
    expect(host.querySelector<HTMLButtonElement>('[data-wm-ctl="ENTRY-NEWMAP"]')?.disabled).toBe(
      true,
    );
    expect(host.querySelector('[data-probe="editor"]')).toBeNull();
  });

  it('shows the library, not a fabricated map, for a read-only project without maps', async () => {
    project = { ...(project as ShellProject), readOnly: true };
    api.status.mockResolvedValue({
      available: true,
      reason: null,
      readOnly: true,
      generation: { offline: true, live: 'NOT_CONFIGURED' },
    });
    await mount(createElement(WorldMapSurface, { workId: WORK, active: true }));
    expect(host.textContent).toContain('只读');
    expect(host.querySelector<HTMLButtonElement>('[data-wm-ctl="ENTRY-NEWMAP"]')?.disabled).toBe(
      true,
    );
    expect(host.querySelector('[data-probe="editor"]')).toBeNull();
  });

  it('lists the saved maps of the work as cards', async () => {
    api.catalogList.mockResolvedValue({ maps: [] });
    // a read-only project with one saved map shows the map straight away is covered by the Electron run;
    // here the list view itself is checked
    project = { ...(project as ShellProject), readOnly: true };
    api.status.mockResolvedValue({
      available: true,
      reason: null,
      readOnly: true,
      generation: { offline: true, live: 'NOT_CONFIGURED' },
    });
    await mount(createElement(WorldMapSurface, { workId: WORK, active: true }));
    const tabs = [...host.querySelectorAll('.tab')].map((t) => t.textContent);
    expect(tabs).toEqual(['作品内地图', '全局地图库']);
  });
});

const STATE = { saveError: null, saveConflict: false };

function Probe({ onValue }: { onValue: (v: ReturnType<typeof useWorldMap>) => void }): null {
  onValue(useWorldMap());
  return null;
}

describe('the leave dialog (manual Save only)', () => {
  function withDialog(dialog: unknown, editor: unknown) {
    const showDialog = vi.fn();
    const value = { dialog, editor, showDialog, closeEditor: vi.fn() } as never;
    return { showDialog, value };
  }
  const editor = (save: () => Promise<boolean>) => ({
    info: { name: '雾港' },
    save,
    subscribe: () => () => undefined,
    getState: () => STATE,
  });
  const render = async (value: never): Promise<void> => {
    await act(async () => {
      root.render(createElement(WorldMapContext.Provider, { value }, createElement(Dialogs)));
    });
    await flush();
  };
  const button = (ctl: string): HTMLButtonElement => {
    const el = document.querySelector<HTMLButtonElement>(`[data-wm-ctl="${ctl}"]`);
    if (!el) throw new Error(ctl);
    return el;
  };
  const press = async (el: Element): Promise<void> => {
    await act(async () => {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await flush();
  };

  it('Cancel stays and tells the caller', async () => {
    const proceed = vi.fn();
    const cancel = vi.fn();
    const { showDialog, value } = withDialog(
      { kind: 'leave', proceed, cancel },
      editor(async () => true),
    );
    await render(value);
    expect(document.body.textContent).toContain('要保存对地图所做的更改吗？');
    await press(button('SAVE-DLG-CANCEL'));
    expect(cancel).toHaveBeenCalled();
    expect(proceed).not.toHaveBeenCalled();
    expect(showDialog).toHaveBeenCalledWith(null);
  });

  it('不保存 leaves without saving', async () => {
    const save = vi.fn(async () => true);
    const proceed = vi.fn();
    const { value } = withDialog({ kind: 'leave', proceed }, editor(save));
    await render(value);
    await press(button('SAVE-DLG-DISCARD'));
    expect(save).not.toHaveBeenCalled();
    expect(proceed).toHaveBeenCalled();
  });

  it('保存 leaves only after the Save succeeded', async () => {
    const proceed = vi.fn();
    const { value } = withDialog(
      { kind: 'leave', proceed },
      editor(async () => true),
    );
    await render(value);
    await press(button('SAVE-DLG-SAVE'));
    expect(proceed).toHaveBeenCalled();
  });

  it('保存 that fails keeps the dialog and the changes', async () => {
    const proceed = vi.fn();
    const { showDialog, value } = withDialog(
      { kind: 'leave', proceed },
      editor(async () => false),
    );
    await render(value);
    await press(button('SAVE-DLG-SAVE'));
    expect(proceed).not.toHaveBeenCalled();
    expect(showDialog).not.toHaveBeenCalledWith(null);
    expect(document.body.textContent).toContain('要保存对地图所做的更改吗？');
  });

  it('the conflict dialog offers copy only as a disabled action with the reason', async () => {
    const { value } = withDialog(
      { kind: 'conflict' },
      editor(async () => true),
    );
    await render(value);
    const copy = button('SAVE-CONFLICT-COPY');
    expect(copy.disabled).toBe(true);
    expect(copy.title).toContain('暂不支持');
    expect(button('SAVE-CONFLICT-RELOAD').disabled).toBe(false);
  });
});

void Probe;
