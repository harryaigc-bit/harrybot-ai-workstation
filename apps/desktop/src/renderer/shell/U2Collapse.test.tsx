/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { U1Nav } from './U1Nav';
import { U2_COLLAPSIBLE, u2Collapse } from './u2-collapse';
import { SHELL_MODULES } from './modules';
import type { ShellModuleId } from './shell-types';

let host: HTMLDivElement;
let root: Root;

const mount = async (active: ShellModuleId): Promise<void> => {
  await act(async () => {
    root.render(
      createElement(U1Nav, { modules: SHELL_MODULES, active, onSelect: () => undefined }),
    );
  });
};
const toggle = (): HTMLButtonElement => {
  const found = host.querySelector<HTMLButtonElement>('[data-od-id="u1-u2-toggle"]');
  if (!found) throw new Error('no U2 toggle');
  return found;
};
const press = (element: Element): Promise<void> =>
  act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.localStorage.clear();
  u2Collapse.reset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('independent U2 collapse per module', () => {
  it('is enabled exactly for the modules that have a U2 and no controller of their own', () => {
    expect([...U2_COLLAPSIBLE].sort()).toEqual(
      ['characters', 'database', 'portfolio', 'prompts', 'workflow'].sort(),
    );
    for (const id of ['writing', 'comfyui', 'settings'] as const)
      expect(U2_COLLAPSIBLE.has(id)).toBe(false);
  });

  it('every module starts expanded; collapsing 提示词 leaves 角色库 and the others expanded', async () => {
    await mount('prompts');
    expect(toggle().disabled).toBe(false);
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    await press(toggle());
    expect(u2Collapse.isCollapsed('prompts')).toBe(true);
    expect(toggle().getAttribute('aria-pressed')).toBe('true');
    expect(toggle().getAttribute('aria-label')).toBe('展开二级侧边栏');
    for (const other of ['characters', 'portfolio', 'database', 'workflow'] as const)
      expect(u2Collapse.isCollapsed(other)).toBe(false);
    await mount('characters');
    expect(toggle().getAttribute('aria-pressed')).toBe('false');
    await press(toggle());
    expect(u2Collapse.isCollapsed('characters')).toBe(true);
    expect(u2Collapse.isCollapsed('prompts')).toBe(true);
    // expand 提示词 again: 角色库 keeps its own state
    await mount('prompts');
    await press(toggle());
    expect(u2Collapse.isCollapsed('prompts')).toBe(false);
    expect(u2Collapse.isCollapsed('characters')).toBe(true);
  });

  it('is disabled (and does nothing) for 写作台, ComfyUI and 总设置', async () => {
    for (const id of ['writing', 'comfyui', 'settings'] as const) {
      await mount(id);
      expect(toggle().disabled).toBe(true);
      await press(toggle());
      u2Collapse.toggle(id);
      expect(u2Collapse.isCollapsed(id)).toBe(false);
    }
  });

  it('the module buttons keep their order and behaviour, starting below the toggle', async () => {
    await mount('prompts');
    const nav = host.querySelector('#u1');
    expect(nav?.firstElementChild).toBe(toggle());
    expect(
      [...host.querySelectorAll('#u1 a[data-mod]')].map((el) => el.getAttribute('data-mod')),
    ).toEqual([
      'prompts',
      'writing',
      'characters',
      'portfolio',
      'database',
      'workflow',
      'comfyui',
      'settings',
    ]);
    expect(host.querySelector('#u1 a[data-mod="prompts"]')?.getAttribute('aria-current')).toBe(
      'page',
    );
  });

  it('is remembered across a reload of the window, per module', async () => {
    u2Collapse.toggle('portfolio');
    expect(JSON.parse(window.localStorage.getItem('hairuibo.shell.u2Collapsed') ?? '[]')).toEqual([
      'portfolio',
    ]);
    u2Collapse.reset();
    expect(u2Collapse.isCollapsed('portfolio')).toBe(true);
    expect(u2Collapse.isCollapsed('prompts')).toBe(false);
  });
});
