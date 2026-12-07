/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import { ModuleHost } from './ModuleHost';
import { SHELL_MODULES } from './modules';
import { U2_COLLAPSIBLE, u2Collapse } from './u2-collapse';
import type { ShellModuleDefinition, ShellModuleId, ShellProject } from './shell-types';

const TEST_PROJECT: ShellProject = {
  projectId: 'p-1',
  sessionId: 's-1',
  name: '测试项目',
  type: 'DRAMA',
  readOnly: false,
};

const TEST_MODULES: readonly ShellModuleDefinition[] = SHELL_MODULES.map((mod) => ({
  id: mod.id,
  label: mod.label,
  icon: mod.icon,
  placement: mod.placement,
  keepMounted: mod.keepMounted,
  requiresProject: mod.requiresProject,
  ...(mod.U2 ? { U2: () => createElement('div', { 'data-probe-u2': mod.id }, mod.label) } : {}),
  U3: () => createElement('div', { 'data-probe-u3': mod.id }, mod.label),
}));

let host: HTMLDivElement;
let root: Root;

const mount = async (active: ShellModuleId): Promise<void> => {
  await act(async () => {
    root.render(
      createElement(ModuleHost, {
        modules: TEST_MODULES,
        active,
        mounted: new Set([active]),
        subRoutes: {},
        project: TEST_PROJECT,
        navigate: () => undefined,
      }),
    );
  });
};

const toggle = (): HTMLButtonElement => {
  const dock = host.querySelector<HTMLButtonElement>(
    '.shell-view:not([hidden]) [data-od-id="u2-collapsed-dock"] [data-od-id="u1-u2-toggle"]',
  );
  const inline = host.querySelector<HTMLButtonElement>(
    '.shell-view:not([hidden]) .u2 [data-od-id="u1-u2-toggle"]',
  );
  const found = dock ?? inline;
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
    expect(host.querySelector('#view-prompts')?.getAttribute('data-u2-collapsed')).toBe('true');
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

  it('moves 总设置 out of U2 header and hides U2 toggle for 写作台, ComfyUI and 总设置', async () => {
    await mount('prompts');
    expect(host.querySelector('[data-od-id="u2-arc-header"] [data-od-id="u1-settings"]')).toBeNull();
    expect(host.querySelector('[data-od-id="u2-arc-header"] [data-od-id="u1-u2-toggle"]')).not.toBeNull();

    for (const id of ['writing', 'comfyui', 'settings'] as const) {
      await mount(id);
      expect(host.querySelector('[data-od-id="u1-u2-toggle"]')).toBeNull();
      u2Collapse.toggle(id);
      expect(u2Collapse.isCollapsed(id)).toBe(false);
    }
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
