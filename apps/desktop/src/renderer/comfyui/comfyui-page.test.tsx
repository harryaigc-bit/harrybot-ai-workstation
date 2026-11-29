/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Simulate } from 'react-dom/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ComfyConnectionView } from '@hairuibo/workflow-domain';
import { ComfyUiPage } from './ComfyUiPage';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  document.body.replaceChildren();
});

function view(
  status: ComfyConnectionView['status'],
  extra: Partial<ComfyConnectionView> = {},
): ComfyConnectionView {
  const messages: Record<string, string | null> = {
    UNCONFIGURED: '尚未配置 ComfyUI',
    CONNECTING: '正在连接 ComfyUI…',
    CONNECTED: null,
    UNREACHABLE: '无法连接到 ComfyUI',
    ACCESS_DENIED: 'ComfyUI 拒绝了访问',
  };
  return {
    status,
    endpoint: status === 'UNCONFIGURED' ? null : '127.0.0.1:8188',
    source: status === 'UNCONFIGURED' ? null : ('SESSION' as const),
    revision: 1,
    frontendReady: status === 'CONNECTED',
    frontendVersion: null,
    message: messages[status] ?? null,
    ...extra,
  };
}

async function mount(
  initial: ComfyConnectionView,
  connectError?: string,
  raf: (callback: () => void) => number = () => 1,
) {
  let push: ((next: ComfyConnectionView) => void) | null = null;
  const api = {
    STATE: vi.fn(() => Promise.resolve(initial)),
    CONNECT: vi.fn(() =>
      connectError ? Promise.reject(new Error(connectError)) : Promise.resolve(view('CONNECTING')),
    ),
    RECONNECT: vi.fn(() => Promise.resolve(view('CONNECTING'))),
    LAYOUT: vi.fn(() => Promise.resolve({ applied: true })),
    onStateChanged: vi.fn((listener: (next: ComfyConnectionView) => void) => {
      push = listener;
      return () => undefined;
    }),
  };
  (window as unknown as { hairuiboAPI: unknown }).hairuiboAPI = { comfyui: api };
  // Frames are not re-run automatically; the page re-arms one per frame while mounted.
  vi.stubGlobal('requestAnimationFrame', raf);
  vi.stubGlobal('cancelAnimationFrame', () => undefined);
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => {
    root.render(<ComfyUiPage />);
  });
  return {
    api,
    container,
    root,
    push: async (next: ComfyConnectionView) => {
      await act(async () => push?.(next));
    },
  };
}

