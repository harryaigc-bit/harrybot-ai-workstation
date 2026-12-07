/** @vitest-environment jsdom */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';

const probe = vi.hoisted(
  (): {
    mounts: Record<string, number>;
    unmounts: Record<string, number>;
    renders: Record<string, number>;
  } => ({
    mounts: {},
    unmounts: {},
    renders: {},
  }),
);

vi.mock('../comfyui/ComfyUiPage', () => {
  const track = (name: string): void => {
    probe.mounts[name] = (probe.mounts[name] ?? 0) + 1;
  };
  const untrack = (name: string): void => {
    probe.unmounts[name] = (probe.unmounts[name] ?? 0) + 1;
  };
  const makeProbe = (name: string) =>
    function Probe(props: { subRoute: string | null }) {
      useEffect(() => {
        track(name);
        return () => untrack(name);
      }, []);
      return createElement('div', { 'data-probe': name, 'data-sub': props.subRoute ?? '' }, [
        createElement('input', { key: 'i', 'data-input': name }),
      ]);
    };
  return {
    ComfyUiPage: makeProbe('comfyui'),
  };
});

vi.mock('../prompt-workspace/PromptProvider', () => ({
  PromptProvider: (props: { children: unknown }) => props.children,
}));
vi.mock('../prompt-workspace/PromptU2', () => ({
  PromptU2: () => createElement('div', { 'data-probe': 'prompts-u2' }),
}));
vi.mock('../prompt-workspace/PromptU3', () => ({
  PromptU3: function PromptsProbe(props: { subRoute?: string | null }) {
    probe.renders['prompts'] = (probe.renders['prompts'] ?? 0) + 1;
    useEffect(() => {
      probe.mounts['prompts'] = (probe.mounts['prompts'] ?? 0) + 1;
      return () => {
        probe.unmounts['prompts'] = (probe.unmounts['prompts'] ?? 0) + 1;
      };
    }, []);
    return createElement('div', { 'data-probe': 'prompts', 'data-sub': props.subRoute ?? '' }, [
      createElement('input', { key: 'i', 'data-input': 'prompts' }),
    ]);
  },
}));
vi.mock('../portfolio/PortfolioProvider', () => ({
  PortfolioProvider: (props: { children: unknown }) => props.children,
}));
vi.mock('../portfolio/PortfolioU2', () => ({
  PortfolioU2: () => createElement('div', { 'data-probe': 'portfolio-u2' }),
}));
vi.mock('../portfolio/PortfolioU3', () => ({
  PortfolioU3: function PortfolioProbe(props: { subRoute?: string | null }) {
    useEffect(() => {
      probe.mounts['portfolio'] = (probe.mounts['portfolio'] ?? 0) + 1;
      return () => {
        probe.unmounts['portfolio'] = (probe.unmounts['portfolio'] ?? 0) + 1;
      };
    }, []);
    return createElement('div', { 'data-probe': 'portfolio', 'data-sub': props.subRoute ?? '' }, [
      createElement('input', { key: 'i', 'data-input': 'portfolio' }),
    ]);
  },
}));
// one object for every render, as the real provider's state is (a new one each time would never settle)
const databaseState = vi.hoisted(() => ({
  nav: { key: null, group: null, categoryPath: [] as string[], selected: null },
  overview: [] as unknown[],
}));
vi.mock('../database/DatabaseProvider', () => ({
  DatabaseProvider: (props: { children: unknown }) => props.children,
  // the reference library provider reads which library is open and the library overview
  useDatabase: () => databaseState,
}));
vi.mock('../database/DatabaseU2', () => ({
  DatabaseU2: () => createElement('div', { 'data-probe': 'database-u2' }),
}));
vi.mock('../database/DatabaseU3', () => ({
  DatabaseU3: function DatabaseProbe(props: { subRoute?: string | null }) {
    useEffect(() => {
      probe.mounts['database'] = (probe.mounts['database'] ?? 0) + 1;
      return () => {
        probe.unmounts['database'] = (probe.unmounts['database'] ?? 0) + 1;
      };
    }, []);
    return createElement('div', { 'data-probe': 'database', 'data-sub': props.subRoute ?? '' }, [
      createElement('input', { key: 'i', 'data-input': 'database' }),
    ]);
  },
}));

