// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { ShellRadialOpenContext } from '../shell/shell-radial-context';
import { ComfyUiPage } from './ComfyUiPage';

vi.mock('../tela/TelaStudioPage', () => ({
  TelaStudioPage: () => <p>原生操作台内容</p>,
}));

it('hides the native canvas and stops its layout loop on switching to Tela', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const layout = vi.fn(async () => ({ applied: true }));
  const requestFrame = vi.fn(() => 19);
  const cancelFrame = vi.fn();
  vi.stubGlobal('requestAnimationFrame', requestFrame);
  vi.stubGlobal('cancelAnimationFrame', cancelFrame);
  vi.stubGlobal('hairuiboAPI', {
    tela: {},
    comfyui: {
      STATE: async () => ({ status: 'UNCONFIGURED' }),
      onStateChanged: () => () => undefined,
      LAYOUT: layout,
    },
  });
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () => root.render(<ComfyUiPage engine="COMFYUI" />));
    expect(node.querySelector('.comfy-engine-switch')).toBeNull();
    expect(node.querySelector('.engine-shell-topbar')).toBeNull();
    expect(layout).toHaveBeenLastCalledWith(expect.objectContaining({ visible: true }));

    await act(async () => root.render(<ComfyUiPage engine="TELA" />));
    expect(cancelFrame).toHaveBeenCalledWith(19);
    expect(layout).toHaveBeenLastCalledWith({ visible: false, rect: null });
    expect(node.textContent).toContain('原生操作台内容');

    await act(async () => root.render(<ComfyUiPage engine="COMFYUI" />));
    expect(layout).toHaveBeenLastCalledWith(expect.objectContaining({ visible: true }));
    expect(requestFrame).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});

it('suspends connected native mirror with snapshot backdrop without squeezing when radial nav opens', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const snapshotDataUrl = 'data:image/jpeg;base64,ZmFrZS1zbmFwc2hvdA==';
  const layout = vi.fn(async (req: { overlayOnly?: boolean; rect?: unknown; visible?: boolean }) =>
    req.overlayOnly ? { applied: true, snapshotDataUrl } : { applied: true },
  );
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn(() => 23),
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('hairuiboAPI', {
    tela: {},
    comfyui: {
      STATE: async () => ({ status: 'CONNECTED', endpoint: 'http://127.0.0.1:8188' }),
      onStateChanged: () => () => undefined,
      LAYOUT: layout,
    },
  });
  const node = document.createElement('div');
  document.body.appendChild(node);
  const root = createRoot(node);
  try {
    await act(async () =>
      root.render(
        <ShellRadialOpenContext.Provider value={false}>
          <ComfyUiPage engine="COMFYUI" />
        </ShellRadialOpenContext.Provider>,
      ),
    );
    const initialCall = layout.mock.calls.at(-1)?.[0];
    expect(initialCall).toMatchObject({ visible: true });
    expect(initialCall?.overlayOnly).toBeUndefined();

    await act(async () =>
      root.render(
        <ShellRadialOpenContext.Provider value={true}>
          <ComfyUiPage engine="COMFYUI" />
        </ShellRadialOpenContext.Provider>,
      ),
    );
    expect(layout).toHaveBeenLastCalledWith(
      expect.objectContaining({
        visible: true,
        rect: initialCall?.rect,
        overlayOnly: true,
      }),
    );
    const backdrop = node.querySelector('img.comfy-frozen-backdrop');
    expect(backdrop).not.toBeNull();
    expect(backdrop?.getAttribute('src')).toBe(snapshotDataUrl);

    await act(async () =>
      root.render(
        <ShellRadialOpenContext.Provider value={false}>
          <ComfyUiPage engine="COMFYUI" />
        </ShellRadialOpenContext.Provider>,
      ),
    );
    const restoredCall = layout.mock.calls.at(-1)?.[0];
    expect(restoredCall).toMatchObject({ visible: true, rect: initialCall?.rect });
    expect(restoredCall?.overlayOnly).toBeUndefined();
    expect(node.querySelector('img.comfy-frozen-backdrop')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    node.remove();
    vi.unstubAllGlobals();
  }
});