describe('ComfyUiPage', () => {
  it('reports U3 placement and offers only the minimal connect entry when unconfigured', async () => {
    const { api, container } = await mount(view('UNCONFIGURED'));
    expect(api.LAYOUT).toHaveBeenCalledWith({
      visible: true,
      rect: { x: 0, y: 0, width: 0, height: 0 },
      theme: 'light',
    });
    expect(container.textContent).toContain('尚未配置 ComfyUI');
    expect(container.querySelector('label')?.textContent).toBe('ComfyUI 地址');
    expect(container.querySelector('button[type="submit"]')?.textContent).toBe('连接 ComfyUI');
    expect(container.textContent).toContain('地址只在本次运行中使用，不会保存。');
  });

  it('shows the Chinese validation error returned by Main', async () => {
    const { api, container } = await mount(
      view('UNCONFIGURED'),
      '公网 ComfyUI 地址必须使用 https。',
    );
    const input = container.querySelector('input') as HTMLInputElement;
    await act(async () => {
      Simulate.change(input, { target: { value: 'http://example.com' } as never });
    });
    await act(async () => {
      Simulate.submit(container.querySelector('form') as HTMLFormElement);
    });
    expect(api.CONNECT).toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      '公网 ComfyUI 地址必须使用 https。',
    );
  });

  it('renders connecting, unreachable and access-denied cards with reconnect', async () => {
    const page = await mount(view('CONNECTING'));
    expect(page.container.textContent).toContain('正在连接 ComfyUI…');
    expect(page.container.textContent).toContain('127.0.0.1:8188');
    await page.push(view('UNREACHABLE'));
    expect(page.container.textContent).toContain('无法连接到 ComfyUI');
    const buttons = [...page.container.querySelectorAll('button')].map((b) => b.textContent);
    expect(buttons).toEqual(['重新连接', '更换地址']);
    await act(async () => {
      Simulate.click(page.container.querySelector('button') as HTMLButtonElement);
    });
    expect(page.api.RECONNECT).toHaveBeenCalled();
    await page.push(view('ACCESS_DENIED'));
    expect(page.container.textContent).toContain('ComfyUI 拒绝了访问');
    expect(page.container.textContent).toContain('完成 ComfyUI 要求的登录');
  });

  it('renders nothing over the mirror once connected and hides the mirror on unmount', async () => {
    const page = await mount(view('CONNECTED'));
    expect(page.container.querySelector('.comfy-card')).toBeNull();
    await act(async () => page.root.unmount());
    roots.splice(0);
    expect(page.api.LAYOUT).toHaveBeenLastCalledWith({ visible: false, rect: null });
  });

  it('auto-populates the address field and transitions seamlessly when Colab pushes a mapped endpoint', async () => {
    const page = await mount(view('UNCONFIGURED'));
    const input = page.container.querySelector('#comfy-address') as HTMLInputElement;
    expect(input.value).toBe('');
    const cue = page.container.querySelector('[data-od-id="comfyui-colab-cue"]');
    expect(cue).not.toBeNull();
    expect(cue?.textContent).not.toContain('悬浮球');

    await page.push(
      view('CONNECTING', {
        endpoint: '127.0.0.1:18188',
        source: 'SESSION',
        message: '正在连接 ComfyUI…',
      }),
    );
    expect(page.container.textContent).toContain('正在连接 ComfyUI…');
    expect(page.container.textContent).toContain('127.0.0.1:18188');

    await page.push(
      view('UNREACHABLE', {
        endpoint: '127.0.0.1:18188',
        source: 'SESSION',
        message: '无法连接到 ComfyUI',
      }),
    );
    await act(async () => {
      const editBtn = [...page.container.querySelectorAll('button')].find(
        (b) => b.textContent === '更换地址',
      );
      editBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    const filledInput = page.container.querySelector('#comfy-address') as HTMLInputElement;
    expect(filledInput.value).toBe('127.0.0.1:18188');

    await page.push(view('CONNECTED', { endpoint: '127.0.0.1:18188' }));
    expect(page.container.querySelector('.comfy-card')).toBeNull();
  });
});

describe('ComfyUiPage placement tracking', () => {
  it('re-reports U3 when only its position changes, and stays quiet when nothing changes', async () => {
    const frames: (() => void)[] = [];
    let rect = { left: 148, top: 109, width: 1118, height: 628 };
    const spy = vi
      .spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockImplementation(() => ({ ...rect, right: 0, bottom: 0, x: 0, y: 0, toJSON: () => ({}) }));
    const page = await mount(view('CONNECTED'), undefined, (callback) => frames.push(callback));
    expect(page.api.LAYOUT).toHaveBeenLastCalledWith({
      visible: true,
      rect: { x: 148, y: 109, width: 1118, height: 628 },
      theme: 'light',
    });
    const initial = page.api.LAYOUT.mock.calls.length;
    await act(async () => frames.shift()?.());
    expect(page.api.LAYOUT.mock.calls.length).toBe(initial);
    rect = { left: 224, top: 116, width: 1118, height: 628 };
    await act(async () => frames.shift()?.());
    expect(page.api.LAYOUT).toHaveBeenLastCalledWith({
      visible: true,
      rect: { x: 224, y: 116, width: 1118, height: 628 },
      theme: 'light',
    });
    expect(page.api.LAYOUT.mock.calls.length).toBe(initial + 1);
    // the overlay is another document: a theme change is reported to it with the same request
    document.documentElement.dataset['theme'] = 'dark';
    await act(async () => frames.shift()?.());
    expect(page.api.LAYOUT).toHaveBeenLastCalledWith({
      visible: true,
      rect: { x: 224, y: 116, width: 1118, height: 628 },
      theme: 'dark',
    });
    delete document.documentElement.dataset['theme'];
    spy.mockRestore();
  });
});