vi.mock('../workflow/WorkflowProvider', () => ({
  WorkflowProvider: (props: { children: unknown }) => props.children,
}));
vi.mock('../workflow/WorkflowU2', () => ({
  WorkflowU2: () => createElement('div', { 'data-probe': 'workflow-u2' }),
}));
vi.mock('../workflow/WorkflowU3', () => ({
  WorkflowU3: function WorkflowProbe(props: { subRoute?: string | null }) {
    useEffect(() => {
      probe.mounts['workflow'] = (probe.mounts['workflow'] ?? 0) + 1;
      return () => {
        probe.unmounts['workflow'] = (probe.unmounts['workflow'] ?? 0) + 1;
      };
    }, []);
    return createElement('div', { 'data-probe': 'workflow', 'data-sub': props.subRoute ?? '' }, [
      createElement('input', { key: 'i', 'data-input': 'workflow' }),
    ]);
  },
}));

import { AppShell } from './AppShell';

type ProjectContext = {
  projectId: string;
  projectRoot: string;
  projectDbPath: string;
  openedAt: string;
  projectFormatVersion: number;
  sessionId: string;
  readOnly: boolean;
} | null;

function installApi(context: ProjectContext, name = '雾港纪事', type = 'SHORT_DRAMA'): void {
  Object.assign(window, {
    hairuiboAPI: {
      getAppVersion: async () => ({ version: 'test' }),
      getPromptApiConfig: async () => ({ config: null, secureStorageAvailable: true }),
      listAiProviders: async () => ({ records: [] }),
      portfolio: {},
      getCurrentProjectContext: async () => context,
      listProjects: async () => ({
        projects: context
          ? [{ projectId: context.projectId, name, type, availability: 'AVAILABLE' }]
          : [],
      }),
    },
  });
}

const openProject: NonNullable<ProjectContext> = {
  projectId: 'p-1',
  projectRoot: 'redacted',
  projectDbPath: 'redacted',
  openedAt: '2026-10-20T00:00:00.000Z',
  projectFormatVersion: 1,
  sessionId: 's-1',
  readOnly: false,
};

let host: HTMLDivElement;
let root: Root;

async function mountShell(): Promise<void> {
  await act(async () => {
    root.render(createElement(AppShell));
  });
  await act(async () => {
    await Promise.resolve();
  });
}

function click(element: Element | null): Promise<void> {
  if (!element) throw new Error('element not found');
  return act(async () => {
    element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
}

const u1Button = (id: string): HTMLElement => {
  const button =
    host.querySelector<HTMLElement>(`#u1 [data-mod="${id}"]`) ??
    host.querySelector<HTMLElement>(`.shell-view:not([hidden]) [data-mod="${id}"]`);
  if (!button) throw new Error(`U1 button ${id} not found`);
  return button;
};

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  probe.mounts = {};
  probe.unmounts = {};
  probe.renders = {};
  window.localStorage.clear();
  window.history.replaceState(null, '', '#');
  document.documentElement.removeAttribute('data-theme');
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe('M14 application shell', () => {
  it('renders concentric corner 1/4-circle U1 (7 upper orbs + nested 总设置) with no U2 settings button', async () => {
    installApi(openProject);
    await mountShell();
    const shellApp = host.querySelector('.shell-app');
    expect(shellApp?.getAttribute('data-nav-corner')).toBe('top-left');
    const labels = [...host.querySelectorAll('#u1 .u1-sat .u1-sat-tip')].map((el) => el.textContent);
    expect(labels).toEqual([
      '工作流',
      '写作台',
      '角色库',
      '提示词',
      '作品集',
      '数据库',
      'ComfyUI',
    ]);
    expect(
      host.querySelector('#u1 .u1-quarter-settings[data-mod="settings"] .u1-sat-tip')?.textContent,
    ).toBe('总设置');
    expect(host.querySelector('[data-od-id="u2-arc-header"] [data-mod="settings"]')).toBeNull();
    expect(host.querySelector('[data-od-id="u2-arc-header"] .u2-arc-module-name')?.textContent).toBe('工作流');
    await click(host.querySelector('[data-od-id="u2-arc-theme-toggle"]'));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(host.querySelector('#u1')?.textContent).not.toContain('生成任务');
    expect(host.querySelectorAll('nav.u1-radial')).toHaveLength(1);
    expect(host.querySelector('.titlebar')?.textContent).toContain('哈睿波特 AI 工作站');
  });

  it('switches the corner 1/4-circle location live from 总设置 › 基础', async () => {
    installApi(openProject);
    await mountShell();
    expect(host.querySelector('.shell-app')?.getAttribute('data-nav-corner')).toBe('top-left');
    await click(u1Button('settings'));
    await click(host.querySelector('[data-od-id="set-base-nav-corner-bottom-left"]'));
    expect(host.querySelector('.shell-app')?.getAttribute('data-nav-corner')).toBe('bottom-left');
    expect(host.querySelector('#u1')?.getAttribute('data-corner')).toBe('bottom-left');
    expect(window.localStorage.getItem('hairuibo.shell.navCorner')).toBe('bottom-left');
  });

  it('shrinks the corner 1/4-circle to stealth mode when U2 is collapsed and restores it on expand', async () => {
    installApi(openProject);
    await mountShell();
    expect(host.querySelector('#u1')?.getAttribute('data-stealth')).toBeNull();
    expect(host.querySelector('#u1')?.classList.contains('is-stealth')).toBe(false);

    await click(host.querySelector('.shell-view:not([hidden]) [data-od-id="u1-u2-toggle"]'));
    expect(host.querySelector('#u1')?.getAttribute('data-stealth')).toBe('true');
    expect(host.querySelector('#u1')?.classList.contains('is-stealth')).toBe(true);

    await click(
      host.querySelector(
        '.shell-view:not([hidden]) [data-od-id="u2-collapsed-dock"] [data-od-id="u1-u2-toggle"]',
      ),
    );
    expect(host.querySelector('#u1')?.getAttribute('data-stealth')).toBeNull();
    expect(host.querySelector('#u1')?.classList.contains('is-stealth')).toBe(false);
  });

  it('mounts a module once and keeps its state while other modules are shown', async () => {
    installApi(openProject);
    await mountShell();
    await click(u1Button('prompts'));
    const input = host.querySelector<HTMLInputElement>('[data-input="prompts"]');
    expect(input).not.toBeNull();
    if (input) input.value = '切换后应保留';
    await click(u1Button('database'));
    expect(host.querySelector('#view-prompts')?.hasAttribute('hidden')).toBe(true);
    expect(host.querySelector('#view-database')?.hasAttribute('hidden')).toBe(false);
    await click(u1Button('prompts'));
    expect(host.querySelector<HTMLInputElement>('[data-input="prompts"]')).toBe(input);
    expect(input?.value).toBe('切换后应保留');
    expect(probe.mounts['prompts']).toBe(1);
    expect(probe.unmounts['prompts']).toBeUndefined();
  });

  it('does not mount a module until it is first visited', async () => {
    installApi(openProject);
    await mountShell();
    expect(host.querySelector('#view-prompts')).toBeNull();
    await click(u1Button('prompts'));
    expect(host.querySelector('#view-prompts')).not.toBeNull();
    expect(probe.mounts['prompts']).toBe(1);
  });

  it('unmounts ComfyUI when it is hidden so its native view can detach, and gives it no U2', async () => {
    installApi(openProject);
    await mountShell();
    await click(u1Button('comfyui'));
    expect(probe.mounts['comfyui']).toBe(1);
    expect(host.querySelector('#view-comfyui .module-frame')?.classList.contains('no-u2')).toBe(
      true,
    );
    expect(host.querySelector('#view-comfyui .u2')).toBeNull();
    await click(u1Button('prompts'));
    expect(host.querySelector('#view-comfyui')).toBeNull();
    expect(probe.unmounts['comfyui']).toBe(1);
  });

  it('gives modules a U2 only where the design has one (数据库 yes, 总设置 no)', async () => {
    installApi(openProject);
    await mountShell();
    await click(u1Button('database'));
    expect(host.querySelector('#view-database aside.u2')).not.toBeNull();
    await click(u1Button('settings'));
    expect(host.querySelector('#view-settings aside.u2')).toBeNull();
  });

  it('blocks project-owned modules with an honest recovery state when no workspace could be opened', async () => {
    installApi(null);
    await mountShell();
    await click(u1Button('prompts'));
    expect(host.querySelector('[data-od-id="prompts-no-project"]')?.textContent).toContain(
      '暂时没有可用的数据',
    );
    expect(host.querySelector('[data-probe="prompts"]')).toBeNull();
    // Modules that do not need a project stay usable.
    await click(u1Button('database'));
    expect(host.querySelector('[data-probe="database"]')).not.toBeNull();
  });

  it('paints no project name, genre or read-only badge in any U2 (the open project is internal identity)', async () => {
    installApi({ ...openProject, readOnly: true });
    await mountShell();
    await click(u1Button('database'));
    expect(host.querySelector('[data-od-id="database-project-context"]')).toBeNull();
    expect(host.querySelector('#view-database aside.u2')?.textContent).not.toContain('雾港纪事');
    expect(host.querySelector('.titlebar')?.textContent).not.toContain('雾港纪事');
  });

  it('opens the module and sub-route named by the hash', async () => {
    installApi(openProject);
    window.history.replaceState(null, '', '#portfolio/map');
    await mountShell();
    expect(u1Button('portfolio').getAttribute('aria-current')).toBe('page');
    expect(
      host.querySelector('#view-portfolio [data-probe="portfolio"]')?.getAttribute('data-sub'),
    ).toBe('map');
    expect(window.location.hash).toBe('#portfolio/map');
  });

  it('remembers the last module of the open project on this device', async () => {
    installApi(openProject);
    await mountShell();
    await click(u1Button('workflow'));
    expect(window.localStorage.getItem('hairuibo.shell.projectModule.p-1')).toBe('workflow');
  });

  it('switches the theme from 总设置 and applies it to the document', async () => {
    installApi(openProject);
    await mountShell();
    expect(document.documentElement.dataset['theme']).toBe('light');
    await click(u1Button('settings'));
    await click(host.querySelector('#view-settings [data-theme-pick="dark"]'));
    expect(document.documentElement.dataset['theme']).toBe('dark');
    expect(window.localStorage.getItem('hairuibo.shell.theme')).toBe('dark');
  });

  it('suppresses the native context menu outside editable fields only', async () => {
    installApi(openProject);
    await mountShell();
    const plain = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    host.querySelector('.titlebar')?.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(true);
    await click(u1Button('prompts'));
    const editable = new MouseEvent('contextmenu', { bubbles: true, cancelable: true });
    host.querySelector('[data-input="prompts"]')?.dispatchEvent(editable);
    expect(editable.defaultPrevented).toBe(false);
  });

  it('waits for the project read before mounting any module', async () => {
    let release: (value: ProjectContext) => void = () => undefined;
    Object.assign(window, {
      hairuiboAPI: {
        getCurrentProjectContext: () =>
          new Promise<ProjectContext>((resolve) => (release = resolve)),
        listProjects: async () => ({ projects: [] }),
      },
    });
    await act(async () => {
      root.render(createElement(AppShell));
    });
    expect(host.querySelector('.shell-views')?.getAttribute('aria-busy')).toBe('true');
    expect(probe.mounts['workflow']).toBeUndefined();
    await act(async () => {
      release(openProject);
      await Promise.resolve();
    });
    expect(probe.mounts['workflow']).toBe(1);
  });

  it('skips re-rendering hidden mounted modules when switching between other U1 tabs', async () => {
    installApi(openProject);
    await mountShell();
    await click(u1Button('prompts'));
    await click(u1Button('database'));
    const rendersWhenHidden = probe.renders['prompts'];
    expect(rendersWhenHidden).toBeGreaterThan(0);
    await click(u1Button('workflow'));
    await click(u1Button('database'));
    await click(u1Button('workflow'));
    expect(probe.renders['prompts']).toBe(rendersWhenHidden);
  });
});
